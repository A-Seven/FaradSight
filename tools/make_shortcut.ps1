# 生成 NyquistPad.lnk（双击即启动，不触发 .bat 的“安全警告”）
$root = Split-Path -Parent $PSScriptRoot
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut((Join-Path $root 'NyquistPad.lnk'))
$sc.TargetPath = 'C:\Windows\py.exe'
$sc.Arguments = '-3 start.py'
$sc.WorkingDirectory = $root
$sc.Description = 'NyquistPad'
$sc.Save()
Write-Output ('created: ' + (Join-Path $root 'NyquistPad.lnk'))
