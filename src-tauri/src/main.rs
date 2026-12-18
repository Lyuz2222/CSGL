#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;
use uuid::Uuid;

const PORT_PREFIX: &str = "CSGL_SIDECAR_PORT=";
const STARTUP_TIMEOUT: Duration = Duration::from_secs(5);
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct SidecarState {
    child: Mutex<Option<CommandChild>>,
    token: String,
    port: Mutex<Option<u16>>,
}

/// 读取构建期固化的 CSGL_MODE，非法值回退 standard。
fn app_mode() -> String {
    let value = option_env!("CSGL_MODE")
        .unwrap_or("standard")
        .to_lowercase();
    match value.as_str() {
        "edu" => "edu".to_string(),
        "experimental" => "experimental".to_string(),
        _ => "standard".to_string(),
    }
}

#[tauri::command]
fn current_mode() -> String {
    app_mode()
}

#[tauri::command]
fn sidecar_token(state: State<'_, SidecarState>) -> String {
    state.token.clone()
}

#[tauri::command]
fn sidecar_port(state: State<'_, SidecarState>) -> Option<u16> {
    *state.port.lock().expect("sidecar port mutex poisoned")
}

#[tauri::command]
fn open_devtools(window: tauri::WebviewWindow) {
    window.open_devtools();
}

/// 弹出原生保存对话框并写入文本；返回保存路径。
#[tauri::command]
async fn save_text_file(
    app: AppHandle,
    contents: String,
    default_name: String,
    extensions: Vec<String>,
    filter_name: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = tokio::sync::oneshot::channel();
    let extensions: Vec<&str> = extensions.iter().map(String::as_str).collect();
    app.dialog()
        .file()
        .add_filter(&filter_name, &extensions)
        .set_file_name(&default_name)
        .save_file(move |path| {
            let _ = tx.send(path);
        });

    let Some(path) = rx.await.map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, contents).map_err(|error| error.to_string())?;
    Ok(Some(path.display().to_string()))
}

/// 弹出原生打开对话框并读取文本。
#[tauri::command]
async fn open_text_file(
    app: AppHandle,
    extensions: Vec<String>,
    filter_name: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = tokio::sync::oneshot::channel();
    let extensions: Vec<&str> = extensions.iter().map(String::as_str).collect();
    app.dialog()
        .file()
        .add_filter(&filter_name, &extensions)
        .pick_file(move |path| {
            let _ = tx.send(path);
        });

    let Some(path) = rx.await.map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    std::fs::read_to_string(&path)
        .map(Some)
        .map_err(|error| error.to_string())
}

/// 启动前清理可能残留的 Sidecar 进程（含 PyInstaller 子进程）。
#[cfg(windows)]
fn kill_stale_sidecars() {
    use std::os::windows::process::CommandExt;
    let _ = std::process::Command::new("taskkill")
        .args(["/F", "/T", "/IM", "csgl-server.exe"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

#[cfg(not(windows))]
fn kill_stale_sidecars() {}

/// 强制结束 Sidecar 进程树，避免窗口关闭后残留进程。
fn kill_sidecar(app: &AppHandle) {
    if let Some(child) = app
        .state::<SidecarState>()
        .child
        .lock()
        .expect("sidecar child mutex poisoned")
        .take()
    {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let pid = child.pid().to_string();
            let _ = std::process::Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
        let _ = child.kill();
    }
}

/// 使用 Tauri 标准 Sidecar 解析启动后端，读取 stdout 端口并在 5 秒内通知前端。
async fn start_sidecar(app: AppHandle, token: String) -> Result<(), String> {
    kill_stale_sidecars();
    let sidecar = app
        .shell()
        .sidecar("csgl-server")
        .map_err(|error| format!("解析 Sidecar 路径失败：{error}"))?
        .env("CSGL_AUTH_TOKEN", &token)
        .env("CSGL_MODE", app_mode());

    let (mut events, child) = sidecar
        .spawn()
        .map_err(|error| format!("无法启动 Sidecar：{error}"))?;

    {
        let state = app.state::<SidecarState>();
        *state.child.lock().expect("sidecar child mutex poisoned") = Some(child);
    }

    let (port_tx, port_rx) = tokio::sync::oneshot::channel::<Result<u16, String>>();
    tauri::async_runtime::spawn(async move {
        let mut port_tx = Some(port_tx);
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    if let Some(raw) = line.trim().strip_prefix(PORT_PREFIX) {
                        if let Some(sender) = port_tx.take() {
                            let result = raw
                                .trim()
                                .parse::<u16>()
                                .map_err(|error| format!("Sidecar 端口格式错误：{error}"));
                            let _ = sender.send(result);
                        }
                    }
                }
                CommandEvent::Stderr(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    eprintln!("[csgl-server] {}", line.trim_end());
                }
                CommandEvent::Error(message) => {
                    if let Some(sender) = port_tx.take() {
                        let _ = sender.send(Err(format!("Sidecar 错误：{message}")));
                    }
                }
                CommandEvent::Terminated(payload) => {
                    if let Some(sender) = port_tx.take() {
                        let _ = sender.send(Err(format!("Sidecar 提前退出：{payload:?}")));
                    }
                    break;
                }
                _ => {}
            }
        }
    });

    let port = tokio::time::timeout(STARTUP_TIMEOUT, port_rx)
        .await
        .map_err(|_| format!("等待 Sidecar 端口超时（{} 秒）", STARTUP_TIMEOUT.as_secs()))?
        .map_err(|_| "Sidecar 端口通道已关闭".to_string())??;

    {
        let state = app.state::<SidecarState>();
        *state.port.lock().expect("sidecar port mutex poisoned") = Some(port);
    }
    app.emit("sidecar-ready", port)
        .map_err(|error| format!("通知前端失败：{error}"))?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            current_mode,
            sidecar_token,
            sidecar_port,
            open_devtools,
            save_text_file,
            open_text_file
        ])
        .setup(|app| {
            let token = Uuid::new_v4().to_string();
            app.manage(SidecarState {
                child: Mutex::new(None),
                token: token.clone(),
                port: Mutex::new(None),
            });

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(message) = start_sidecar(handle.clone(), token).await {
                    kill_sidecar(&handle);
                    eprintln!("[CSGL] {message}");
                    let _ = handle.emit("sidecar-error", message);
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(
                event,
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
            ) {
                kill_sidecar(window.app_handle());
            }
        })
        .build(tauri::generate_context!())
        .expect("启动 CSGL 桌面应用失败")
        .run(|app_handle, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                kill_sidecar(app_handle);
            }
        });
}
