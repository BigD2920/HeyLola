# Houdt de laptop wakker zolang de ploeg werkt. Wijzigt geen energie-instelling; scherm en vergrendeling blijven gewoon.
# Stopt zelf na 14 uur, of zodra het bestand wakker.stop bestaat.
Add-Type -Namespace W -Name K -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
$stop = "$PSScriptRoot\wakker.stop"
Remove-Item $stop -ErrorAction SilentlyContinue
$eind = (Get-Date).AddHours(14)
while ((Get-Date) -lt $eind -and -not (Test-Path $stop)) {
  $r = [W.K]::SetThreadExecutionState([uint32]2147483649)
  "$(Get-Date -Format s) $r" | Set-Content "$PSScriptRoot\wakker.log"
  Start-Sleep 30
}
[W.K]::SetThreadExecutionState([uint32]2147483648) | Out-Null
