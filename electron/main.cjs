const path = require("node:path");
const { app, ipcMain, dialog, shell, Notification, nativeTheme, net, powerSaveBlocker } = require("electron");

const { Store } = require("./lib/store.cjs");
const { registerAppProtocol, APP_ORIGIN } = require("./lib/protocol.cjs");
const { Windows, openExternal } = require("./lib/windows.cjs");
const { AppTray } = require("./lib/tray.cjs");
const { buildMenu } = require("./lib/menu.cjs");
const { Runtime } = require("./lib/bots/runtime.cjs");
const { BotManager } = require("./lib/bots/manager.cjs");
const updater = require("./lib/updater.cjs");

/* =====================================================================
   DisFuse desktop: the main process
   ---------------------------------------------------------------------
   Quitting, and what happens to running bots:

   - Bots keep running while the app is open, whatever page or project
     is on screen, or with every window closed on macOS.
   - Quitting stops every bot except those set to "keep running after
     DisFuse closes". If any of those are running, DisFuse stays in the
     background (menu bar / tray only) just to run them.
   - "Quit DisFuse and stop all bots" in the tray menu ends everything.
   ===================================================================== */

const DEV_SERVER = process.env.DISFUSE_DEV_SERVER || null;
const RENDERER_DIR = path.join(__dirname, "..", "dist", "renderer");
const PRELOAD = path.join(__dirname, "preload.cjs");

app.setName("DisFuse");
if (process.platform === "win32") app.setAppUserModelId("xyz.disfuse.desktop");

/* One DisFuse at a time: a second launch focuses the first, which is
   also how a background DisFuse comes back when its icon is clicked. */
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

/* disfuse:// links open the matching page, e.g. disfuse://projects. */
if (process.defaultApp) app.setAsDefaultProtocolClient("disfuse", process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient("disfuse");

const settings = new Store("settings", {
  windowBounds: null,
  windowMaximized: false,
  alwaysShowTray: false,
  notifyOnCrash: true,
  notifyOnOnline: false,
  confirmQuitWithBots: true,
  preventSleepWhileHosting: false,
});

let windows;
let bots;
let runtime;
let tray;
let quitting = false;
let sleepBlocker = null;

function routeFromDeepLink(link) {
  try {
    const url = new URL(link);
    const route = `/${url.host}${url.pathname}`.replace(/\/+$/, "") || "/projects";
    return route + url.search;
  } catch {
    return null;
  }
}

app.on("second-instance", (_event, argv) => {
  const link = argv.find((arg) => arg.startsWith("disfuse://"));
  windows?.showMain(link ? routeFromDeepLink(link) : undefined);
  tray?.setBackgroundMode(false);
  if (process.platform === "darwin") app.dock?.show();
});

app.on("open-url", (event, link) => {
  event.preventDefault();
  if (app.isReady()) windows.showMain(routeFromDeepLink(link));
  else app.once("ready", () => windows.showMain(routeFromDeepLink(link)));
});

/* ---- Quitting -------------------------------------------------------- */

/** Asks before stopping bots on the way out. Resolves false to cancel. */
async function confirmQuit(count) {
  if (!count || !settings.get("confirmQuitWithBots")) return true;
  const { response, checkboxChecked } = await dialog.showMessageBox({
    type: "question",
    buttons: [`Quit and stop ${count === 1 ? "the bot" : `${count} bots`}`, "Cancel"],
    defaultId: 0,
    cancelId: 1,
    message: `${count === 1 ? "A bot is" : `${count} bots are`} running on this computer.`,
    detail:
      `Quitting DisFuse stops ${count === 1 ? "it" : "them"}. To keep a bot running after you close DisFuse, turn on "Keep running after DisFuse closes" in its hosting panel.`,
    checkboxLabel: "Don't ask me again",
  });
  if (checkboxChecked) settings.set({ confirmQuitWithBots: false });
  return response === 0;
}

/**
 * "Close the app": stop the bots that shouldn't outlive it. If any bot
 * is set to keep running, stay in the background with only the tray
 * icon; otherwise really quit.
 */
async function quitApp() {
  const running = bots.running();
  const keep = running.filter((bot) => bot.options.keepAlive);
  const stopping = running.length - keep.length;

  if (!(await confirmQuit(stopping))) return;
  await bots.stopAll({ exceptKeepAlive: true });

  if (keep.length) return enterBackground(keep.length);
  quitting = true;
  app.quit();
}

/** Everything stops: the tray's "Quit DisFuse and stop all bots". */
async function quitCompletely() {
  const running = bots.running();
  if (running.length) {
    const { response } = await dialog.showMessageBox({
      type: "warning",
      buttons: [`Stop ${running.length === 1 ? "the bot" : `all ${running.length} bots`} and quit`, "Cancel"],
      defaultId: 0,
      cancelId: 1,
      message: "Quit DisFuse completely?",
      detail: "Every bot running on this computer will go offline, including the ones set to keep running.",
    });
    if (response !== 0) return;
  }
  await bots.stopAll();
  quitting = true;
  app.quit();
}

function enterBackground(count) {
  for (const win of windows.all()) win.destroy();
  if (process.platform === "darwin") app.dock?.hide();
  tray.setBackgroundMode(true);
  if (Notification.isSupported())
    new Notification({
      title: "DisFuse is still running",
      body: `${count === 1 ? "A bot is" : `${count} bots are`} still online. Use the ${process.platform === "darwin" ? "menu bar" : "tray"} icon to open DisFuse or stop ${count === 1 ? "it" : "them"}.`,
      silent: true,
    }).show();
}

/* Windows/Linux: closing the last window is closing the app, so it asks
   first (and can be cancelled with the window still open). macOS:
   closing the window isn't quitting; the app and its bots stay in the
   Dock, as Mac apps do. */
function interceptClose() {
  return !quitting && process.platform !== "darwin" && windows.all().length === 1;
}

function onAllWindowsClosed() {}

app.on("before-quit", (event) => {
  if (quitting) return;
  /* Cmd+Q, the Dock's Quit, logging out: go through the same decision. */
  event.preventDefault();
  quitApp();
});

app.on("will-quit", () => {
  /* An update waiting (macOS ad hoc builds): swap it in once we've exited. */
  updater.installOnQuit();
  bots?.killAll();
  bots?.flush();
  settings.flush();
});

/* Killed from outside (terminal, task manager, OS shutdown): stop the
   bots on the way out rather than leaving them behind. */
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    bots?.killAll();
    bots?.flush();
    settings.flush();
    app.exit(0);
  });

