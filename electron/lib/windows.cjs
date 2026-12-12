const path = require("node:path");
const { BrowserWindow, shell, screen, session, app } = require("electron");

const { isAppUrl, APP_ORIGIN } = require("./protocol.cjs");

/* =====================================================================
   Windows
   ---------------------------------------------------------------------
   Every app window shows https://disfuse.xyz/… (served locally, see
   protocol.cjs). What a window may navigate to:

   - another page of the app: fine;
   - Discord's sign-in for DisFuse: opened in a sign-in window of its own
     instead, and the token it hands back is loaded into the app;
   - anything else: opened in the user's browser, never inside the app.
   ===================================================================== */

const DISFUSE_CLIENT_ID = "1234163623081934889";
const BG = "#050913";

const isDisfuseLogin = (value) => {
  try {
    const url = new URL(value);
    return (
      url.hostname.endsWith("discord.com") &&
      url.pathname.startsWith("/oauth2/authorize") &&
      url.searchParams.get("client_id") === DISFUSE_CLIENT_ID &&
      url.searchParams.get("response_type") === "token"
    );
  } catch {
    return false;
  }
};

function openExternal(url) {
  try {
    const parsed = new URL(url);
    if (["http:", "https:", "mailto:"].includes(parsed.protocol)) shell.openExternal(parsed.toString());
  } catch {
    /* Not a URL we open. */
  }
}

class Windows {
  constructor({ store, preload, onAllClosed, interceptClose, onLastClose }) {
    this.interceptClose = interceptClose;
    this.onLastClose = onLastClose;
    this.store = store;
    this.preload = preload;
    this.onAllClosed = onAllClosed;
    this.main = null;
    this.loginWindow = null;
  }

  webPreferences() {
    return {
      preload: this.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
      backgroundThrottling: true,
    };
  }

