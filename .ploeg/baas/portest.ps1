# Echte automatische por, en kijken of het echte schermpje de animatie toont: telt gele tandwielpunten tussen de managers.
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class V{[StructLayout(LayoutKind.Sequential)]public struct R{public int l,t,r,b;}[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindow(string c,string n);[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);}'
[void][V]::SetProcessDPIAware(); $h = [V]::FindWindow([NullString]::Value, 'Hey Lola'); $r = New-Object V+R; [void][V]::GetWindowRect($h, [ref]$r)
Start-Process node -ArgumentList '--no-warnings', 'por-nu.mjs', '--auto' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
$e = (Get-Date).AddSeconds(12); $raak = 0; $keer = 0; $was = $false
while ((Get-Date) -lt $e) { $b = New-Object Drawing.Bitmap ($r.r - $r.l), ($r.b - $r.t); $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($r.l, $r.t, 0, 0, $b.Size); $n = 0
  for ($x = 155; $x -lt 200; $x += 2) { for ($y = 135; $y -lt 185; $y += 2) { $c = $b.GetPixel($x, $y); if ($c.R -gt 200 -and $c.G -gt 150 -and $c.B -lt 120) { $n++ } } }
  if ($n -gt 5) { $raak++; if (-not $was) { $keer++ }; $was = $true; if ($raak -eq 3) { $b.Save("$PSScriptRoot\kiek-por.png") } } else { $was = $false }; Start-Sleep -Milliseconds 150 }
"animatie gezien in $raak beelden, $keer keer gestart"
