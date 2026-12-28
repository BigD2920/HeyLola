@echo off
setlocal
chcp 65001 >nul
title Hey Lola
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto geen_node
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 goto geen_node
node scripts/start.mjs
if errorlevel 1 pause
exit /b

:geen_node
echo.
echo  Hey Lola heeft Node.js 22.13 of nieuwer nodig.
echo  Download de LTS-versie op https://nodejs.org, installeer ze en probeer opnieuw.
echo.
pause
exit /b 1
