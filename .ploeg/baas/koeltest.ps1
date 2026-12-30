param([int]$sec = 50, [string]$grens = '')
# Volgt de rem. Met -grens zet je tijdelijk andere grenzen, die daarna weer verdwijnen.
$h = $PSScriptRoot
if ($grens) { if (Test-Path "$h\koeling.json") { 'koeling.json bestaat al, stop'; exit 1 }; [IO.File]::WriteAllText("$h\koeling.json", $grens.Replace("'", '"')) }
try { $e = (Get-Date).AddSeconds($sec); while ((Get-Date) -lt $e) { try { $l = [IO.File]::ReadAllText("$h\lokaal.json") | ConvertFrom-Json; "$(Get-Date -Format HH:mm:ss) $($l.temp) max$($l.hoogste) vraag=$($l.vraagLoopt) $($l.zin.Split('.')[0])" } catch { }; Start-Sleep 5 } }
finally { if ($grens) { Remove-Item "$h\koeling.json" } }
