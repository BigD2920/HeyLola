CreateObject("WScript.Shell").Run "powershell -NoProfile -STA -ExecutionPolicy Bypass -File """ & Replace(WScript.ScriptFullName, ".vbs", ".ps1") & """", 0, False
