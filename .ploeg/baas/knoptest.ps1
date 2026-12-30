# Test de knoppen van het schermpje met echte klik-gebeurtenissen, in een tijdelijk tweede venster van enkele seconden. Zet de keuzes daarna terug.
$knop0 = [IO.File]::ReadAllText("$PSScriptRoot\knoppen.json"); $plek0 = [IO.File]::ReadAllText("$PSScriptRoot\schermpje.json")
$t = [IO.File]::ReadAllText("$PSScriptRoot\schermpje.ps1").Replace("'HeyLolaSchermpje'", "'HeyLolaSchermpjeTest'").Replace('Title="Hey Lola"', 'Title="Hey Lola test"')
$extra = @'
function Klik($el) { $e = New-Object Windows.Input.MouseButtonEventArgs ([Windows.Input.Mouse]::PrimaryDevice), 0, ([Windows.Input.MouseButton]::Left); $e.RoutedEvent = [Windows.UIElement]::MouseLeftButtonDownEvent; $el.RaiseEvent($e) }
function Zie { ($d.Opties.Children | ForEach-Object { $_.Child.Text }) -join ' | ' }
$script:stap = 0; $kt = New-Object Windows.Threading.DispatcherTimer; $kt.Interval = [TimeSpan]::FromSeconds(1)
$kt.Add_Tick({ $script:stap++; switch ($script:stap) {
  1 { Klik $d.PorKnop; "Por opent: $(Zie)" | Out-Host; Klik $d.Opties.Children[3]; "30 min gekozen: $([IO.File]::ReadAllText("$hier\knoppen.json"))" | Out-Host }
  2 { Klik $d.LokaalKnop; "Lokaal opent: $(Zie)" | Out-Host; Klik $d.Opties.Children[2]; "enkel gekozen: $([IO.File]::ReadAllText("$hier\knoppen.json"))" | Out-Host }
  3 { Klik $d.LokaalKnop; Klik $d.Opties.Children[0]; "uit gekozen: $([IO.File]::ReadAllText("$hier\knoppen.json")), pauzebestand $(Test-Path "$hier\lokaal.pauze"), kleur $($d.LokaalKnop.Background)" | Out-Host }
  4 { Klik $d.LokaalKnop; Klik $d.Opties.Children[1]; Klik $d.Wakker; "beide gekozen: pauzebestand $(Test-Path "$hier\lokaal.pauze"); Scherm uit: $($d.Wakker.Background)" | Out-Host; $w.Close() } } })
$kt.Start()
'@
$t = $t.Replace('Bewaar; Teken; Wakker; [void]$w.ShowDialog()', $extra + "`r`nTeken; Wakker; [void]`$w.ShowDialog()")
[IO.File]::WriteAllText("$PSScriptRoot\knoptest-tmp.ps1", $t, (New-Object Text.UTF8Encoding $true)); & "$PSScriptRoot\knoptest-tmp.ps1"; Remove-Item "$PSScriptRoot\knoptest-tmp.ps1"
[IO.File]::WriteAllText("$PSScriptRoot\knoppen.json", $knop0); [IO.File]::WriteAllText("$PSScriptRoot\schermpje.json", $plek0)
