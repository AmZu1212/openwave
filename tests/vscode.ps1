<# Runs tests/vscode.mjs in a throwaway VS Code, only while nobody is using the PC, and stops when someone does.
   Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tests/vscode.ps1 [-Idle 120]
   Run "npm run package" first. Exit code 3 means the PC was in use and nothing was started. #>
param([int]$Idle = 120, [int]$Limit = 130)
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Input { [StructLayout(LayoutKind.Sequential)] public struct L { public uint s; public uint t; } [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref L l); public static uint Sec() { L l = new L(); l.s = 8; GetLastInputInfo(ref l); return ((uint)Environment.TickCount - l.t) / 1000; } }
'@
Set-Location (Split-Path $PSScriptRoot)
if ([Input]::Sec() -lt $Idle) { "The PC is in use (idle for $([Input]::Sec()) s). Test not started."; exit 3 }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$code = "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe"
$work = Join-Path $env:TEMP "openwave-test-$PID"
# The test copies an image, so the text on the clipboard is put back afterwards.
$text = Get-Clipboard -Raw
$before = [Input]::Sec()
$p = Start-Process node -ArgumentList "tests/vscode.mjs `"$code`" releases/openwave-$version.vsix test-files/fsm.vcd `"$work`"" -NoNewWindow -PassThru -RedirectStandardOutput "$work.log" -RedirectStandardError "$work.err"
$null = $p.Handle
$end = (Get-Date).AddSeconds($Limit)
$stopped = $false
while (-not $p.HasExited) {
  $now = [Input]::Sec()
  if ($now -lt $before) { "Someone touched the PC: stopping the test."; $stopped = $true }
  elseif ((Get-Date) -gt $end) { "Took too long: stopping the test."; $stopped = $true }
  if ($stopped) { taskkill /PID $p.Id /T /F | Out-Null; break }
  $before = $now; Start-Sleep -Milliseconds 300
}
if ($text) { Set-Clipboard -Value $text }
Get-Content "$work.log", "$work.err" -Encoding UTF8
Start-Sleep 1
Remove-Item "$work", "$work.log", "$work.err" -Recurse -Force -ErrorAction SilentlyContinue
if ($stopped) { exit 4 }
exit $p.ExitCode
