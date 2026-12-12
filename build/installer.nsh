; DisFuse look for the Windows (NSIS) installer and uninstaller.
; electron-builder includes this file ahead of its own installer script
; (nsis.include in electron-builder.yml), so the defines below are in
; place before MUI2 builds its pages. The bitmaps are drawn from
; build/installer/art.html by `npm run installer:art`.

; ---- Look ---------------------------------------------------------------

; Segoe UI instead of the old MS Shell Dlg, on every page.
SetFont "Segoe UI" 9

; Welcome/finish pages and the header band: the DisFuse navy with light
; text, matching the sidebar and header bitmaps.
!define MUI_BGCOLOR "06142B"
!define MUI_TEXTCOLOR "F3F7FB"
!define MUI_HEADER_TRANSPARENT_TEXT
; Themed check boxes ignore the text colour and would draw black text on
; the navy finish page; classic ones follow it.
!define MUI_FORCECLASSICCONTROLS
!define MUI_FINISHPAGE_LINK_COLOR "6FB6FF"

; Ask before abandoning a half-finished install.
!define MUI_ABORTWARNING
!define MUI_UNABORTWARNING

; ---- Installer pages ----------------------------------------------------

!ifndef BUILD_UNINSTALLER

  ; electron-builder's assisted installer has no welcome page of its own.
  ; Skipped on updates, like the other pages.
  !macro customWelcomePage
    !insertmacro skipPageIfUpdated
    !define MUI_WELCOMEPAGE_TITLE "Welcome to DisFuse"
    !define MUI_WELCOMEPAGE_TITLE_3LINES
    !define MUI_WELCOMEPAGE_TEXT "Build Discord bots with blocks, then run them right here on your own computer.$\r$\n$\r$\nThis will install DisFuse ${VERSION}. It only takes a moment, and you can keep using your computer while it works.$\r$\n$\r$\nClick Next to continue."
    !insertmacro MUI_PAGE_WELCOME
  !macroend

  ; Read by the MUI_PAGE_FINISH electron-builder adds (with its own
  ; "Run DisFuse" check box).
  !define MUI_FINISHPAGE_TITLE "DisFuse is ready"
  !define MUI_FINISHPAGE_TITLE_3LINES
  !define MUI_FINISHPAGE_TEXT "DisFuse ${VERSION} is installed. You'll find it in the Start menu and on your desktop.$\r$\n$\r$\nSign in with Discord to pick up your projects, or start a new bot from scratch."
  !define MUI_FINISHPAGE_RUN_TEXT "Open DisFuse now"
  !define MUI_FINISHPAGE_LINK "Visit disfuse.xyz"
  !define MUI_FINISHPAGE_LINK_LOCATION "https://disfuse.xyz"
  !define MUI_FINISHPAGE_NOREBOOTSUPPORT

  ; The progress page's header.
  !define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "Installation complete"
  !define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "DisFuse was installed successfully."

!else

  ; ---- Uninstaller pages ------------------------------------------------

  !macro customUnWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "Uninstall DisFuse"
    !define MUI_WELCOMEPAGE_TITLE_3LINES
    !define MUI_WELCOMEPAGE_TEXT "This will remove DisFuse ${VERSION} from your computer.$\r$\n$\r$\nYour bots and projects live in your DisFuse account, so they'll still be there if you come back.$\r$\n$\r$\nClick Next to continue."
    !insertmacro MUI_UNPAGE_WELCOME
  !macroend

  !define MUI_FINISHPAGE_TITLE "DisFuse was removed"
  !define MUI_FINISHPAGE_TITLE_3LINES
  !define MUI_FINISHPAGE_TEXT "DisFuse has been uninstalled from your computer.$\r$\n$\r$\nThanks for building with us."
  !define MUI_FINISHPAGE_LINK "Visit disfuse.xyz"
  !define MUI_FINISHPAGE_LINK_LOCATION "https://disfuse.xyz"
  !define MUI_FINISHPAGE_NOREBOOTSUPPORT

!endif
