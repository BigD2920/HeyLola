param([string]$groot = '')
# Sluit alleen het schermpje en start het opnieuw. -groot aan|uit kiest de stand.
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | ? { $_.CommandLine -match 'schermpje\.ps1"?\s*$' -and $_.ProcessId -ne $PID } | % { Stop-Process -Id $_.ProcessId -Force }
if ($groot) { $j = Get-Content "$PSScriptRoot\schermpje.json" -Raw | ConvertFrom-Json; $j.groot = ($groot -eq 'aan'); $j | ConvertTo-Json -Compress | Set-Content "$PSScriptRoot\schermpje.json" }
Remove-Item "$PSScriptRoot\schermpje.fout" -ErrorAction SilentlyContinue
Start-Process wscript -ArgumentList "`"$PSScriptRoot\schermpje.vbs`""; Start-Sleep 5
Get-Content "$PSScriptRoot\schermpje.fout" -ErrorAction SilentlyContinue
