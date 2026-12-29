# Klein statusschermpje van Hey Lola: altijd bovenop, neemt nooit de focus, onthoudt zijn plaats. Klik = meer of minder. Slepen = verplaatsen. Kruisje = sluiten.
$nieuw = $false; $slot = New-Object Threading.Mutex($true, 'HeyLolaSchermpje', [ref]$nieuw); if (-not $nieuw) { exit }
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class NA{[DllImport("user32.dll")]public static extern int GetWindowLong(IntPtr h,int i);[DllImport("user32.dll")]public static extern int SetWindowLong(IntPtr h,int i,int v);[DllImport("kernel32.dll")]public static extern uint SetThreadExecutionState(uint s);}'
$hier = $PSScriptRoot; $plek = "$hier\schermpje.json"; $script:groot = $false; $script:vorig = ''; $script:zag = Get-Date; $script:st = $null; $script:wakker = $true; $script:dicht = $false
[xml]$x = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="Hey Lola" Width="300" SizeToContent="Height" WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowActivated="False" ShowInTaskbar="False" ResizeMode="NoResize" FontFamily="Segoe UI">
 <Border Name="Rand" CornerRadius="10" Background="#F01B1E27" BorderBrush="#3A4152" BorderThickness="1" Padding="12,8,12,10">
  <StackPanel>
   <DockPanel><TextBlock Name="Sluit" DockPanel.Dock="Right" Text="&#x2715;" Foreground="#8C95A8" FontSize="12" Padding="8,0,0,0" Cursor="Hand" Background="Transparent"/><TextBlock Name="Pct" DockPanel.Dock="Right" Foreground="White" FontSize="15" FontWeight="SemiBold"/><TextBlock Name="Kop" Foreground="White" FontSize="13" FontWeight="SemiBold" VerticalAlignment="Center"/></DockPanel>
   <Grid Height="10" Margin="0,6,0,6"><Border Background="#343A4A" CornerRadius="5"/><Border Name="Balk" Background="#4CC38A" CornerRadius="5" HorizontalAlignment="Left" Width="10"/></Grid>
   <TextBlock Name="Leven" Foreground="#B9C1D0" FontSize="12" TextWrapping="Wrap"/>
   <TextBlock Name="Lokaal" Visibility="Collapsed" Foreground="#B9C1D0" FontSize="12" TextWrapping="Wrap" Margin="0,4,0,0"/>
   <WrapPanel Margin="0,6,0,0">
    <Border Name="PorKnop" CornerRadius="8" Padding="10,2,10,3" Margin="0,0,6,0" Cursor="Hand" Background="#4A5163"><TextBlock Text="Por" Foreground="White" FontSize="11.5"/></Border>
    <Border Name="Wakker" CornerRadius="8" Padding="10,2,10,3" Margin="0,0,6,0" Cursor="Hand" Background="#4A5163"><TextBlock Text="Scherm" Foreground="White" FontSize="11.5"/></Border>
    <Border Name="LokaalKnop" CornerRadius="8" Padding="10,2,10,3" Cursor="Hand" Background="#4A5163"><TextBlock Text="Lokaal" Foreground="White" FontSize="11.5"/></Border>
   </WrapPanel>
   <WrapPanel Name="Opties" Margin="0,5,0,0" Visibility="Collapsed"/>
   <StackPanel Name="Meer" Visibility="Collapsed" Margin="0,8,0,0"/>
  </StackPanel>
 </Border>
