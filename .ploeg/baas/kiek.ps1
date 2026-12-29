# Test van het schermpje zonder de muis over te nemen: klikbericht sturen (optioneel) en alleen het venstertje zelf als beeld bewaren.
param([int]$kx = -1, [int]$ky = -1)
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class V{[StructLayout(LayoutKind.Sequential)]public struct R{public int l,t,r,b;}[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindow(string c,string n);[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);}'
[void][V]::SetProcessDPIAware(); $h = [V]::FindWindow([NullString]::Value, 'Hey Lola'); $r = New-Object V+R; [void][V]::GetWindowRect($h, [ref]$r); "$h $($r.l) $($r.t) $($r.r) $($r.b)"
if ($kx -ge 0) { $l = [IntPtr](($ky -shl 16) -bor $kx); [void][V]::PostMessage($h, 0x200, [IntPtr]0, $l); [void][V]::PostMessage($h, 0x201, [IntPtr]1, $l); [void][V]::PostMessage($h, 0x202, [IntPtr]0, $l); Start-Sleep 1; [void][V]::GetWindowRect($h, [ref]$r) }
$b = New-Object Drawing.Bitmap ($r.r - $r.l), ($r.b - $r.t); $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($r.l, $r.t, 0, 0, $b.Size); $b.Save("$PSScriptRoot\kiek.png"); Get-Content "$PSScriptRoot\schermpje.json"

