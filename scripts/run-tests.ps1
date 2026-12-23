#Requires -Version 5.1
param(
    [switch]$SkipCargo
)
$ErrorActionPreference = "Stop"

Write-Host "== node --check ==" -ForegroundColor Cyan
node --check backend/web/app.js

$tests = @(
    "test_week3",
    "test_week4",
    "test_week5",
    "test_serve",
    "test_teaching_nodes",
    "test_input_flow",
    "test_functions_and_experimental",
    "test_gral_adapter",
    "test_frontend_contract",
    "test_debug_trace",
    "test_modes",
    "test_acceptance"
)

foreach ($test in $tests) {
    Write-Host "== tests.$test ==" -ForegroundColor Cyan
    python -m "tests.$test"
}

if (-not $SkipCargo) {
    Write-Host "== cargo check ==" -ForegroundColor Cyan
    cargo check --manifest-path src-tauri/Cargo.toml
}

Write-Host "All checks passed." -ForegroundColor Green
