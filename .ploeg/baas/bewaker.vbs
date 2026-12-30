' Start de bewaker zonder zichtbaar venster
Set s = CreateObject("WScript.Shell")
s.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
s.Run "node bewaker.mjs", 0, True
