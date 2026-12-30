; Hey Lola Windows-installer (NSIS). Installeert per gebruiker in
; %LOCALAPPDATA%\Programs\HeyLola: geen beheerdersrechten nodig.
; De klaargezette bestanden staan in STAGING (standaard ..\build\installer-staging).
Unicode true
!define APPNAAM "Hey Lola"
!define VERSIE "0.1.0"
!ifndef STAGING
  !define STAGING "..\build\installer-staging"
!endif
!ifndef UITVOER
  !define UITVOER "..\installer-out"
!endif

Name "${APPNAAM}"
OutFile "${UITVOER}\HeyLola-Setup-${VERSIE}.exe"
InstallDir "$LOCALAPPDATA\Programs\HeyLola"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!define MUI_FINISHPAGE_RUN "$INSTDIR\node.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS '"$INSTDIR\app\launcher.cjs"'
!define MUI_FINISHPAGE_RUN_TEXT "Hey Lola nu starten"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "Dutch"

Section "Hey Lola" SecHoofd
  SetOutPath "$INSTDIR"
  File /r "${STAGING}\*.*"
  CreateDirectory "$SMPROGRAMS\Hey Lola"
  CreateShortCut "$SMPROGRAMS\Hey Lola\Hey Lola.lnk" "$INSTDIR\node.exe" '"$INSTDIR\app\launcher.cjs"' "$INSTDIR\node.exe" 0 SW_SHOWNORMAL "" "Start Hey Lola"
  CreateShortCut "$SMPROGRAMS\Hey Lola\Hey Lola verwijderen.lnk" "$INSTDIR\uninstall.exe"
  CreateShortCut "$DESKTOP\Hey Lola.lnk" "$INSTDIR\node.exe" '"$INSTDIR\app\launcher.cjs"' "$INSTDIR\node.exe" 0 SW_SHOWNORMAL "" "Start Hey Lola"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\HeyLola" "DisplayName" "${APPNAAM}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\HeyLola" "DisplayVersion" "${VERSIE}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\HeyLola" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\HeyLola" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\HeyLola" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\HeyLola" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Hey Lola.lnk"
  RMDir /r "$SMPROGRAMS\Hey Lola"
  ; Je eigen gegevens en .env in %APPDATA%\HeyLola blijven staan.
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\HeyLola"
SectionEnd