app.on("window-all-closed", () => {
  /* Handled by onAllWindowsClosed; keeping this listener stops Electron's default quit. */
});

app.on("activate", () => {
  if (!windows.all().length) {
    app.dock?.show();
    tray.setBackgroundMode(false);
    windows.showMain();
  }
});

/* ---- Hosting events --------------------------------------------------- */

function notify(title, body, route) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  if (route) n.on("click", () => windows.showMain(route));
  n.show();
}

function updateSleepBlocker() {
  const want = settings.get("preventSleepWhileHosting") && bots.running().length > 0;
  if (want && sleepBlocker === null) sleepBlocker = powerSaveBlocker.start("prevent-app-suspension");
  if (!want && sleepBlocker !== null) {
    powerSaveBlocker.stop(sleepBlocker);
    sleepBlocker = null;
  }
}

function wireBots() {
  bots.on("update", (summary) => {
    windows.broadcast("disfuse:bots:update", summary);
    tray.update();
    updateSleepBlocker();
  });
  bots.on("removed", ({ id }) => {
    windows.broadcast("disfuse:bots:removed", { id });
    tray.update();
  });
  bots.on("logs", (batch) => windows.broadcast("disfuse:bots:logs", batch));
  bots.on("crashed", (bot) => {
    if (settings.get("notifyOnCrash")) notify(`${bot.name} stopped unexpectedly`, bot.error ?? "Open its console to see what happened.", `/hosting?bot=${bot.id}`);
  });
  bots.on("online", (bot) => {
    if (settings.get("notifyOnOnline")) notify(`${bot.name} is online`, `Logged in as ${bot.ready?.tag ?? "your bot"}.`, `/hosting?bot=${bot.id}`);
  });
  runtime.on("status", (status) => windows.broadcast("disfuse:runtime", status));

  /* Uptime in the tray menu. */
  setInterval(() => bots.running().length && tray.update(), 30_000).unref();
}

/* ---- Updates ---------------------------------------------------------- */

