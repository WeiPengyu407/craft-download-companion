. "$PSScriptRoot\desktop.ps1"
function Get-ItemByName([string]$label, [int]$seconds=15) {
    $until = [datetime]::UtcNow.AddSeconds($seconds)
    do {
        $found = @(Get-LauncherElements | Where-Object { $_.Current.Name -eq $label })
        if ($found.Count -eq 1) { return $found[0] }
        Start-Sleep -Milliseconds 400
    } while ([datetime]::UtcNow -lt $until)
    throw "PCL control missing or ambiguous: $label"
}
function Invoke-Element($element) {
    if (!$element -or !$element.Current.IsEnabled) { throw 'PCL control not ready' }
    if ($element.Current.ProcessId -ne $launcher.Id) { throw 'Unexpected window owner' }
    [void][Desk]::SetForegroundWindow($launcher.MainWindowHandle)
    $rect = $element.Current.BoundingRectangle
    $x = [int]($rect.X + $rect.Width / 2)
    $y = [int]($rect.Y + $rect.Height / 2)
    if (![Desk]::SetCursorPos($x,$y)) { throw 'No input desktop' }
    Start-Sleep -Milliseconds 150
    $at = [System.Windows.Automation.AutomationElement]::FromPoint([Windows.Point]::new($x,$y))
    if ($at.Current.ProcessId -ne $launcher.Id) { throw 'Window occluded' }
    if ($element.Current.Name -and ($element.Current.Name -ne $at.Current.Name)) { throw "Control changed at $x,$y" }
    Write-Host "Act on PCL control $($element.Current.AutomationId) at $x,$y"
    [Desk]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
    Start-Sleep -Milliseconds 95
    [Desk]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
    Start-Sleep -Milliseconds 900
}
function Select-Offline {
    [void](Get-ItemByName 'CDC-preview2-A')
    Invoke-Element (Get-ItemByName '离线')
    $edit = @(Get-LauncherElements | Where-Object { $_.Current.AutomationId -eq 'PART_EditableTextBox' })
    if ($edit.Count -ne 1) { throw 'Offline name box missing' }
    Invoke-Element $edit[0]
    $value = $edit[0].GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    if ($value.Current.Value.Length -gt 0) { throw 'Profile not empty' }
    $value.SetValue('CDCTest')
    Start-Sleep -Seconds 1
    if ($value.Current.Value -ne 'CDCTest') { throw 'Check offline username' }
    Write-Result 'Offline name entered on the PCL launch screen for CDC-preview2-A'
    Invoke-Element (Get-ItemByName '启动游戏')
    Start-Sleep -Seconds 2
    [void](Get-ItemByName '正版验证' 25)
    [void](Get-ItemByName '购买正版')
    Invoke-Element (Get-ItemByName '试玩')
    Write-Result 'PCL offered the built-in trial. Selected trial.'
}


Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ClientWin {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct Pt { public int X,Y; }
    [DllImport("user32")] public static extern bool GetClientRect(IntPtr h, out Rect box);
    [DllImport("user32")] public static extern bool ClientToScreen(IntPtr h, ref Pt p);
    [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
}
'@
function Get-ClientBox($game) {
    $game.Refresh()
    if ($game.HasExited -or !$game.MainWindowHandle) { throw 'Game closed while loading' }
    $h = $game.MainWindowHandle
    [void][Desk]::SetForegroundWindow($h)
    Start-Sleep -Milliseconds 500
    if ([ClientWin]::GetForegroundWindow() -ne $h) { throw 'Game window is not in front' }
    $rect = New-Object ClientWin+Rect
    $origin = New-Object ClientWin+Pt
    if (![ClientWin]::GetClientRect($h,[ref]$rect) -or ![ClientWin]::ClientToScreen($h,[ref]$origin)) { throw 'Game bounds unavailable' }
    return [Drawing.Rectangle]::new($origin.X,$origin.Y,$rect.Right,$rect.Bottom)
}
function Save-Game($game,[string]$name) {
    $r = Get-ClientBox $game
    $bounds = [Drawing.Rectangle]::Intersect($r,[Windows.Forms.Screen]::PrimaryScreen.Bounds)
    if ($bounds.Width -lt 320 -or $bounds.Height -lt 240) { throw 'Invalid window bounds' }
    $shot = [Drawing.Bitmap]::new($bounds.Width,$bounds.Height)
    $canvas = [Drawing.Graphics]::FromImage($shot)
    $canvas.CopyFromScreen($bounds.Location,[Drawing.Point]::Empty,$bounds.Size)
    $canvas.Dispose()
    $dest = New-Item -ItemType Directory -Path "$env:GITHUB_WORKSPACE\evidence" -Force
    $shot.Save("$($dest.FullName)\$name.png",[Drawing.Imaging.ImageFormat]::Png)
    $shot.Dispose()
    Write-Host "Captured $name (client $r)"
}
function Test-World($game,$log) {
    $box = Get-ClientBox $game
    # With GUI scale 2 the top demo button is centered at y = height / 4 + 58 * 2.
    $scale = if ($box.Width -ge 640 -and $box.Height -ge 480) { 2 } else { 1 }
    $x = [int]($box.X + $box.Width/2)
    $y = [int]($box.Y + $box.Height/4 + 58*$scale)
    if (![Desk]::SetCursorPos($x,$y)) { throw 'No game input desktop' }
    Start-Sleep -Seconds 1
    Save-Game $game 'menu'
    if ([ClientWin]::GetForegroundWindow() -ne $game.MainWindowHandle) { throw 'Lost game focus' }
    [Desk]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
    Start-Sleep -Milliseconds 135
    [Desk]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
    $until = [datetime]::UtcNow.AddMinutes(3)
    $started = $false
    while ([datetime]::UtcNow -lt $until) {
        Start-Sleep -Seconds 4
        $data = Get-Content -LiteralPath $log -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
        if (!$started -and $data -match 'Starting integrated minecraft server') {
            $started = $true
            Write-Result 'Single-player integrated server starting'
        }
        if ($started -and $data -match 'CDCTest joined the game' -and $data -match 'CDCTest.*logged in with entity id') {
            Start-Sleep -Seconds 9
            Save-Game $game 'world'
            Write-Result 'CDCTest logged in with an entity ID and joined the local game in the isolated instance'
            return
        }
        if (!$started -and [datetime]::UtcNow -gt $until.AddSeconds(-140)) { break }
    }
    Save-Game $game 'after-click'
    throw 'Game opened but demo world entry is not confirmed'
}
function Test-Game {
    $log = Join-Path $instance 'logs\latest.log'
    $until = [datetime]::UtcNow.AddMinutes(3)
    $seen = @{}
    while ([datetime]::UtcNow -lt $until) {
        Start-Sleep -Seconds 3
        $game = Get-Process -Name 'java','javaw' -ErrorAction SilentlyContinue | Where-Object {
            $_.MainWindowTitle -like 'Minecraft*' -or $_.MainWindowTitle -like '*1.20.1*'
        } | Select-Object -First 1
        if (!(Test-Path -LiteralPath $log)) { continue }
        $data = Get-Content -LiteralPath $log -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
        foreach ($pattern in @('Setting user: CDCTest','Backend library: LWJGL','Reloading ResourceManager','Sound engine started','Created: .+blocks\.png-atlas','OpenGL debug message','GLFW error 65542')) {
            if (!$seen[$pattern] -and $data -match $pattern) {
                Write-Result "Instance log marker $pattern"
                $seen[$pattern] = $true
            }
        }
        if ($seen['GLFW error 65542']) { throw 'OpenGL unavailable for selected Java' }
        if ($game -and $seen['Setting user: CDCTest'] -and $seen['Created: .+blocks\.png-atlas']) {
            Start-Sleep -Seconds 18
            $game.Refresh()
            if ($game.HasExited -or !$game.MainWindowHandle) { throw 'Game exited while loading' }
            $info = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$($game.Id)"
            $demo = [bool]($info.CommandLine -match '--demo')
            $mesa = [bool]($game.Modules | Where-Object { $_.ModuleName -match '^libgallium_wgl\.dll$' })
            Write-Result "Minecraft window active after texture upload, demo flag visible $demo, Mesa module $mesa"
            try {
                Save-Game $game 'client'
                Test-World $game $log
            } finally {
                [void]$game.CloseMainWindow()
                [void]$game.WaitForExit(20000)
                if ($game.HasExited) { Write-Result "Game exit code $($game.ExitCode)" }
            }
            return
        }
    }
    throw 'Did not observe a stable game window and matching instance log'
}
if (!$env:PCL_ONCE -or $env:PCL_ONCE -ne $env:GITHUB_RUN_ID -or $env:GITHUB_RUN_ATTEMPT -ne '1' -or $env:GITHUB_REF -ne 'refs/heads/test/pcl2-preview2-windows') { throw 'Outside the one-time trial job' }
$env:JDK_HOME = $env:JAVA_HOME
# Use a small view distance for CPU rendering. No account, world, or game files imported.
$options = Join-Path $instance 'options.txt'
if (Test-Path $options) { throw 'Expected a new instance' }
@('version:3465','onboardAccessibility:false','guiScale:2','renderDistance:3','simulationDistance:5','maxFps:30','graphicsMode:0') | Set-Content -LiteralPath $options -Encoding Ascii
Start-Launcher
try {
    Start-Sleep -Seconds 9
    [void](Get-ItemByName '协议授权')
    [void](Get-ItemByName '查看用户协议与免责声明')
    [void](Get-ItemByName '拒绝')
    Invoke-Element (Get-ItemByName '同意')
    Start-Sleep -Seconds 4
    if (Get-LauncherElements | Where-Object { $_.Current.Name -eq '协议授权' }) { throw 'First-run agreement still visible' }
    Write-Result 'PCL first-run prompt confirmed on the isolated desktop'
    Select-Offline
    Test-Game
} catch {
    if (!$launcher.HasExited) {
        Show-Controls
        Get-LauncherElements | Where-Object { $_.Current.AutomationId -in 'LabTitle','LabText' -and $_.Current.Name -match '^[\u4e00-\u9fa5！？… ]{2,24}$' } | ForEach-Object { Write-Host "Label $($_.Current.Name)" }
    }
    $trace = Get-Content -LiteralPath "$dir\PCL\Log1.txt" -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    foreach ($word in @('选择的 Java','已启动游戏进程','启动成功','启动失败','游戏崩溃','Java 17','Java 21','试玩模式','正版验证','jdk-17','GLFW','OpenGL','CDC-preview2-A','找不到或无法加载主类','UnsupportedClassVersionError','未找到 Java','文件补全')) {
        if ($trace -match $word) { Write-Host "PCL marker $word" }
    }
    throw
} finally {
    if (!$launcher.HasExited) { $launcher.Kill() }
}
