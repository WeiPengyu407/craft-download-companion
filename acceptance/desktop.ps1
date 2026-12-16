# Only use the throwaway Windows desktop created for this job.
$ErrorActionPreference = 'Stop'
if (($env:GITHUB_ACTIONS -ne 'true') -or ($env:RUNNER_OS -ne 'Windows')) { throw 'Requires a Windows runner' }
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms,System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Desk {
    [DllImport("user32")] public static extern bool SetProcessDPIAware();
    [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
    [DllImport("user32")] public static extern IntPtr GetDC(IntPtr window);
    [DllImport("gdi32")] public static extern int ChoosePixelFormat(IntPtr dc, byte[] descriptor);
    [DllImport("gdi32")] public static extern bool SetPixelFormat(IntPtr dc, int i, byte[] descriptor);
    [DllImport("opengl32")] public static extern IntPtr wglCreateContext(IntPtr dc);
    [DllImport("opengl32")] public static extern bool wglMakeCurrent(IntPtr dc, IntPtr rc);
    [DllImport("opengl32")] public static extern bool wglDeleteContext(IntPtr rc);
    [DllImport("opengl32")] public static extern IntPtr glGetString(int name);
}
'@
[void][Desk]::SetProcessDPIAware()
$dir = Join-Path $env:RUNNER_TEMP 'cdc-smoke\CraftDownload\中文测试'
$mc = Join-Path $dir '.minecraft'
$instance = Join-Path $mc 'versions\CDC-preview2-A'
function Get-Renderer {
    $test = New-Object System.Windows.Forms.Form
    $dc = [Desk]::GetDC($test.Handle)
    [byte[]]$fmt = New-Object byte[] 40
    $fmt[0] = 40; $fmt[2] = 1; $fmt[4] = 37; $fmt[9] = 24; $fmt[23] = 16
    $i = [Desk]::ChoosePixelFormat($dc,$fmt)
    if (!$i -or ![Desk]::SetPixelFormat($dc,$i,$fmt)) { return 'Unavailable' }
    $rc = [Desk]::wglCreateContext($dc)
    if (![Desk]::wglMakeCurrent($dc,$rc)) { return 'Unavailable' }
    $gl = @(0x1f01,0x1f02 | ForEach-Object {
        [Runtime.InteropServices.Marshal]::PtrToStringAnsi([Desk]::glGetString($_))
    })
    [void][Desk]::wglMakeCurrent([IntPtr]::Zero,[IntPtr]::Zero)
    [void][Desk]::wglDeleteContext($rc)
    $test.Dispose()
    return ($gl -join ' / ')
}
function Write-Result([string]$line) {
    Write-Host $line
    Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Value "- $line" -Encoding utf8
}
function Get-LauncherElements {
    $script:launcher.Refresh()
    if ($script:launcher.HasExited) { throw 'PCL exited' }
    $handle = $script:launcher.MainWindowHandle
    if (!$handle) { return }
    $ui = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    $ui.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition) |
        Where-Object { !$_.Current.IsOffscreen -and $_.Current.BoundingRectangle.Width -gt 0 }
}
function Start-Launcher {
    if (!(Test-Path "$env:RUNNER_TEMP\cdc-smoke\first.ok")) { throw 'Unverified game installation' }
    if ((Get-FileHash -LiteralPath "$dir\PCL2.exe").Hash -ne 'dc4590213f4f63d9a02b7de64b1919b66c04bf4a402398fb5e005f3897c1cc5c') { throw 'Launcher hash mismatch' }
    $script:launcher = Start-Process -FilePath "$dir\PCL2.exe" -WorkingDirectory $dir -PassThru
}
function Show-Controls {
    $visible = @(Get-LauncherElements)
    Write-Host "UIA elements $($visible.Count)"
    foreach ($el in $visible) {
        $c = $el.Current
        if ($c.Name -match '^(协议授权|同意|拒绝|查看用户协议与免责声明|启动游戏|离线|正版验证|购买正版|试玩|返回|游戏用户名|CDC-preview2-A)$' -or $c.AutomationId -match '^(BtnLaunch|ComboName|RadioLoginType0|Btn[123])$' -or $c.ControlType.ProgrammaticName -eq 'ControlType.Edit') {
            Write-Host "UIA $($c.ControlType.ProgrammaticName) $($c.AutomationId) $($c.Name) $($c.BoundingRectangle)"
        }
    }
}
$gpu = Get-Renderer
Write-Result "OpenGL probe $gpu"
Write-Result "Desktop $([Environment]::UserInteractive), $([Windows.Forms.Screen]::PrimaryScreen.Bounds), locale $((Get-Culture).Name), session $([Diagnostics.Process]::GetCurrentProcess().SessionId)"
if (Test-Path "$env:JAVA_HOME_17_X64\bin\javaw.exe") { Write-Result 'Java 17 x64 available' }
