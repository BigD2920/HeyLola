# Test het organigram en de por-animatie in een tijdelijk tweede venster met nagemaakte AI's. Raakt de echte bestanden niet aan.
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class V{[StructLayout(LayoutKind.Sequential)]public struct R{public int l,t,r,b;}[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindow(string c,string n);[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();}'
[void][V]::SetProcessDPIAware(); $m = "$env:TEMP\lola-orgtest"; New-Item -ItemType Directory -Force $m | Out-Null; $u = New-Object Text.UTF8Encoding $true
[IO.File]::WriteAllText("$m\schermpje.ps1", [IO.File]::ReadAllText("$PSScriptRoot\schermpje.ps1").Replace("'HeyLolaSchermpje'", "'HeyLolaOrgTest'").Replace('Title="Hey Lola"', 'Title="Hey Lola org"'), $u)
function Nu { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
$s = Get-Content "$PSScriptRoot\status.json" -Raw -Encoding UTF8 | ConvertFrom-Json; $n0 = Nu; $s.tijd = $n0 + 60000; $s.laatste = $n0
$s.actief = @(1..13 | % { @{ naam = "test-ai-$_"; t = $n0 - $_ * 20000; bezig = $false } }) + @(@{ naam = 'te-oud'; t = $n0 - 301000; bezig = $false }, @{ naam = 'rekent-lang'; t = $n0 - 900000; bezig = $true })
function Zet { [IO.File]::WriteAllText("$m\status.json", ($s | ConvertTo-Json -Depth 5 -Compress)) }; Zet
'{"x":600,"y":100,"groot":false,"wakker":false}' | Set-Content "$m\schermpje.json"; Copy-Item "$PSScriptRoot\knoppen.json" $m; Copy-Item "$PSScriptRoot\lokaal.json" $m; Remove-Item "$m\por.json", "$m\schermpje.fout" -ErrorAction SilentlyContinue
$voor = [V]::GetForegroundWindow(); $p = Start-Process powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$m\schermpje.ps1`"" -WindowStyle Hidden -PassThru; Start-Sleep 6; $h = [V]::FindWindow([NullString]::Value, 'Hey Lola org'); $r = New-Object V+R
function Foto { [void][V]::GetWindowRect($h, [ref]$r); $b = New-Object Drawing.Bitmap ($r.r - $r.l), ($r.b - $r.t); $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($r.l, $r.t, 0, 0, $b.Size); $b }
$f = @(Foto); $s.actief = @($s.actief | select -First 3); Zet; Start-Sleep 3; $c0 = (Get-Process -Id $p.Id).CPU; Start-Sleep 5; "rust: $([Math]::Round(((Get-Process -Id $p.Id).CPU - $c0) / 5 * 100, 1))% van een kern"
[IO.File]::WriteAllText("$m\por.json", "{`"t`":$(Nu),`"bezig`":true}"); $c0 = (Get-Process -Id $p.Id).CPU; $snel = @(); $e = (Get-Date).AddSeconds(5); while ((Get-Date) -lt $e) { $snel += Foto; Start-Sleep -Milliseconds 120 }; "tijdens por: $([Math]::Round(((Get-Process -Id $p.Id).CPU - $c0) / 5 * 100, 1))% van een kern, $($snel.Count) beelden"
$s.actief[1].t = Nu; Zet; Start-Sleep 3; $licht = Foto; "focus gelijk gebleven: $($voor -eq [V]::GetForegroundWindow())"; Get-Content "$m\schermpje.fout" -ErrorAction SilentlyContinue
Stop-Process -Id $p.Id -Force
$kies = @($f[0], $licht) + @($snel | ? { $_ } | select -Skip 2 -First 24); $b = New-Object Drawing.Bitmap 1520, 1900; $g = [Drawing.Graphics]::FromImage($b); $i = 0; $x = 0; $y = 0
foreach ($q in $kies) { if ($i -lt 2) { $g.DrawImage($q, $x, 0, $q.Width, $q.Height); $x += 380 } else { $k = $i - 2; $g.DrawImage($q, (New-Object Drawing.Rectangle (($k % 6) * 250), (440 + [Math]::Floor($k / 6) * 120), 240, 110), 60, 120, 260, 119, [Drawing.GraphicsUnit]::Pixel) }; $i++ }
$b.Save("$PSScriptRoot\kiek-org.png"); Remove-Item $m -Recurse -Force
