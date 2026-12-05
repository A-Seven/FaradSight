# 生成 FaradSight.lnk（双击即启动，不触发 .bat 的“安全警告”）
$root = Split-Path -Parent $PSScriptRoot
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut((Join-Path $root 'FaradSight.lnk'))
$sc.TargetPath = 'C:\Windows\py.exe'
$sc.Arguments = '-3 start.py'
$sc.WorkingDirectory = $root
$sc.Description = 'FaradSight'
$sc.Save()
Write-Output ('created: ' + (Join-Path $root 'FaradSight.lnk'))
