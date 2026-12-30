# electron-builder also compiles a silent helper to generate the uninstaller.
!ifdef BUILD_UNINSTALLER
  !ifdef DISPLAY_LANG_SELECTOR
    !undef DISPLAY_LANG_SELECTOR
  !endif
!endif

!macro customInstall
  Push $0
  FileOpen $0 "$INSTDIR\resources\installer-language.txt" w
  ${If} $LANGUAGE == 1049
    FileWrite $0 "ru"
  ${Else}
    FileWrite $0 "en"
  ${EndIf}
  FileClose $0
  Pop $0
!macroend
