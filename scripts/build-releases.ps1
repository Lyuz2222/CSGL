#Requires -Version 5.1
$ErrorActionPreference = "Stop"

# One codebase, three releases: CSGL_MODE + Tauri config overrides.
$releases = @(
    @{
        Mode = "standard"
        Config = "src-tauri/tauri.standard.conf.json"
        Out = "dist/standard"
        Installer = "CSGL_0.4.0_x64-setup.exe"
    },
    @{
        Mode = "edu"
        Config = "src-tauri/tauri.edu.conf.json"
        Out = "dist/edu"
        Installer = "CSGL Education_0.4.0_x64-setup.exe"
    },
    @{
        Mode = "experimental"
        Config = "src-tauri/tauri.experimental.conf.json"
        Out = "dist/experimental"
        Installer = "CSGL Experimental_0.4.0_x64-setup.exe"
    }
)

$previousMode = $env:CSGL_MODE
try {
    Get-Process csgl-desktop, csgl-server -ErrorAction SilentlyContinue |
        Stop-Process -Force

    foreach ($release in $releases) {
        Write-Host "===== Building $($release.Mode) =====" -ForegroundColor Cyan
        $env:CSGL_MODE = $release.Mode
        Write-Host "CSGL_MODE=$env:CSGL_MODE"

        # The sidecar reads the mode at runtime; rebuild it for each release.
        pyinstaller --noconfirm --clean --onefile `
            --name csgl-server-x86_64-pc-windows-msvc `
            --paths . --collect-all lark `
            --add-data "backend/grammar.lark;backend" `
            --distpath src-tauri/binaries backend/sidecar_main.py

        # option_env!("CSGL_MODE") is baked at compile time, so force a rebuild
        # of our crate whenever the mode changes.
        cargo clean -p csgl-desktop --manifest-path src-tauri/Cargo.toml

        # --config is merged into the base tauri.conf.json. Each release has a
        # distinct productName/identifier, so the installers can coexist.
        npx tauri build --config $release.Config --bundles nsis

        New-Item -ItemType Directory -Force $release.Out | Out-Null
        Copy-Item `
            "src-tauri/target/release/bundle/nsis/$($release.Installer)" `
            $release.Out -Force
    }
} finally {
    if ($null -eq $previousMode) {
        Remove-Item Env:CSGL_MODE -ErrorAction SilentlyContinue
    } else {
        $env:CSGL_MODE = $previousMode
    }
}
