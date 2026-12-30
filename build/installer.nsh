; Our own window for installing, updating and removing (build/setup, src/features/setup). electron-builder includes this file by itself.
; The window starts this same installer again with /S, and that one does the work. When the window cannot be shown,
; for example without WebView2, the plain pages of electron-builder follow as before. A silent start (/S) never shows it.

!macro ownWindow ARGUMENTS
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\window"
  File /r "${PROJECT_DIR}\dist-setup\*.*"
  SetOutPath "$TEMP"
  Push $0
  ClearErrors
  ExecWait '"$PLUGINSDIR\window\OneClickSetup.exe" ${ARGUMENTS} --version "${VERSION}" --key "${INSTALL_REGISTRY_KEY}" --unkey "${UNINSTALL_REGISTRY_KEY}" --exe "${APP_EXECUTABLE_FILENAME}"' $0
  ${If} ${Errors}
    StrCpy $0 10
  ${EndIf}
  ${If} $0 == 0
  ${OrIf} $0 == 1
    SetErrorLevel $0
    Quit
  ${EndIf}
  Pop $0
!macroend

!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${Silent}
    ${AndIfNot} ${UAC_IsInnerInstance}
      !ifdef ESTIMATED_SIZE
        !define OWN_SIZE "${ESTIMATED_SIZE}"
      !else
        !define OWN_SIZE "0"
      !endif
      ; $INSTDIR is empty here, except when the installer was started with /D=folder.
      ${If} ${isUpdated}
        !insertmacro ownWindow '--install "$EXEPATH" --folder "$INSTDIR" --size ${OWN_SIZE} --updated'
      ${Else}
        !insertmacro ownWindow '--install "$EXEPATH" --folder "$INSTDIR" --size ${OWN_SIZE}'
      ${EndIf}
    ${EndIf}
  !endif
!macroend

!macro customUnInit
  ${IfNot} ${Silent}
    ${If} $installMode == "all"
      !insertmacro ownWindow '--remove "$INSTDIR\${UNINSTALL_FILENAME}" --folder "$INSTDIR" --for allusers'
    ${Else}
      !insertmacro ownWindow '--remove "$INSTDIR\${UNINSTALL_FILENAME}" --folder "$INSTDIR" --for currentuser'
    ${EndIf}
  ${EndIf}
!macroend

; The installer keeps a copy of itself, so the next update downloads only what changed. When the app goes away, the copy goes too.
!macro customUnInstall
  !ifdef APP_INSTALLER_STORE_FILE
    ${IfNot} ${isUpdated}
      SetShellVarContext current
      Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
      Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}\..\current.blockmap"
      RMDir /r "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}\..\pending"
      RMDir "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}\.."
      ${If} $installMode == "all"
        SetShellVarContext all
      ${EndIf}
    ${EndIf}
  !endif
!macroend

; Versions up to 0.2.0 had files of the phone app in them, with paths of more than 260 characters. Their uninstaller cannot
; move such files, so every update failed. Nothing uses these files, so they go before the old version is removed.
!macro customInit
  ${If} ${FileExists} "$INSTDIR\resources\app.asar.unpacked\node_modules\@capacitor\*.*"
    Push $0
    nsExec::Exec '"$SYSDIR\cmd.exe" /c rd /s /q "\\?\$INSTDIR\resources\app.asar.unpacked\node_modules\@capacitor"'
    Pop $0
    Pop $0
  ${EndIf}
!macroend
