; SPEC "Migration" (T23): the first install turns off the tools Nexus replaces, ActivityWatch with its bundled
; TimeLog uploader (aw-timelog) and Meeting Transcriber, without uninstalling them or touching their data.
; It writes migration.log in Nexus's data folder: the first line is the install date (TimeLog never uploads
; that day or earlier, see modules/timelog/upload.rs), then what was done and how to undo it. The file also
; marks the migration as done, so updates never run it again and a tool turned back on stays on.

; A StartupApproved value starting with 03 is "disabled", as Task Manager's Startup apps writes it; the entry
; itself stays, and Task Manager can turn it back on.
!define MIGRATION_APPROVED "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved"
!define MIGRATION_DISABLED "030000000000000000000000"

Var MigrationLog
Var MigrationNote

!macro MigrationStop EXE
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /T /IM "${EXE}"'
  Pop $R0
  ${If} $R0 = 0
    FileWrite $MigrationLog "Stopped ${EXE}$\r$\n"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${IfNot} ${FileExists} "$APPDATA\${BUNDLEID}\migration.log"
    CreateDirectory "$APPDATA\${BUNDLEID}"
    FileOpen $MigrationLog "$APPDATA\${BUNDLEID}\migration.log" w
    ${GetTime} "" "L" $R1 $R2 $R3 $R4 $R5 $R6 $R7
    FileWrite $MigrationLog "$R3-$R2-$R1$\r$\n"
    FileWrite $MigrationLog "Nexus turned off the tools it replaces. Nothing was uninstalled and no data was deleted.$\r$\n"
    ; The uploader first: its auto-updater reopens ActivityWatch. aw-qt's tree takes the server and watchers.
    !insertmacro MigrationStop "aw-timelog.exe"
    !insertmacro MigrationStop "aw-qt.exe"
    !insertmacro MigrationStop "aw-server.exe"
    !insertmacro MigrationStop "aw-server-rust.exe"
    !insertmacro MigrationStop "aw-watcher-window.exe"
    !insertmacro MigrationStop "aw-watcher-afk.exe"
    !insertmacro MigrationStop "MeetingTranscriber.App.exe"
    ; ActivityWatch starts at sign-in from its installer's Startup shortcut or from aw-qt's own Run value, and
    ; aw-qt starts aw-timelog. Meeting Transcriber has no autostart.
    ${If} ${FileExists} "$SMSTARTUP\ActivityWatch.lnk"
      WriteRegBin HKCU "${MIGRATION_APPROVED}\StartupFolder" "ActivityWatch.lnk" ${MIGRATION_DISABLED}
      FileWrite $MigrationLog "Turned off at sign-in: ActivityWatch.lnk in the Startup folder$\r$\n"
    ${EndIf}
    ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "ActivityWatch"
    ${If} $R0 != ""
      WriteRegBin HKCU "${MIGRATION_APPROVED}\Run" "ActivityWatch" ${MIGRATION_DISABLED}
      FileWrite $MigrationLog "Turned off at sign-in: the ActivityWatch Run value$\r$\n"
    ${EndIf}
    FileWrite $MigrationLog "$\r$\nTo go back: turn off TimeLog in Nexus first (both upload as this PC), then Task Manager > Startup apps > ActivityWatch > Enable and open ActivityWatch; it starts the TimeLog uploader. Meeting Transcriber opens from its Start menu or Desktop shortcut.$\r$\n"
    FileClose $MigrationLog
    StrCpy $MigrationNote "$\r$\n$\r$\nActivityWatch, the TimeLog uploader and Meeting Transcriber were turned off, not uninstalled. What was done and how to undo it: $APPDATA\${BUNDLEID}\migration.log"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_FINISHPAGE_TEXT_LARGE
  !define MUI_FINISHPAGE_TEXT "$(MUI_TEXT_FINISH_INFO_TEXT)$MigrationNote"
!macroend
