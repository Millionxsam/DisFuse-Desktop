const { contextBridge, ipcRenderer } = require("electron");

/* =====================================================================
   window.disfuse: what the pages may ask of the desktop app
   ---------------------------------------------------------------------
   A narrow, explicit bridge: no Node, no file system, no arbitrary IPC.
   The main process also checks every call comes from the app's origin.
   ===================================================================== */

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("disfuse", {
  isDesktop: true,
  platform: process.platform,

  info: () => invoke("app:info"),
  openExternal: (url) => invoke("app:openExternal", String(url)),
  checkForUpdates: () => invoke("app:checkForUpdates"),

  updates: {
    state: () => invoke("updater:state"),
    check: () => invoke("updater:check"),
    install: () => invoke("updater:install"),
    onState: (callback) => subscribe("disfuse:updater", callback),
  },
  isOnline: () => invoke("app:online"),
  clearDiscordLogin: () => invoke("app:clearDiscordLogin"),
  onNavigate: (callback) => subscribe("disfuse:navigate", callback),
  onLoginCancelled: (callback) => subscribe("disfuse:login-cancelled", callback),

  settings: {
    get: () => invoke("settings:get"),
    set: (patch) => invoke("settings:set", patch),
  },

  bots: {
    list: () => invoke("bots:list"),
    get: (id) => invoke("bots:get", String(id)),
    start: (bot) => invoke("bots:start", bot),
    startLast: (id) => invoke("bots:startLast", String(id)),
    stop: (id) => invoke("bots:stop", String(id)),
    stopAll: () => invoke("bots:stopAll"),
    setOptions: (id, options) => invoke("bots:setOptions", String(id), options),
    clearLogs: (id) => invoke("bots:clearLogs", String(id)),
    remove: (id) => invoke("bots:remove", String(id)),
    openFolder: (id) => invoke("bots:openFolder", String(id)),
    onUpdate: (callback) => subscribe("disfuse:bots:update", callback),
    onRemoved: (callback) => subscribe("disfuse:bots:removed", callback),
    onLogs: (callback) => subscribe("disfuse:bots:logs", callback),
  },

  runtime: {
    status: () => invoke("runtime:status"),
    install: (force = false) => invoke("runtime:install", Boolean(force)),
    onStatus: (callback) => subscribe("disfuse:runtime", callback),
  },
});
