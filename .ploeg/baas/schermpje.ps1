# Klein statusschermpje van Hey Lola: altijd bovenop, neemt nooit de focus, onthoudt zijn plaats. Klik = meer of minder. Slepen = verplaatsen. Kruisje = sluiten.
$nieuw = $false; $slot = New-Object Threading.Mutex($true, 'HeyLolaSchermpje', [ref]$nieuw); if (-not $nieuw) { exit }
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class NA{[DllImport("user32.dll")]public static extern int GetWindowLong(IntPtr h,int i);[DllImport("user32.dll")]public static extern int SetWindowLong(IntPtr h,int i,int v);[DllImport("kernel32.dll")]public static extern uint SetThreadExecutionState(uint s);}'
$hier = $PSScriptRoot; $plek = "$hier\schermpje.json"; $script:groot = $false; $script:vorig = ''; $script:zag = Get-Date; $script:st = $null; $script:wakker = $true; $script:dicht = $false
[xml]$x = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="Hey Lola" Width="300" SizeToContent="Height" WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowActivated="False" ShowInTaskbar="False" ResizeMode="NoResize" FontFamily="Segoe UI">
 <Border Name="Rand" CornerRadius="10" Background="#FF1B1E27" BorderBrush="#3A4152" BorderThickness="1" Padding="12,8,12,10">
  <StackPanel>
   <DockPanel><TextBlock Name="Sluit" DockPanel.Dock="Right" Text="&#x2715;" Foreground="#8C95A8" FontSize="12" Padding="8,0,0,0" Cursor="Hand" Background="Transparent"/><TextBlock Name="Graden" DockPanel.Dock="Right" FontSize="12.5" FontWeight="SemiBold" VerticalAlignment="Center"/><Path Name="Meter" DockPanel.Dock="Right" Width="9" Height="15" Stretch="Uniform" Margin="0,0,4,0" VerticalAlignment="Center" Visibility="Collapsed" Data="M4,1 A2,2 0 0 1 8,1 L8,9 A4,4 0 1 1 4,9 Z"/><TextBlock Name="Kop" Foreground="White" FontSize="13" FontWeight="SemiBold" VerticalAlignment="Center"/></DockPanel>
   <DockPanel Margin="0,6,0,6"><TextBlock Name="Pct" DockPanel.Dock="Right" Width="46" TextAlignment="Right" Foreground="White" FontSize="13" FontWeight="SemiBold" VerticalAlignment="Center"/><Grid Height="10"><Border Background="#343A4A" CornerRadius="5"/><Border Name="Balk" Background="#4CC38A" CornerRadius="5" HorizontalAlignment="Left" Width="10"/></Grid></DockPanel>
   <TextBlock Name="Leven" Foreground="#D5DAE5" FontSize="12" TextTrimming="CharacterEllipsis"/>
   <UniformGrid Name="Fasen" Columns="4" Margin="0,6,-4,0"/>
   <UniformGrid Name="Managers" Columns="2" Margin="0,9,0,0"/>
   <Border Name="AlarmVak" Visibility="Collapsed" CornerRadius="6" Background="#5A2A2D" Padding="8,4,8,5" Margin="0,6,0,0"><TextBlock Name="Alarm" Foreground="#FFD9D6" FontSize="12" FontWeight="SemiBold" TextWrapping="Wrap"/></Border>
   <DockPanel Margin="0,8,0,0"><TextBlock Name="Pijl" DockPanel.Dock="Right" Foreground="#8C95A8" FontSize="11.5" VerticalAlignment="Center" Cursor="Hand"/><WrapPanel>
    <Border Name="PorKnop" CornerRadius="8" Padding="10,2,10,3" Margin="0,0,6,0" Cursor="Hand" Background="#4A5163"><TextBlock Text="Por" Foreground="White" FontSize="11.5"/></Border>
    <Border Name="Wakker" CornerRadius="8" Padding="10,2,10,3" Margin="0,0,6,0" Cursor="Hand" Background="#4A5163"><TextBlock Text="Scherm" Foreground="White" FontSize="11.5"/></Border>
    <Border Name="LokaalKnop" CornerRadius="8" Padding="10,2,10,3" Cursor="Hand" Background="#4A5163"><TextBlock Text="Lokaal" Foreground="White" FontSize="11.5"/></Border>
   </WrapPanel></DockPanel>
   <WrapPanel Name="Opties" Margin="0,5,0,0" Visibility="Collapsed"/>
   <StackPanel Name="Meer" Visibility="Collapsed" Margin="0,8,0,0"/>
  </StackPanel>
 </Border>
