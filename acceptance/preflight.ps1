. "$PSScriptRoot\desktop.ps1"
Start-Launcher
try {
    Start-Sleep 10
    Show-Controls
    $items = @(Get-LauncherElements)
    $prompt = $items | Where-Object { $_.Current.Name -eq '同意' }
    Write-Result "First-run prompt visible via UI Automation $([bool]$prompt). No buttons pressed."
} finally {
    if (!$launcher.HasExited) { $launcher.Kill() }
}