function wireUpdates() {
  /* "Restart to update": the same say-so as quitting, but every bot stops
     (DisFuse reopens on the new version straight away). */
  updater.setBeforeInstall(async () => {
    const running = bots.running();
    if (running.length) {
      const { response } = await dialog.showMessageBox({
        type: "question",
        buttons: ["Restart and update", "Cancel"],
        defaultId: 0,
        cancelId: 1,
        message: `Restart DisFuse to install ${updater.state.version}?`,
        detail: `${running.length === 1 ? "Your running bot" : `All ${running.length} running bots`} will go offline while DisFuse restarts. You can start ${running.length === 1 ? "it" : "them"} again once it reopens.`,
      });
      if (response !== 0) return false;
    }
    await bots.stopAll();
    quitting = true;
    return true;
  });

  let lastStatus = null;
  updater.on("state", (state) => {
    windows.broadcast("disfuse:updater", state);
    /* Download progress on the Dock icon / taskbar button. */
    const fraction = state.status === "downloading" ? Math.max(0.01, (state.progress?.percent ?? 0) / 100) : -1;
    for (const win of windows.all()) win.setProgressBar(fraction);
    if (state.status !== lastStatus) tray.update();
    lastStatus = state.status;
  });
  updater.on("ready", (state) => {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: `DisFuse ${state.version} is ready to install`,
      body: "Restart DisFuse to update now, or it will update the next time you quit.",
    });
    n.on("click", () => windows.showMain("/settings/desktop"));
    n.show();
  });
}

/** Menu / tray "Check for Updates…": show the status where it's visible. */
function checkForUpdatesFromMenu() {
  windows.showMain("/settings/desktop");
  updater.check();
}

/* ---- IPC --------------------------------------------------------------- */

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    /* Only the app's own pages may use the bridge. */
    const origin = new URL(event.senderFrame?.url ?? "about:blank").origin;
    if (origin !== APP_ORIGIN) throw new Error("Not allowed");
    return fn(...args);
  });
}

function wireIpc() {
  handle("app:info", () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch, packaged: app.isPackaged }));
  handle("app:openExternal", (url) => openExternal(url));
  handle("app:checkForUpdates", () => updater.check());
  handle("updater:state", () => updater.state);
  handle("updater:check", () => updater.check());
  handle("updater:install", () => updater.installNow());
  handle("app:online", () => net.isOnline());
  handle("app:clearDiscordLogin", () => windows.clearDiscordLogin());
  handle("settings:get", () => {
    const { windowBounds, windowMaximized, ...rest } = settings.get();
    return { ...rest, openAtLogin: app.getLoginItemSettings().openAtLogin };
  });
  handle("settings:set", (patch) => {
    const allowed = ["alwaysShowTray", "notifyOnCrash", "notifyOnOnline", "confirmQuitWithBots", "preventSleepWhileHosting"];
    const clean = Object.fromEntries(Object.entries(patch ?? {}).filter(([k]) => allowed.includes(k)).map(([k, v]) => [k, Boolean(v)]));
    if ("openAtLogin" in (patch ?? {})) app.setLoginItemSettings({ openAtLogin: Boolean(patch.openAtLogin) });
    settings.set(clean);
    tray.update();
    updateSleepBlocker();
    return settings.get();
  });

  handle("bots:list", () => bots.list());
  handle("bots:get", (id) => ({ bot: bots.summary(id), logs: bots.logs(id) }));
  handle("bots:start", (bot) => bots.start(bot));
  handle("bots:startLast", (id) => bots.startLast(id));
  handle("bots:stop", (id) => bots.stop(id));
  handle("bots:stopAll", () => bots.stopAll());
  handle("bots:setOptions", (id, options) => bots.setOptions(id, options));
  handle("bots:clearLogs", (id) => bots.clearLogs(id));
  handle("bots:remove", (id) => bots.remove(id));
  handle("bots:openFolder", (id) => shell.openPath(bots.dir(id)));
  handle("runtime:status", () => runtime.status());
  handle("runtime:install", async (force) => {
    if (force && bots.running().length) throw new Error("Stop your running bots before updating Node.js.");
    const r = await runtime.install({ force: Boolean(force) });
    return { version: r.version };
  });
}

/* ---- Start ------------------------------------------------------------ */

app.whenReady().then(() => {
  nativeTheme.themeSource = "dark";
  registerAppProtocol({ rendererDir: RENDERER_DIR, devServer: DEV_SERVER });

  runtime = new Runtime();
  bots = new BotManager(runtime);
  windows = new Windows({ store: settings, preload: PRELOAD, onAllClosed: onAllWindowsClosed, interceptClose, onLastClose: quitApp });
  tray = new AppTray({ bots, windows, store: settings, onQuit: quitCompletely, updater });

  wireBots();
  wireIpc();
  wireUpdates();
  buildMenu({ windows, onQuit: quitApp, checkForUpdates: checkForUpdatesFromMenu });

  const link = process.argv.find((arg) => arg.startsWith("disfuse://"));
  windows.showMain(link ? routeFromDeepLink(link) : undefined);
  tray.update();
  updater.check();
});
