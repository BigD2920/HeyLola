# Klein statusschermpje van Hey Lola: altijd bovenop, neemt nooit de focus, onthoudt zijn plaats. Klik = meer of minder. Slepen = verplaatsen. Kruisje = sluiten.
$nieuw = $false; $slot = New-Object Threading.Mutex($true, 'HeyLolaSchermpje', [ref]$nieuw); if (-not $nieuw) { exit }
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class NA{[DllImport("user32.dll")]public static extern int GetWindowLong(IntPtr h,int i);[DllImport("user32.dll")]public static extern int SetWindowLong(IntPtr h,int i,int v);}'
$hier = $PSScriptRoot; $plek = "$hier\schermpje.json"; $script:groot = $false; $script:vorig = ''; $script:zag = Get-Date; $script:st = $null
[xml]$x = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="Hey Lola" Width="300" SizeToContent="Height" WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowActivated="False" ShowInTaskbar="False" ResizeMode="NoResize" FontFamily="Segoe UI">
 <Border Name="Rand" CornerRadius="10" Background="#F01B1E27" BorderBrush="#3A4152" BorderThickness="1" Padding="12,8,12,10">
  <StackPanel>
   <DockPanel><TextBlock Name="Sluit" DockPanel.Dock="Right" Text="&#x2715;" Foreground="#8C95A8" FontSize="12" Padding="8,0,0,0" Cursor="Hand" Background="Transparent"/><TextBlock Name="Pct" DockPanel.Dock="Right" Foreground="White" FontSize="15" FontWeight="SemiBold"/><TextBlock Name="Kop" Foreground="White" FontSize="13" FontWeight="SemiBold" VerticalAlignment="Center"/></DockPanel>
   <Grid Height="10" Margin="0,6,0,6"><Border Background="#343A4A" CornerRadius="5"/><Border Name="Balk" Background="#4CC38A" CornerRadius="5" HorizontalAlignment="Left" Width="10"/></Grid>
   <TextBlock Name="Leven" Foreground="#B9C1D0" FontSize="12" TextWrapping="Wrap"/>
   <StackPanel Name="Meer" Visibility="Collapsed" Margin="0,8,0,0"/>
  </StackPanel>
 </Border>
</Window>
'@
$w = [Windows.Markup.XamlReader]::Load((New-Object Xml.XmlNodeReader $x)); $d = @{}; foreach ($n in 'Rand', 'Sluit', 'Pct', 'Kop', 'Balk', 'Leven', 'Meer') { $d[$n] = $w.FindName($n) }
$kleur = { param($h) (New-Object Windows.Media.BrushConverter).ConvertFromString($h) }
$vak = [Windows.SystemParameters]::WorkArea; $w.Left = $vak.Right - 312; $w.Top = $vak.Bottom - 110
try { $p = Get-Content $plek -Raw -ErrorAction Stop | ConvertFrom-Json; $script:groot = [bool]$p.groot; if ($null -ne $p.x -and $p.x -ge 0 -and $p.x -lt $vak.Right - 60 -and $p.y -ge 0 -and $p.y -lt $vak.Bottom - 40) { $w.Left = $p.x; $w.Top = $p.y } } catch { }
function Bewaar { @{ x = [Math]::Round($w.Left); y = [Math]::Round($w.Top); groot = $script:groot } | ConvertTo-Json -Compress | Set-Content $plek }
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
  if ($s.manager) { $t += "`nManager: $($s.manager)" }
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
$d.Sluit.Add_MouseLeftButtonDown({ param($s, $e) $e.Handled = $true; $w.Close() })
$w.Add_MouseLeftButtonDown({ $x0 = $w.Left; $y0 = $w.Top; try { $w.DragMove() } catch { }
  if ([Math]::Abs($w.Left - $x0) + [Math]::Abs($w.Top - $y0) -lt 4) { $script:groot = -not $script:groot; Teken; Bewaar }
  else { Bewaar } })
$klok = New-Object Windows.Threading.DispatcherTimer; $klok.Interval = [TimeSpan]::FromSeconds(2); $klok.Add_Tick({ try { Teken } catch { $_ | Out-File "$hier\schermpje.fout" } }); $klok.Start()
Teken; [void]$w.ShowDialog(); $slot.ReleaseMutex()
