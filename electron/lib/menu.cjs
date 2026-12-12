const { Menu, app, BrowserWindow } = require("electron");
const { openExternal } = require("./windows.cjs");

/* The native application menu. On macOS it is also what makes the usual
   shortcuts (copy, paste, undo, select all) work in text fields. */
function buildMenu({ windows, onQuit, checkForUpdates }) {
  const mac = process.platform === "darwin";
  const go = (route) => () => windows.showMain(route);
  const focused = () => BrowserWindow.getFocusedWindow();

  const template = [
    ...(mac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { label: "Check for Updates…", click: checkForUpdates },
              { type: "separator" },
              { label: "Settings…", accelerator: "Cmd+,", click: go("/settings/desktop") },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { label: `Quit ${app.name}`, accelerator: "Cmd+Q", click: onQuit },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        { label: "New Project", accelerator: "CmdOrCtrl+N", click: go("/projects/new") },
        { label: "New Window", accelerator: "CmdOrCtrl+Shift+N", click: () => windows.create("/projects") },
        { type: "separator" },
        ...(mac ? [{ role: "close" }] : [{ label: "Settings", accelerator: "Ctrl+,", click: go("/settings/desktop") }, { type: "separator" }, { label: "Quit", accelerator: "Ctrl+Q", click: onQuit }]),
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { label: "Back", accelerator: mac ? "Cmd+[" : "Alt+Left", click: () => focused()?.webContents.navigationHistory.goBack() },
        { label: "Forward", accelerator: mac ? "Cmd+]" : "Alt+Right", click: () => focused()?.webContents.navigationHistory.goForward() },
        { type: "separator" },
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Go",
      submenu: [
        { label: "Projects", accelerator: "CmdOrCtrl+1", click: go("/projects") },
        { label: "Hosting", accelerator: "CmdOrCtrl+2", click: go("/hosting") },
        { label: "Explore", accelerator: "CmdOrCtrl+3", click: go("/explore") },
        { label: "Templates", accelerator: "CmdOrCtrl+4", click: go("/templates") },
        { label: "Workshop", accelerator: "CmdOrCtrl+5", click: go("/workshop") },
        { label: "Inbox", accelerator: "CmdOrCtrl+6", click: go("/inbox") },
        { label: "Settings", click: go("/settings") },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "Documentation", click: () => openExternal("https://docs.disfuse.xyz/docs/intro") },
        { label: "Desktop App Guide", click: () => openExternal("https://docs.disfuse.xyz/docs/Desktop/introduction") },
        { label: "Hosting Bots on This Computer", click: () => openExternal("https://docs.disfuse.xyz/docs/Desktop/hosting") },
        { label: "Hosting Troubleshooting", click: () => openExternal("https://docs.disfuse.xyz/docs/Desktop/troubleshooting") },
        { label: "DisFuse Discord Server", click: () => openExternal("https://discord.gg/Xwx4zkQcmJ") },
        { label: "disfuse.xyz", click: () => openExternal("https://disfuse.xyz") },
        { type: "separator" },
        { label: "Terms of Service", click: () => openExternal("https://disfuse.xyz/tos") },
        { label: "Privacy Policy", click: () => openExternal("https://disfuse.xyz/pp") },
        ...(mac ? [] : [{ type: "separator" }, { label: "Check for Updates…", click: checkForUpdates }, { role: "about" }]),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { buildMenu };
