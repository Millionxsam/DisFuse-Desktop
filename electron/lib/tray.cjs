const path = require("node:path");
const { Tray, Menu, nativeImage } = require("electron");

/* =====================================================================
   The menu bar (macOS) / taskbar tray (Windows) icon
   ---------------------------------------------------------------------
   Shown while any bot is running, and while the app runs in the
   background, like the icon a call app shows while you're in a call.
   Clicking it lists the running bots with what you can do to each.
   ===================================================================== */

const STATUS_LABEL = {
  preparing: "Preparing",
  installing: "Installing packages",
  starting: "Starting",
  running: "Running",
  online: "Online",
  stopping: "Stopping",
  crashed: "Crashed",
  stopped: "Stopped",
};

function formatUptime(startedAt) {
  if (!startedAt) return "";
  const s = Math.floor((Date.now() - startedAt) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : m ? `${m}m` : `${s}s`;
}

/** The app icon, made into a tray icon at `size` points, with an optional status dot. */
function makeIcon(source, size, { template, dot }) {
  const image = nativeImage.createEmpty();
  for (const scale of [1, 2]) {
    const px = size * scale;
    const resized = source.resize({ width: px, height: px, quality: "best" });
    const bitmap = Buffer.from(resized.toBitmap());
    const r = px * 0.22;
    const cx = px - r - scale * 0.5;
    const cy = px - r - scale * 0.5;
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++) {
        const i = (y * px + x) * 4;
        if (template) {
          /* Template images are drawn by macOS from their alpha alone. */
          bitmap[i] = bitmap[i + 1] = bitmap[i + 2] = 0;
        }
        if (dot) {
          const d = Math.hypot(x - cx, y - cy);
          if (d <= r) {
            /* BGRA: a green dot (or solid, for a template). */
            if (template) bitmap[i + 3] = 255;
            else {
              bitmap[i] = 0x6a;
              bitmap[i + 1] = 0xd0;
              bitmap[i + 2] = 0x35;
              bitmap[i + 3] = 255;
            }
          } else if (d <= r + 1.6 * scale) bitmap[i + 3] = 0;
        }
      }
    const frame = nativeImage.createFromBitmap(bitmap, { width: px, height: px, scaleFactor: scale });
    image.addRepresentation({ scaleFactor: scale, buffer: frame.toPNG() });
  }
  if (template) image.setTemplateImage(true);
  return image;
}

class AppTray {
  constructor({ bots, windows, store, onQuit, updater }) {
    this.bots = bots;
    this.updater = updater;
    this.windows = windows;
    this.store = store;
    this.onQuit = onQuit;
    this.tray = null;
    this.backgroundMode = false;
    const source = nativeImage.createFromPath(path.join(__dirname, "..", "..", "assets", "icon.png"));
    const mac = process.platform === "darwin";
    this.icons = {
      idle: makeIcon(source, mac ? 18 : 16, { template: mac, dot: false }),
      running: makeIcon(source, mac ? 18 : 16, { template: mac, dot: true }),
    };
    this.refreshTimer = null;
  }

  setBackgroundMode(on) {
    this.backgroundMode = on;
    this.update();
  }

  shouldShow() {
    return this.backgroundMode || this.bots.running().length > 0 || this.store.get("alwaysShowTray");
  }

  update() {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.#render(), 50);
  }

  #render() {
    if (!this.shouldShow()) {
      this.tray?.destroy();
      this.tray = null;
      return;
    }

    const running = this.bots.running();
    if (!this.tray) {
      this.tray = new Tray(running.length ? this.icons.running : this.icons.idle);
      this.tray.on("click", () => this.tray?.popUpContextMenu());
      /* macOS shows the menu itself on click; Windows only on right-click. */
      if (process.platform === "win32") this.tray.on("double-click", () => this.windows.showMain());
    }

    this.tray.setImage(running.length ? this.icons.running : this.icons.idle);
    const title = running.length ? `DisFuse: ${running.length} bot${running.length === 1 ? "" : "s"} running` : "DisFuse: no bots running";
    this.tray.setToolTip(title);

    const botItems = running.map((bot) => ({
      label: `${bot.name}  ·  ${STATUS_LABEL[bot.status] ?? bot.status}${bot.status === "online" || bot.status === "running" ? `  ·  ${formatUptime(bot.startedAt)}` : ""}`,
      submenu: [
        { label: "Open console", click: () => this.windows.showMain(`/hosting?bot=${encodeURIComponent(bot.id)}`) },
        ...(bot.route ? [{ label: "Open project", click: () => this.windows.showMain(bot.route) }] : []),
        { type: "separator" },
        { label: "Restart", click: () => this.bots.startLast(bot.id).catch(() => {}) },
        { label: "Stop", click: () => this.bots.stop(bot.id) },
        { type: "separator" },
        {
          label: "Keep running after DisFuse closes",
          type: "checkbox",
          checked: bot.options.keepAlive,
          click: (item) => this.bots.setOptions(bot.id, { keepAlive: item.checked }),
        },
      ],
    }));

    const update = this.updater?.state;
    const updateItems =
      update?.status === "ready"
        ? [{ type: "separator" }, { label: `Restart to update to DisFuse ${update.version}`, click: () => this.updater.installNow() }]
        : update?.status === "downloading"
          ? [{ type: "separator" }, { label: `Downloading DisFuse ${update.version}…`, click: () => this.windows.showMain("/settings/desktop") }]
          : [];

    const menu = Menu.buildFromTemplate([
      { label: title, enabled: false },
      ...updateItems,
      ...(botItems.length ? [{ type: "separator" }, ...botItems] : []),
      { type: "separator" },
      { label: "Open DisFuse", click: () => this.windows.showMain() },
      { label: "Hosting", click: () => this.windows.showMain("/hosting") },
      ...(running.length ? [{ label: "Stop all bots", click: () => this.bots.stopAll() }] : []),
      { type: "separator" },
      { label: running.length ? "Quit DisFuse and stop all bots" : "Quit DisFuse", click: () => this.onQuit() },
    ]);
    this.tray.setContextMenu(menu);
  }
}

module.exports = { AppTray, formatUptime };