</Window>
'@
$w = [Windows.Markup.XamlReader]::Load((New-Object Xml.XmlNodeReader $x)); $d = @{}; foreach ($n in 'Rand', 'Sluit', 'Pct', 'Kop', 'Balk', 'Leven', 'Lokaal', 'PorKnop', 'Wakker', 'LokaalKnop', 'Opties', 'Meer') { $d[$n] = $w.FindName($n) }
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
  [IO.File]::WriteAllText("$hier\knoppen.json", ($script:kn | ConvertTo-Json -Compress)); $script:wil = ''; Opties; TekenLokaal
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
function TekenLokaal {
  $l = $null; try { $l = [IO.File]::ReadAllText("$hier\lokaal.json") | ConvertFrom-Json } catch { }
  $nu = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $oud = -not $l -or ($nu - $l.tijd) -gt 60000
  $z = if ($script:kn.lokaal -eq 'uit') { 'Lokale AI staat uit' } elseif ($oud) { 'Lokale AI ligt stil, herstart vanzelf binnen 5 minuten' } else { "Lokale AI: $($l.zin)" }
  if ($script:kn.lokaal -eq 'enkel') { $z += "`nEnkel lokaal: nakijken wacht tot andere AI's weer mogen" }
  $p = $null; try { $p = [IO.File]::ReadAllText("$hier\por.json") | ConvertFrom-Json } catch { }
  if ($p.bezig -and $nu - $p.t -lt 600000) { $z += "`nPor: bezig" } elseif ($p.t) { $z += "`nLaatste por: $([DateTimeOffset]::FromUnixTimeMilliseconds($p.t).LocalDateTime.ToString('HH:mm'))$(if ($p.uit) { ", $($p.uit)" })" }
  if ($d.Lokaal.Text -ne $z) { $d.Lokaal.Text = $z }; $d.Lokaal.Visibility = 'Visible'
  KleurKnop 'PorKnop' ($script:kn.por -gt 0); KleurKnop 'LokaalKnop' ($script:kn.lokaal -ne 'uit' -and -not $oud)
}
function Teken {
  try { $script:st = [IO.File]::ReadAllText("$hier\status.json") | ConvertFrom-Json } catch { }
  $s = $script:st; if (-not $s) { $d.Kop.Text = 'Hey Lola'; $d.Leven.Text = 'Wacht op de ploeg'; return }
  $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $oud = [Math]::Max(0, [int](($ms - $s.laatste) / 1000)); $dood = ($ms - $s.tijd) -gt 90000
  $duur = if ($oud -lt 60) { "$($oud - $oud % 5) s" } elseif ($oud -lt 5400) { "$([int]($oud / 60)) min" } else { "$([int]($oud / 3600)) uur" }
  $k = '#4CC38A'
  if ($dood) { $t = 'STAAT STIL. Herstart vanzelf binnen 5 minuten.'; $k = '#E5534B' }
  elseif ($s.wacht) { $t = "Wacht, geen fout: $($s.wacht). Gaat vanzelf door."; $k = '#E0A84A' }
  elseif ($oud -gt 600) { $t = "Al $duur geen actie"; $k = '#E5534B' }
  else { $t = "$($s.bezig) AI's bezig, laatste actie $duur geleden" }
  if ($s.accu -ge 0 -and $s.accu -lt 30) { $t += "`nBatterij $($s.accu)%, laadt niet" }
  $n = 0; foreach ($m in $s.managers) { $n++; $t += "`nManager ${n}: $($m.naam)$(if ($m.deed) { ", $($m.deed)" })" }
  $sleutel = "$t|$($s.pct)|$($s.klaar)|$($script:groot)|" + ($(if ($script:groot) { ($s.stappen | ForEach-Object { "$($_.p)$($_.zin)$($_.wie)" }) -join ';' })) + $s.rust
  if ($sleutel -eq $script:vorig) { return }; $script:vorig = $sleutel
  $d.Kop.Text = "Hey Lola   $($s.klaar) van $($s.totaal) klaar"; $d.Pct.Text = "$($s.pct)%"; $d.Balk.Width = [Math]::Max(10, 274 * $s.pct / 100); $d.Balk.Background = & $kleur $k; $d.Leven.Text = $t
  $d.Meer.Children.Clear()
  if ($script:groot) {
    foreach ($r in $s.stappen) { $b = New-Object Windows.Controls.TextBlock; $b.FontSize = 11.5; $b.TextWrapping = 'Wrap'; $b.Margin = '0,0,0,3'; $b.Foreground = & $kleur $(if ($r.p -eq 100) { '#4CC38A' } elseif ($r.p) { '#FFFFFF' } else { '#7F889A' }); $b.Text = "$($r.naam): $($r.zin)$(if ($r.wie) { " ($($r.wie))" })"; [void]$d.Meer.Children.Add($b) }
    $b = New-Object Windows.Controls.TextBlock; $b.FontSize = 11.5; $b.Foreground = & $kleur '#B9C1D0'; $b.Text = "$($s.ais) AI's, $($s.rust) op pauze. Foutenjacht: $($s.fouten)"; [void]$d.Meer.Children.Add($b)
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
$klok = New-Object Windows.Threading.DispatcherTimer; $klok.Interval = [TimeSpan]::FromSeconds(2); $klok.Add_Tick({ try { Teken; TekenLokaal } catch { $_ | Out-File "$hier\schermpje.fout" } }); $klok.Start()
Bewaar; Teken; TekenLokaal; Wakker; [void]$w.ShowDialog(); [void][NA]::SetThreadExecutionState([uint32]2147483648); $slot.ReleaseMutex()
