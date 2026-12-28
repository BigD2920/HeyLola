@echo off
title Hey Lola verder bouwen
cd /d "%~dp0"
del baas.stop 2>nul
powershell -NoProfile -Command "if(-not (Get-CimInstance Win32_Process -Filter \"name='node.exe'\" | Where-Object {$_.CommandLine -match 'baas.mjs'})){ Start-Process node -ArgumentList 'baas.mjs' -WindowStyle Hidden }; if(-not (Get-CimInstance Win32_Process -Filter \"name='powershell.exe'\" | Where-Object {$_.CommandLine -match 'File .*wakker.ps1'})){ Start-Process powershell -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File ..\wakker.ps1' -WindowStyle Hidden }"
mode con cols=125 lines=42
node meekijken.mjs