</Window>
'@
$w = [Windows.Markup.XamlReader]::Load((New-Object Xml.XmlNodeReader $x)); $d = @{}; foreach ($n in 'Rand', 'Sluit', 'Pct', 'Kop', 'Balk', 'Leven', 'Graden', 'Meter', 'Fasen', 'Managers', 'AlarmVak', 'Alarm', 'Pijl', 'PorKnop', 'Wakker', 'LokaalKnop', 'Opties', 'Meer') { $d[$n] = $w.FindName($n) }
$kleur = { param($h) (New-Object Windows.Media.BrushConverter).ConvertFromString($h) }
$vak = [Windows.SystemParameters]::WorkArea; $w.Left = $vak.Right - 312; $w.Top = $vak.Bottom - 110
try { $p = Get-Content $plek -Raw -ErrorAction Stop | ConvertFrom-Json; $script:groot = [bool]$p.groot; if ($null -ne $p.wakker) { $script:wakker = [bool]$p.wakker }; if ($null -ne $p.x -and $p.x -ge 0 -and $p.x -lt $vak.Right - 60 -and $p.y -ge 0 -and $p.y -lt $vak.Bottom - 40) { $w.Left = $p.x; $w.Top = $p.y } } catch { }
function Bewaar { @{ x = [Math]::Round($w.Left); y = [Math]::Round($w.Top); groot = $script:groot; wakker = $script:wakker; dicht = $script:dicht } | ConvertTo-Json -Compress | Set-Content $plek }
# Knoppen: groen = aan, grijs = uit. Por en Lokaal klappen hun keuzes open. De keuzes staan in knoppen.json; bewaker, ploeg en porstok lezen dat bestand.
$script:kn = @{ por = 15; lokaal = 'beide' }; $script:wil = ''
try { $k0 = Get-Content "$hier\knoppen.json" -Raw -ErrorAction Stop | ConvertFrom-Json; $script:kn.por = [int]$k0.por; $script:kn.lokaal = [string]$k0.lokaal } catch { }
function KleurKnop($k, $aan) { $d[$k].Background = & $kleur $(if ($aan) { '#2E7D5B' } else { '#4A5163' }) }
# Scherm: vraagt Windows om scherm en laptop aan te laten. Verandert geen instellingen en stopt vanzelf als dit schermpje sluit. Uit = scherm mag uit, wakker.ps1 houdt de laptop dan nog wakker voor de ploeg.
function Wakker { $r = [NA]::SetThreadExecutionState($(if ($script:wakker) { [uint32]2147483651 } else { [uint32]2147483648 })); KleurKnop 'Wakker' ($script:wakker -and $r -ne 0) }
function Kies($wat) {
  switch -Regex ($wat) {
    '^nu$' { Start-Process node -ArgumentList '--no-warnings', 'por-nu.mjs' -WorkingDirectory $hier -WindowStyle Hidden }
    '^por(\d+)$' { $script:kn.por = [int]$Matches[1] }
    '^(uit|beide|enkel)$' { $script:kn.lokaal = $wat; if ($wat -eq 'uit') { Set-Content "$hier\lokaal.pauze" 'uit' } else { Remove-Item "$hier\lokaal.pauze" -ErrorAction SilentlyContinue; Start-Process node -ArgumentList 'aanzetten.mjs' -WorkingDirectory $hier -WindowStyle Hidden } }
  }
  [IO.File]::WriteAllText("$hier\knoppen.json", ($script:kn | ConvertTo-Json -Compress)); $script:wil = ''; Opties; Teken
}
function Opties {
  $d.Opties.Children.Clear()
  $rij = if ($script:wil -eq 'por') { @('nu', 'Nu'), @('por0', 'Uit'), @('por15', '15 min'), @('por30', '30 min'), @('por60', '60 min') } elseif ($script:wil -eq 'lokaal') { @('uit', 'Uit'), @('beide', 'Orchestrator + lokaal'), @('enkel', 'Enkel lokaal') } else { @() }
  foreach ($o in $rij) {
    $b = New-Object Windows.Controls.Border; $b.CornerRadius = 8; $b.Padding = '8,2,8,3'; $b.Margin = '0,0,5,4'; $b.Cursor = [Windows.Input.Cursors]::Hand; $b.Tag = $o[0]
    $b.Background = & $kleur $(if ($o[0] -eq "por$($script:kn.por)" -or $o[0] -eq $script:kn.lokaal) { '#2E7D5B' } else { '#343A4A' })
    $x = New-Object Windows.Controls.TextBlock; $x.Text = $o[1]; $x.FontSize = 11.5; $x.Foreground = & $kleur '#FFFFFF'; $b.Child = $x
    $b.Add_MouseLeftButtonDown({ param($s, $e) $e.Handled = $true; Kies $s.Tag }); [void]$d.Opties.Children.Add($b)
  }
  $d.Opties.Visibility = if ($rij.Count) { 'Visible' } else { 'Collapsed' }
}
function Regel($tekst, $kl, $kop) { $b = New-Object Windows.Controls.TextBlock; $b.Text = $tekst; $b.FontSize = 11.5; $b.TextWrapping = 'Wrap'; $b.Foreground = & $kleur $kl; $b.Margin = '0,0,0,3'; if ($kop) { $b.FontWeight = 'SemiBold'; $b.Margin = '0,9,0,3' }; [void]$d.Meer.Children.Add($b) }
function Lees($f) { try { [IO.File]::ReadAllText("$hier\$f") | ConvertFrom-Json } catch { } }
# Vier vakjes voor de stap van nu: groen = gedaan, blauw = bezig, grijs = komt nog. Komt uit de echte stand in status.json.
function TekenFasen($f) {
  $d.Fasen.Children.Clear(); $i = 0
  foreach ($naam in 'bouwen', 'testen', 'nakijken', 'samen') { $i++
    $v = New-Object Windows.Controls.StackPanel; $v.Margin = '0,0,4,0'; $c = if ($i -lt $f) { '#4CC38A' } elseif ($i -eq $f) { '#5B9DF5' } else { '#343A4A' }
    $s1 = New-Object Windows.Controls.Border; $s1.Height = 4; $s1.CornerRadius = 2; $s1.Background = & $kleur $c; [void]$v.Children.Add($s1)
    $t1 = New-Object Windows.Controls.TextBlock; $t1.Text = $naam; $t1.FontSize = 10; $t1.HorizontalAlignment = 'Center'; $t1.Margin = '0,2,0,0'; $t1.Foreground = & $kleur $(if ($i -gt $f) { '#7F889A' } else { $c }); [void]$v.Children.Add($t1); [void]$d.Fasen.Children.Add($v) }
  $d.Fasen.Visibility = if ($f) { 'Visible' } else { 'Collapsed' }
}
# Twee managers naast elkaar: icoon met hun naam eronder. Wat ze het laatst deden staat bij details.
function TekenManagers($lijst) {
  $d.Managers.Children.Clear(); $i = 0
  foreach ($m in @($lijst | Select-Object -First 2)) { $i++
    $v = New-Object Windows.Controls.StackPanel; $r = New-Object Windows.Controls.Border; $r.Width = 26; $r.Height = 26; $r.CornerRadius = 13; $r.Background = & $kleur $(if ($i -eq 1) { '#5B9DF5' } else { '#B07CE8' })
    $c = New-Object Windows.Controls.TextBlock; $c.Text = [string][char]0xE77B; $c.FontFamily = 'Segoe MDL2 Assets'; $c.FontSize = 13; $c.Foreground = & $kleur '#FFFFFF'; $c.HorizontalAlignment = 'Center'; $c.VerticalAlignment = 'Center'; $r.Child = $c; [void]$v.Children.Add($r)
    $t1 = New-Object Windows.Controls.TextBlock; $t1.Text = $m.naam -replace ' \(invaller\)$', ''; $t1.FontSize = 11; $t1.TextTrimming = 'CharacterEllipsis'; $t1.HorizontalAlignment = 'Center'; $t1.Margin = '4,2,4,0'; $t1.Foreground = & $kleur '#D5DAE5'; [void]$v.Children.Add($t1); [void]$d.Managers.Children.Add($v) }
}
# Rustig: voortgang, een regel over nu, de temperatuur en de knoppen. Al het andere staat bij details. Alleen een echt probleem krijgt een opvallende regel.
function Teken {
  $n = Lees 'status.json'; if ($n) { $script:st = $n }; $s = $script:st; $l = Lees 'lokaal.json'; $p = Lees 'por.json'
  $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $lUit = $script:kn.lokaal -eq 'uit'; $lOud = -not $l -or ($ms - $l.tijd) -gt 60000
  KleurKnop 'PorKnop' ($script:kn.por -gt 0); KleurKnop 'LokaalKnop' (-not $lUit -and -not $lOud)
  if (-not $s) { $d.Kop.Text = 'Hey Lola'; $d.Leven.Text = 'Wacht op de ploeg'; return }
  $sec = [Math]::Max(0, [int](($ms - $s.laatste) / 1000)); $dood = ($ms - $s.tijd) -gt 90000
  $duur = if ($sec -lt 60) { 'net' } elseif ($sec -lt 5400) { "$([int]($sec / 60)) min geleden" } else { "$([int]($sec / 3600)) uur geleden" }
  $alarm = @(); $k = '#4CC38A'
  if ($dood) { $alarm += 'De ploeg staat stil. Herstart vanzelf binnen 5 minuten.'; $k = '#E5534B' } elseif (-not $s.wacht -and $sec -gt 600) { $alarm += "Laatste actie $duur"; $k = '#E5534B' } elseif ($s.wacht) { $k = '#E0A84A' }
  if ($s.accu -ge 0 -and $s.accu -lt 30) { $alarm += "Batterij $($s.accu)%, laadt niet" }
  if (-not $lUit -and $lOud) { $alarm += 'De lokale AI ligt stil. Herstart vanzelf binnen 5 minuten.' } elseif (-not $lUit -and $l.zin -match 'niet leesbaar') { $alarm += 'Temperatuur niet leesbaar, lokale AI wacht.' }
  $bezig = @($s.stappen | Where-Object { $_.p -gt 0 -and $_.p -lt 100 })[0]
  $nu = if ($dood) { 'Even geduld' } elseif ($s.wacht) { 'Wacht tot er weer een AI vrij is' } elseif ($bezig) { $z = "$($bezig.naam -replace '^\w+: ', '') $($bezig.zin)"; $z.Substring(0, 1).ToUpper() + $z.Substring(1) } else { "$($s.bezig) AI's bezig" }
  $g = if ($lOud -or -not $l.temp) { 0 } else { [int]$l.temp }
  $d.Graden.Text = if ($g) { "$g $([char]176)C" } else { '' }; $d.Meter.Visibility = if ($g) { 'Visible' } else { 'Collapsed' }
  $rv = if ($l.rustVanaf) { $l.rustVanaf } else { 70 }; $sv = if ($l.stopVanaf) { $l.stopVanaf } else { 79 } # grenzen van de rem in koeling.mjs: oranje = rust tussendoor, rood = bijna stoppen
  $d.Graden.Foreground = & $kleur $(if ($g -ge $sv - 3) { '#FF6B61' } elseif ($g -ge $rv) { '#F0A33E' } else { '#4CC38A' }); $d.Meter.Fill = $d.Graden.Foreground
  $lokaal = if ($lUit) { 'Staat uit' } elseif ($lOud) { 'Ligt stil' } else { $z = [string]$l.zin; $z.Substring(0, 1).ToUpper() + $z.Substring(1) }
  $por = if ($p.bezig -and $ms - $p.t -lt 600000) { 'Bezig' } elseif ($p.t) { "Laatste om $([DateTimeOffset]::FromUnixTimeMilliseconds($p.t).LocalDateTime.ToString('HH:mm'))$(if ($p.uit) { ": $($p.uit)" })" } else { 'Nog niet gebruikt' }
  $fase = if ($bezig -and -not $dood) { [int]$bezig.fase } else { 0 }
  $sleutel = "$fase|$(@($s.managers | ForEach-Object { $_.naam }) -join ',')|$nu|$k|$($alarm -join ';')|$($s.pct)|$($s.klaar)|$($script:groot)|" + $(if ($script:groot) { "$lokaal|$por|$g|$duur|$($s.bezig)|$($s.rust)|$($s.fouten)|$($s.managers | ConvertTo-Json -Compress)|$($s.stappen | ConvertTo-Json -Compress)|$($script:kn.lokaal)|$($script:kn.por)" })
  if ($sleutel -eq $script:vorig) { return }; $script:vorig = $sleutel
  $d.Kop.Text = "Hey Lola   $($s.klaar) van $($s.totaal) klaar"; $d.Pct.Text = "$(([double]$s.pct).ToString('0.0', [Globalization.CultureInfo]::InvariantCulture).Replace('.', ','))%"; $d.Balk.Width = [Math]::Max(10, 228 * $s.pct / 100); TekenFasen $fase; TekenManagers $s.managers; $d.Balk.Background = & $kleur $k; $d.Leven.Text = $nu
  $d.Alarm.Text = $alarm -join [Environment]::NewLine; $d.AlarmVak.Visibility = if ($alarm.Count) { 'Visible' } else { 'Collapsed' }
  $d.Pijl.Text = if ($script:groot) { 'minder' } else { 'details' }
  $d.Meer.Children.Clear()
  if ($script:groot) {
    $wit = '#D5DAE5'; $grijs = '#8C95A8'
    Regel 'Stappen' $grijs $true
    foreach ($r in $s.stappen) { if ($r.p -gt 0 -and $r.p -lt 100) { Regel "$($r.naam): $($r.zin)$(if ($r.wie) { " ($($r.wie))" })" '#FFFFFF' } }
    foreach ($r in $s.stappen) { if (-not $r.p) { Regel "$($r.naam): $($r.zin)" $grijs } }
    $af = @($s.stappen | Where-Object { $_.p -eq 100 } | ForEach-Object { $_.naam -replace '^\w+: ', '' }); if ($af.Count) { Regel "Klaar: $($af -join ', ')" '#4CC38A' }
    Regel 'Ploeg' $grijs $true
    Regel "$($s.bezig) van $($s.ais) AI's bezig, $($s.rust) op pauze, laatste actie $duur" $wit
    if ($s.wacht) { Regel "Wacht, geen fout: $($s.wacht)" $wit }
    $i = 0; foreach ($m in $s.managers) { $i++; Regel "Manager ${i}: $($m.naam)$(if ($m.deed) { ", $($m.deed)" })" $wit }
    Regel "Foutenjacht: $($s.fouten)" $wit
    Regel 'Lokale AI' $grijs $true
    Regel $lokaal $wit
    if ($script:kn.lokaal -eq 'enkel') { Regel "Enkel lokaal: nakijken wacht tot andere AI's weer mogen" $wit }
    if ($g) { Regel "Videokaart $g graden, rust tussendoor en stopt vanzelf als ze te warm wordt" $wit }
    Regel 'Porstok' $grijs $true
    Regel $por $wit; Regel $(if ($script:kn.por) { "Vanzelf om de $($script:kn.por) minuten" } else { 'Staat uit' }) $wit
  }
  $d.Meer.Visibility = if ($script:groot) { 'Visible' } else { 'Collapsed' }
}
$w.Add_SourceInitialized({ $h = (New-Object Windows.Interop.WindowInteropHelper $w).Handle; [void][NA]::SetWindowLong($h, -20, ([NA]::GetWindowLong($h, -20) -bor 0x08000000 -bor 0x80)) }) # geen focus, niet in Alt+Tab
$w.Add_SizeChanged({ param($s, $e) if ($script:groot -or $e.PreviousSize.Height -gt 0) { $o = [Windows.SystemParameters]::WorkArea.Bottom; $v = $e.PreviousSize.Height; if ($v -gt 0 -and $w.Top + $v / 2 -gt $o / 2) { $w.Top = [Math]::Max(0, $w.Top + $v - $e.NewSize.Height) } } }) # in de onderste helft groeit het naar boven
$d.Sluit.Add_MouseLeftButtonDown({ param($s, $e) $e.Handled = $true; $script:dicht = $true; Bewaar; $w.Close() })
$d.Wakker.Add_MouseLeftButtonDown({ param($s, $e) $e.Handled = $true; $script:wakker = -not $script:wakker; Wakker; Bewaar })
$d.PorKnop.Add_MouseLeftButtonDown({ param($s, $e) $e.Handled = $true; $script:wil = if ($script:wil -eq 'por') { '' } else { 'por' }; Opties })
$d.LokaalKnop.Add_MouseLeftButtonDown({ param($s, $e) $e.Handled = $true; $script:wil = if ($script:wil -eq 'lokaal') { '' } else { 'lokaal' }; Opties })
$w.Add_ContentRendered({ $o = [Windows.SystemParameters]::WorkArea.Bottom; if ($w.Top + $w.ActualHeight -gt $o) { $w.Top = [Math]::Max(0, $o - $w.ActualHeight - 4) } }) # nooit half buiten beeld
$w.Add_MouseLeftButtonDown({ $x0 = $w.Left; $y0 = $w.Top; try { $w.DragMove() } catch { }
  if ([Math]::Abs($w.Left - $x0) + [Math]::Abs($w.Top - $y0) -lt 4) { $script:groot = -not $script:groot; Teken; Bewaar }
  else { Bewaar } })
$klok = New-Object Windows.Threading.DispatcherTimer; $klok.Interval = [TimeSpan]::FromSeconds(2); $klok.Add_Tick({ try { Teken } catch { $_ | Out-File "$hier\schermpje.fout" } }); $klok.Start()
Bewaar; Teken; Wakker; [void]$w.ShowDialog(); [void][NA]::SetThreadExecutionState([uint32]2147483648); $slot.ReleaseMutex()