  all() {
    return BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w !== this.loginWindow);
  }

  /** The main window, created if needed, brought to the front. */
  showMain(route) {
    if (this.main && !this.main.isDestroyed()) {
      if (route) this.navigate(this.main, route);
      if (this.main.isMinimized()) this.main.restore();
      this.main.show();
      this.main.focus();
      return this.main;
    }
    this.main = this.create(route ?? "/projects", { remember: true });
    this.main.on("closed", () => (this.main = null));
    return this.main;
  }

  navigate(win, route) {
    win.webContents.send("disfuse:navigate", route);
  }

  savedBounds() {
    const saved = this.store.get("windowBounds");
    if (!saved) return { width: 1360, height: 880 };
    /* Off every screen (a monitor was unplugged): use the default place. */
    const visible = screen.getAllDisplays().some(({ workArea: a }) => saved.x < a.x + a.width && saved.x + saved.width > a.x && saved.y < a.y + a.height && saved.y + saved.height > a.y);
    return visible ? saved : { width: saved.width, height: saved.height };
  }

  create(route = "/projects", { remember = false } = {}) {
    const bounds = remember ? this.savedBounds() : { width: 1280, height: 820 };
    const win = new BrowserWindow({
      ...bounds,
      minWidth: 900,
      minHeight: 600,
      show: false,
      backgroundColor: BG,
      title: "DisFuse",
      icon: process.platform === "linux" ? path.join(__dirname, "..", "..", "build", "icon.png") : undefined,
      autoHideMenuBar: process.platform === "win32",
      webPreferences: this.webPreferences(),
    });

    if (remember && this.store.get("windowMaximized")) win.maximize();

    win.once("ready-to-show", () => win.show());
    this.guard(win);

    if (remember) {
      const save = () => {
        if (win.isDestroyed() || win.isMinimized()) return;
        this.store.set({ windowMaximized: win.isMaximized() });
        if (!win.isMaximized() && !win.isFullScreen()) this.store.set({ windowBounds: win.getBounds() });
      };
      win.on("resize", save);
      win.on("move", save);
      win.on("close", save);
    }

    win.on("closed", () => {
      setImmediate(() => {
        if (!this.all().length) this.onAllClosed?.();
      });
    });

    win.loadURL(APP_ORIGIN + route);
    return win;
  }

  guard(win) {
    const contents = win.webContents;

    win.on("close", (event) => {
      if (this.interceptClose?.(win)) {
        event.preventDefault();
        this.onLastClose?.();
      }
    });


    contents.on("will-navigate", (event, url) => {
      if (isAppUrl(url)) return;
      event.preventDefault();
      if (isDisfuseLogin(url)) this.login(url, win);
      else openExternal(url);
    });

    contents.on("will-redirect", (event, url) => {
      if (isAppUrl(url) || isDisfuseLogin(url)) return;
      event.preventDefault();
      openExternal(url);
    });

    contents.setWindowOpenHandler(({ url }) => {
      if (url === "about:blank" || isAppUrl(url)) {
        /* "Open in a new tab" becomes a new app window. */
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            width: 1280,
            height: 820,
            minWidth: 900,
            minHeight: 600,
            backgroundColor: BG,
            autoHideMenuBar: process.platform === "win32",
            webPreferences: this.webPreferences(),
          },
        };
      }
      if (isDisfuseLogin(url)) this.login(url, win);
      else openExternal(url);
      return { action: "deny" };
    });

    contents.on("did-create-window", (child) => this.guard(child));

    /* Mouse back/forward buttons (Windows), and the trackpad swipe (macOS). */
    win.on("app-command", (_event, command) => {
      if (command === "browser-backward" && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
      if (command === "browser-forward" && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
    });
    win.on("swipe", (_event, direction) => {
      if (direction === "right" && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
      if (direction === "left" && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
    });

    /* A crashed page offers a reload instead of a blank window. Hosted
       bots are separate processes and are not affected. */
    contents.on("render-process-gone", (_event, details) => {
      if (details.reason === "clean-exit") return;
      if (!win.isDestroyed()) contents.reload();
    });
  }

  /* ---- Signing in ------------------------------------------------------ */

  /**
   * Discord's sign-in, in a window of its own. Discord redirects to
   * https://disfuse.xyz/projects#access_token=…; that URL is caught here
   * and loaded into the window that asked, where the website's own <Auth>
   * picks the token up exactly as it does on the web.
   */
  login(authUrl, parent) {
    if (this.loginWindow && !this.loginWindow.isDestroyed()) {
      this.loginWindow.focus();
      return;
    }

    const loginWindow = new BrowserWindow({
      width: 520,
      height: 780,
      parent: parent && !parent.isDestroyed() ? parent : undefined,
      modal: false,
      show: false,
      title: "Sign in with Discord",
      backgroundColor: "#313338",
      autoHideMenuBar: true,
      minimizable: false,
      webPreferences: {
        /* Discord's own cookies, kept apart from the app, so "remember me"
           works next time and the app's storage is never shared with it. */
        session: session.fromPartition("persist:discord-login"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    this.loginWindow = loginWindow;
    let finished = false;

    const finish = (url) => {
      if (finished) return;
      finished = true;
      const target = parent && !parent.isDestroyed() ? parent : this.showMain();
      target.loadURL(url);
      target.show();
      target.focus();
      if (!loginWindow.isDestroyed()) loginWindow.close();
    };

    const intercept = (event, url) => {
      if (isAppUrl(url)) {
        event.preventDefault();
        /* Denied or cancelled on Discord's page: back to the sign-in screen. */
        if (!url.includes("access_token=")) return finish(`${APP_ORIGIN}/signin?error=cancelled`);
        finish(url);
      } else if (!new URL(url).hostname.endsWith("discord.com") && !new URL(url).hostname.endsWith("hcaptcha.com")) {
        event.preventDefault();
        openExternal(url);
      }
    };

    loginWindow.webContents.on("will-redirect", intercept);
    loginWindow.webContents.on("will-navigate", intercept);
    loginWindow.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: "deny" };
    });
    loginWindow.once("ready-to-show", () => loginWindow.show());
    loginWindow.on("closed", () => {
      this.loginWindow = null;
      if (!finished && parent && !parent.isDestroyed()) parent.webContents.send("disfuse:login-cancelled");
    });
    loginWindow.loadURL(authUrl);
  }

  async clearDiscordLogin() {
    await session.fromPartition("persist:discord-login").clearStorageData();
  }

  broadcast(channel, payload) {
    for (const win of BrowserWindow.getAllWindows())
      if (!win.isDestroyed() && win !== this.loginWindow) win.webContents.send(channel, payload);
  }
}

module.exports = { Windows, openExternal, isDisfuseLogin };
