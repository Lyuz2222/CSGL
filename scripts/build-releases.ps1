#Requires -Version 5.1
$ErrorActionPreference = "Stop"

# One codebase, three releases: CSGL_MODE + Tauri config overrides.
$releases = @(
    @{ Mode = "standard"; Config = "src-tauri/tauri.standard.conf.json" },
    @{ Mode = "edu"; Config = "src-tauri/tauri.edu.conf.json" },
    @{ Mode = "experimental"; Config = "src-tauri/tauri.experimental.conf.json" }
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
            --paths . --add-data "backend/grammar.lark;backend" `
            --distpath src-tauri/binaries backend/sidecar_main.py

        # option_env!("CSGL_MODE") is baked at compile time, so force a rebuild
        # of our crate whenever the mode changes.
        cargo clean -p csgl-desktop --manifest-path src-tauri/Cargo.toml

        # --config is merged into the base tauri.conf.json. Each release has a
        # distinct productName/identifier, so the installers can coexist.
        npx tauri build --config $release.Config --bundles nsis
    }
} finally {
    if ($null -eq $previousMode) {
        Remove-Item Env:CSGL_MODE -ErrorAction SilentlyContinue
    } else {
        $env:CSGL_MODE = $previousMode
    }
}
