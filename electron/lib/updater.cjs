const { EventEmitter } = require("node:events");
const { app } = require("electron");
const macSelf = require("./mac-self-update.cjs");

/* =====================================================================
   Updates
   ---------------------------------------------------------------------
   electron-updater reads where to look from the `publish` section of
   electron-builder.yml (GitHub Releases). An update downloads in the
   background and is installed either when the user picks "Restart to
   update", or the next time DisFuse quits, so a running bot is never
   restarted behind the user's back.

   Everything the user sees (Settings → Desktop app, the tray, the
   taskbar/Dock progress, notifications) follows one state object:

     status: "unsupported" | "idle" | "checking" | "up-to-date"
           | "downloading" | "ready" | "installing" | "error"
     version         the version being downloaded / ready
     progress        { percent, transferred, total, bytesPerSecond }
     error           message for status "error"
     checkedAt       ms timestamp of the last finished check

   macOS builds without a Developer ID can't go through Squirrel.Mac,
   so they download and install through mac-self-update.cjs instead.
   ===================================================================== */

const RECHECK_EVERY = 4 * 60 * 60 * 1000;

class Updater extends EventEmitter {
  constructor() {
    super();
    this.state = {
      status: app.isPackaged ? "idle" : "unsupported",
      currentVersion: app.getVersion(),
      version: null,
      releaseNotes: null,
      progress: null,
      error: null,
      checkedAt: null,
    };
    this.native = null;
    this.selfInstall = false; /* macOS ad hoc: our own download + swap */
    this.stagedApp = null;
    this.downloadAbort = null;
    this.beforeInstall = async () => true;
    this.ready = this.#setUp();
  }

  /** main.cjs: confirm with the user and stop bots; false cancels the restart. */
  setBeforeInstall(fn) {
    this.beforeInstall = fn;
  }

  #set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit("state", this.state);
  }

  async #setUp() {
    if (!app.isPackaged) return;
    try {
      ({ autoUpdater: this.native } = require("electron-updater"));
    } catch {
      this.#set({ status: "unsupported" });
      return;
    }
    if (process.platform === "darwin") this.selfInstall = await macSelf.isAdHocSigned();

    const u = this.native;
    u.logger = {
      info: () => {},
      debug: () => {},
      warn: (m) => console.warn("[updater]", m),
      error: (m) => console.error("[updater]", m),
    };
    u.autoDownload = !this.selfInstall;
    u.autoInstallOnAppQuit = !this.selfInstall;
    u.allowDowngrade = false;

    u.on("checking-for-update", () => this.#set({ status: "checking", error: null }));
    u.on("update-not-available", () => this.#set({ status: "up-to-date", version: null, progress: null, checkedAt: Date.now() }));
    u.on("update-available", (info) => {
      this.#set({ status: "downloading", version: info.version, releaseNotes: notesText(info.releaseNotes), progress: zeroProgress(info), checkedAt: Date.now() });
      if (this.selfInstall) this.#selfDownload(info);
    });
    u.on("download-progress", (p) => {
      if (this.state.status !== "downloading") return;
      this.#set({ progress: { percent: p.percent, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond } });
    });
    u.on("update-downloaded", (info) => {
      if (this.selfInstall) return;
      this.#set({ status: "ready", version: info.version, progress: null });
      this.emit("ready", this.state);
    });
    u.on("error", (error) => {
      /* Squirrel or a download failing after the check. */
      if (this.state.status === "installing" || this.state.status === "ready") return;
      this.#set({ status: "error", error: friendlyError(error), progress: null });
    });

    setInterval(() => this.check(), RECHECK_EVERY).unref();
  }

  async #selfDownload(info) {
    this.downloadAbort?.abort();
    const abort = (this.downloadAbort = new AbortController());
    try {
      this.stagedApp = await macSelf.download(info, {
        signal: abort.signal,
        onProgress: (progress) => !abort.signal.aborted && this.#set({ progress }),
      });
      if (abort.signal.aborted) return;
      this.#set({ status: "ready", progress: null });
      this.emit("ready", this.state);
    } catch (error) {
      if (abort.signal.aborted) return;
      this.#set({ status: "error", error: friendlyError(error), progress: null });
    } finally {
      if (this.downloadAbort === abort) this.downloadAbort = null;
    }
  }

  /** Looks for a newer release; downloads it if there is one. */
  async check() {
    await this.ready;
    if (!this.native) return this.state;
    /* Already on the way, or waiting for a restart: nothing to check. */
    if (["checking", "downloading", "ready", "installing"].includes(this.state.status)) return this.state;
    this.#set({ status: "checking", error: null });
    try {
      const result = await this.native.checkForUpdates();
      if (!result?.isUpdateAvailable && this.state.status === "checking")
        this.#set({ status: "up-to-date", version: null, checkedAt: Date.now() });
    } catch (error) {
      this.#set({ status: "error", error: friendlyError(error), checkedAt: Date.now() });
    }
    return this.state;
  }

  /** "Restart to update": quit (after main.cjs's say-so) and install right away. */
  async installNow() {
    await this.ready;
    if (this.state.status !== "ready") return false;
    if (this.selfInstall) {
      const blocker = macSelf.installBlocker();
      if (blocker) {
        this.#set({ status: "error", error: blocker });
        return false;
      }
    }
    if (!(await this.beforeInstall())) return false;
    this.#set({ status: "installing" });
    if (this.selfInstall) {
      macSelf.scheduleSwap(this.stagedApp, { relaunch: true });
      this.stagedApp = null;
      app.quit();
    } else {
      /* Windows: silent install, then reopen. */
      setImmediate(() => this.native.quitAndInstall(true, true));
    }
    return true;
  }

  /** Quitting with an update waiting: install it on the way out (macOS ad hoc only; electron-updater does the rest). */
  installOnQuit() {
    if (!this.selfInstall || this.state.status !== "ready" || !this.stagedApp) return;
    if (macSelf.installBlocker()) return;
    macSelf.scheduleSwap(this.stagedApp, { relaunch: false });
    this.stagedApp = null;
  }
}

function zeroProgress(info) {
  const total = (info.files ?? []).reduce((max, f) => Math.max(max, f.size ?? 0), 0);
  return { percent: 0, transferred: 0, total, bytesPerSecond: 0 };
}

function notesText(notes) {
  if (!notes) return null;
  const text = Array.isArray(notes) ? notes.map((n) => n.note ?? "").join("\n") : String(notes);
  return text.replace(/<[^>]+>/g, "").trim() || null;
}

function friendlyError(error) {
  const message = String(error?.message ?? error ?? "Unknown error");
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|net::/i.test(message))
    return "Couldn't reach the update server. Check your internet connection and try again.";
  if (/code signature|did not pass validation|code failed to satisfy/i.test(message))
    return "macOS rejected the update's signature. Download the new version from disfuse.xyz instead.";
  /* The newest GitHub release has no latest.yml / latest-mac.yml: its
     publish didn't finish (electron-builder uploads them last). */
  if (/Cannot find latest.*\.yml|latest(-mac|-linux)?\.yml.*404/is.test(message))
    return "The newest release is missing its update files, so it can't be installed automatically yet. Try again later, or download it from disfuse.xyz.";
  if (/No published versions|Unable to find latest version/i.test(message)) return "No release was found on the update server.";
  if (/404/.test(message)) return "The update server couldn't find the new version's files. Try again later, or download it from disfuse.xyz.";
  return message.split("\n")[0].slice(0, 300);
}

module.exports = new Updater();
