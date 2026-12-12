const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { EventEmitter } = require("node:events");
const { app } = require("electron");

const { Store } = require("../store.cjs");

/* =====================================================================
   Hosting bots on this computer
   ---------------------------------------------------------------------
   Each bot is a folder in the app's data directory holding exactly what
   an export would contain (index.js, package.json, .env), installed with
   npm and run with `node index.js` on the managed runtime (runtime.cjs).
   Nothing here talks to the DisFuse API: the renderer generates the
   files, and everything after that is local.

   A bot runs in its own process, so it keeps running whatever the
   windows do — closing the project, opening another, closing every
   window. Only stopping it, quitting the app (unless the bot is set to
   keep running) or shutting the computer down ends it.

   Statuses:
     stopped    not running
     preparing  setting up Node.js or writing files
     installing npm install
     starting   process started, not logged in yet
     online     discord.js reported ready
     stopping   asked to stop, not exited yet
     crashed    exited on its own with an error
   ===================================================================== */

const MAX_LOG_LINES = 5000;
const LOG_FILE_LIMIT = 5 * 1024 * 1024;
const CRASH_WINDOW_MS = 60_000;
const MAX_CRASHES = 5;
const ACTIVE = new Set(["preparing", "installing", "starting", "running", "online", "stopping"]);

const DEFAULT_OPTIONS = { keepAlive: false, autoRestart: true };

const safeId = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);

class BotManager extends EventEmitter {
  constructor(runtime) {
    super();
    this.runtime = runtime;
    this.root = path.join(app.getPath("userData"), "bots");
    fs.mkdirSync(this.root, { recursive: true });
    this.store = new Store("bots", { bots: {} });
    /** In-memory state per bot: process, status, logs. */
    this.live = new Map();
    this.pendingLogs = new Map();
    this.flushTimer = null;
    this.monitorSource = fs.readFileSync(path.join(__dirname, "monitor.cjs"), "utf8");
  }

  /* ---- Records ------------------------------------------------------ */

  records() {
    return this.store.get("bots");
  }

  record(id) {
    return this.records()[id] ?? null;
  }

  saveRecord(id, patch) {
    const bots = { ...this.records() };
    bots[id] = { ...(bots[id] ?? { id, options: { ...DEFAULT_OPTIONS }, createdAt: Date.now() }), ...patch };
    this.store.set({ bots });
    return bots[id];
  }

  state(id) {
    if (!this.live.has(id))
      this.live.set(id, {
        status: "stopped",
        child: null,
        installer: null,
        logs: [],
        seq: 0,
        startedAt: null,
        stats: null,
        ready: null,
        exitCode: null,
        error: null,
        crashes: [],
        restartTimer: null,
        stopRequested: false,
        exitPromise: null,
      });
    return this.live.get(id);
  }

  dir(id) {
    return path.join(this.root, safeId(id));
  }

  summary(id) {
    const record = this.record(id);
    if (!record) return null;
    const s = this.state(id);
    return {
      id,
      name: record.name,
      kind: record.kind,
      avatar: s.ready?.avatar ?? record.avatar ?? null,
      route: record.route ?? null,
      options: { ...DEFAULT_OPTIONS, ...record.options },
      lastRunAt: record.lastRunAt ?? null,
      hasFiles: fs.existsSync(path.join(this.dir(id), "index.js")),
      status: s.status,
      active: ACTIVE.has(s.status),
      pid: s.child?.pid ?? null,
      startedAt: s.startedAt,
      stats: s.stats,
      ready: s.ready,
      exitCode: s.exitCode,
      error: s.error,
    };
  }

  list() {
    return Object.keys(this.records())
      .map((id) => this.summary(id))
      .filter(Boolean)
      .sort((a, b) => Number(b.active) - Number(a.active) || (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0));
  }

  running() {
    return this.list().filter((bot) => bot.active);
  }

  logs(id) {
    return this.state(id).logs;
  }

  #update(id, patch = {}) {
    Object.assign(this.state(id), patch);
    this.emit("update", this.summary(id));
  }

  /* ---- Console ------------------------------------------------------ */

  log(id, stream, text) {
    const s = this.state(id);
    const lines = String(text).replace(/\r\n/g, "\n").split("\n");
    const out = [];
    for (const raw of lines) {
      /* A carriage return redraws the line (progress bars): keep what was drawn last. */
      const line = raw.includes("\r") ? raw.slice(raw.lastIndexOf("\r") + 1) : raw;
      const entry = { n: ++s.seq, t: Date.now(), s: stream, text: line };
      s.logs.push(entry);
      out.push(entry);
    }
    if (s.logs.length > MAX_LOG_LINES) s.logs.splice(0, s.logs.length - MAX_LOG_LINES);

    this.#appendLogFile(id, out);

    if (!this.pendingLogs.has(id)) this.pendingLogs.set(id, []);
    this.pendingLogs.get(id).push(...out);
    if (!this.flushTimer)
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        for (const [botId, batch] of this.pendingLogs) this.emit("logs", { id: botId, lines: batch });
        this.pendingLogs.clear();
      }, 60);
  }

  #appendLogFile(id, entries) {
    try {
      const file = path.join(this.dir(id), "disfuse-console.log");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (fs.existsSync(file) && fs.statSync(file).size > LOG_FILE_LIMIT) fs.renameSync(file, `${file}.old`);
      const strip = (t) => t.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
      fs.appendFileSync(
        file,
        entries.map((e) => `[${new Date(e.t).toISOString()}] ${e.s === "err" ? "ERR " : e.s === "sys" ? "--- " : ""}${strip(e.text)}`).join("\n") + "\n",
      );
    } catch {
      /* Logging to disk is a convenience; the live console still works. */
    }
  }

  clearLogs(id) {
    this.state(id).logs = [];
    this.emit("logs", { id, cleared: true, lines: [] });
  }

  /* ---- Lifecycle ---------------------------------------------------- */

  /**
   * Starts a bot from freshly generated files, restarting it if it is
   * already running.
   * @param {{ id, name, kind, avatar, route, files: Array<{name, content}> }} bot
   */
  async start(bot) {
    const id = safeId(bot.id);
    if (!id) throw new Error("A bot needs an id.");
    if (!Array.isArray(bot.files) || !bot.files.some((f) => f.name === "index.js"))
      throw new Error("There's no code to run.");

    this.saveRecord(id, {
      name: bot.name || "Bot",
      kind: bot.kind,
      avatar: bot.avatar ?? this.record(id)?.avatar ?? null,
      route: bot.route ?? this.record(id)?.route ?? null,
      ...(bot.options ? { options: { ...DEFAULT_OPTIONS, ...this.record(id)?.options, ...pickOptions(bot.options) } } : {}),
    });

    if (this.state(id).status !== "stopped" && this.state(id).status !== "crashed") await this.stop(id, { quiet: true });

    this.#writeFiles(id, bot.files);
    return this.#launch(id);
  }

  /** Starts the bot again from the files it last ran with. */
  async startLast(id) {
    id = safeId(id);
    if (!this.record(id)) throw new Error("This bot hasn't been run on this computer yet.");
    if (!fs.existsSync(path.join(this.dir(id), "index.js")))
      throw new Error("This bot's files are missing. Start it from its project instead.");
    if (ACTIVE.has(this.state(id).status)) await this.stop(id, { quiet: true });
    return this.#launch(id);
  }

  async restart(id, files) {
    id = safeId(id);
    if (files) return this.start({ ...this.record(id), id, files });
    return this.startLast(id);
  }

  #writeFiles(id, files) {
    const dir = this.dir(id);
    fs.mkdirSync(dir, { recursive: true });
    for (const file of files) {
      /* Only flat file names: what an export contains. */
      const name = path.basename(String(file.name));
      if (!name || name.endsWith(".df") || name === "instructions.txt") continue;
      fs.writeFileSync(path.join(dir, name), String(file.content ?? ""), { mode: name === ".env" ? 0o600 : 0o644 });
    }
    fs.writeFileSync(path.join(dir, ".disfuse-monitor.cjs"), this.monitorSource);
  }

  depsHash(dir) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
      return crypto.createHash("sha256").update(JSON.stringify(pkg.dependencies ?? {})).digest("hex");
    } catch {
      return null;
    }
  }

  async #launch(id) {
    const s = this.state(id);
    clearTimeout(s.restartTimer);
    s.stopRequested = false;
    const dir = this.dir(id);
    this.saveRecord(id, { lastRunAt: Date.now() });
    this.#update(id, { status: "preparing", error: null, exitCode: null, ready: null, stats: null, startedAt: null });

    try {
      if (!fs.existsSync(path.join(dir, ".disfuse-monitor.cjs")))
        fs.writeFileSync(path.join(dir, ".disfuse-monitor.cjs"), this.monitorSource);

      if (!this.runtime.installed()) this.log(id, "sys", "Setting up Node.js for hosting bots. This only happens once…");
      const runtime = await this.runtime.ensure();
      if (s.stopRequested) return this.#stopped(id);

      const hash = this.depsHash(dir);
      const record = this.record(id);
      const haveModules = fs.existsSync(path.join(dir, "node_modules"));
      if (!haveModules || record.depsHash !== hash || record.runtimeVersion !== runtime.version) {
        this.#update(id, { status: "installing" });
        this.log(id, "sys", "Installing the bot's packages with npm…");
        await this.#npmInstall(id, runtime, dir);
        if (s.stopRequested) return this.#stopped(id);
        this.saveRecord(id, { depsHash: hash, runtimeVersion: runtime.version });
      }

      this.#spawnBot(id, runtime, dir);
    } catch (error) {
      if (s.stopRequested) return this.#stopped(id);
      this.log(id, "sys", `Couldn't start: ${error.message}`);
      this.#update(id, { status: "crashed", error: error.message, child: null, installer: null });
      this.emit("crashed", this.summary(id));
    }
    return this.summary(id);
  }

  #env(runtime) {
    const env = {};
    for (const [key, value] of Object.entries(process.env))
      if (!key.startsWith("ELECTRON_") && key !== "NODE_OPTIONS") env[key] = value;
    const bin = path.dirname(runtime.node);
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
    env[pathKey] = [bin, env[pathKey]].filter(Boolean).join(path.delimiter);
    env.FORCE_COLOR = "1";
    env.DISFUSE_HOSTED = "desktop";
    env.npm_config_update_notifier = "false";
    env.npm_config_fund = "false";
    env.npm_config_audit = "false";
    return env;
  }

  #npmInstall(id, runtime, dir) {
    const s = this.state(id);
    return new Promise((resolve, reject) => {
      const child = spawn(
        runtime.node,
        [runtime.npmCli, "install", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=warn", "--no-progress"],
        { cwd: dir, env: this.#env(runtime), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
      );
      s.installer = child;
      this.#pipe(id, child, { skipBlank: true });
      child.on("error", reject);
      child.on("exit", (code) => {
        s.installer = null;
        if (s.stopRequested) return resolve();
        if (code === 0) resolve();
        else reject(new Error(`npm install failed (exit code ${code}). Check the console above for what went wrong.`));
      });
    });
  }

  #pipe(id, child, { skipBlank = false } = {}) {
    const log = (stream, text) => {
      if (skipBlank) text = text.split("\n").filter((l) => l.trim()).join("\n");
      if (!skipBlank || text) this.log(id, stream, text);
    };
    for (const [stream, key] of [
      [child.stdout, "out"],
      [child.stderr, "err"],
    ]) {
      if (!stream) continue;
      let buffer = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        buffer += chunk;
        const end = buffer.lastIndexOf("\n");
        if (end === -1) {
          if (buffer.length > 16_384) {
            log(key, buffer);
            buffer = "";
          }
          return;
        }
        log(key, buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
      });
      stream.on("end", () => {
        if (buffer) log(key, buffer);
        buffer = "";
      });
    }
  }

  #spawnBot(id, runtime, dir) {
    const s = this.state(id);
    this.log(id, "sys", `Starting ${this.record(id)?.name ?? "the bot"} with Node.js ${runtime.version}…`);
    const child = spawn(runtime.node, ["--require", "./.disfuse-monitor.cjs", "index.js"], {
      cwd: dir,
      env: this.#env(runtime),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });

    let resolveExit;
    s.exitPromise = new Promise((resolve) => (resolveExit = resolve));
    this.#update(id, { status: "starting", child, startedAt: Date.now() });
    this.#pipe(id, child);
    /* A bot that doesn't use discord.js never reports "ready"; after a
       while it's simply running. */
    const settle = setTimeout(() => {
      if (s.child === child && s.status === "starting") this.#update(id, { status: "running" });
    }, 20_000);
    child.once("exit", () => clearTimeout(settle));

    child.on("message", (message) => {
      if (message?.type === "stats") this.#update(id, { stats: { rss: message.rss, cpu: message.cpu, at: Date.now() } });
      else if (message?.type === "ready") {
        this.log(id, "sys", `Online as ${message.tag} in ${message.guilds} server${message.guilds === 1 ? "" : "s"}.`);
        if (message.avatar) this.saveRecord(id, { avatar: message.avatar });
        this.#update(id, { status: "online", ready: message });
        this.emit("online", this.summary(id));
      }
    });

    child.on("error", (error) => {
      this.log(id, "sys", `Couldn't run the bot: ${error.message}`);
    });

    child.on("exit", (code, signal) => {
      resolveExit();
      const wanted = s.stopRequested;
      s.child = null;
      if (wanted) {
        this.log(id, "sys", "Stopped.");
        return this.#stopped(id);
      }
      this.log(id, "sys", `The bot exited${code !== null ? ` with code ${code}` : ""}${signal ? ` (${signal})` : ""}.`);
      if (code === 0) {
        this.#update(id, { status: "stopped", exitCode: 0, startedAt: null, stats: null, ready: null });
        return;
      }
      this.#update(id, { status: "crashed", exitCode: code, error: `Exited with code ${code ?? signal}`, stats: null });
      this.emit("crashed", this.summary(id));
      this.#maybeRestart(id);
    });
  }

  #maybeRestart(id) {
    const s = this.state(id);
    const options = { ...DEFAULT_OPTIONS, ...this.record(id)?.options };
    if (!options.autoRestart) return;
    const now = Date.now();
    s.crashes = s.crashes.filter((t) => now - t < CRASH_WINDOW_MS);
    s.crashes.push(now);
    if (s.crashes.length > MAX_CRASHES) {
      this.log(id, "sys", `It crashed ${MAX_CRASHES} times in a minute, so it won't be restarted automatically. Fix the error above and start it again.`);
      s.crashes = [];
      return;
    }
    const delay = 1500 * s.crashes.length;
    this.log(id, "sys", `Restarting in ${Math.round(delay / 1000)}s…`);
    s.restartTimer = setTimeout(() => {
      if (this.state(id).status === "crashed") this.startLast(id).catch(() => {});
    }, delay);
  }

  #stopped(id) {
    this.#update(id, { status: "stopped", child: null, installer: null, startedAt: null, stats: null, ready: null });
    return this.summary(id);
  }

  /** Stops a bot. Resolves once its process has exited. */
  async stop(id, { quiet = false } = {}) {
    id = safeId(id);
    const s = this.state(id);
    clearTimeout(s.restartTimer);
    s.crashes = [];
    if (s.status === "stopped") return this.summary(id);
    if (s.status === "crashed") return this.#stopped(id);

    s.stopRequested = true;
    if (!quiet) this.log(id, "sys", "Stopping…");

    if (s.installer) kill(s.installer);

    if (s.child) {
      this.#update(id, { status: "stopping" });
      const exited = s.exitPromise;
      kill(s.child);
      const force = setTimeout(() => s.child && kill(s.child, true), 5000);
      await exited;
      clearTimeout(force);
      return this.summary(id);
    }

    /* Still preparing: #launch sees stopRequested and finishes as stopped. */
    return this.#stopped(id);
  }

  async stopAll({ exceptKeepAlive = false } = {}) {
    const targets = this.running().filter((bot) => !(exceptKeepAlive && bot.options.keepAlive));
    await Promise.all(targets.map((bot) => this.stop(bot.id)));
    return targets.length;
  }

  /** Stops everything immediately, for when the app is quitting. */
  killAll() {
    for (const [, s] of this.live) {
      s.stopRequested = true;
      if (s.installer) kill(s.installer, true);
      if (s.child) kill(s.child, true);
    }
  }

  setOptions(id, options) {
    id = safeId(id);
    const record = this.record(id);
    if (!record) throw new Error("Unknown bot.");
    this.saveRecord(id, { options: { ...DEFAULT_OPTIONS, ...record.options, ...pickOptions(options) } });
    this.emit("update", this.summary(id));
    return this.summary(id);
  }

  /** Forgets a bot: stops it and deletes its folder. */
  async remove(id) {
    id = safeId(id);
    await this.stop(id, { quiet: true });
    fs.rmSync(this.dir(id), { recursive: true, force: true });
    const bots = { ...this.records() };
    delete bots[id];
    this.store.set({ bots });
    this.live.delete(id);
    this.emit("removed", { id });
  }

  flush() {
    this.store.flush();
  }
}

function pickOptions(options = {}) {
  const out = {};
  for (const key of Object.keys(DEFAULT_OPTIONS)) if (key in options) out[key] = Boolean(options[key]);
  return out;
}

function kill(child, force = false) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === "win32") {
      /* /T takes the whole tree: anything the bot itself started. */
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    } else {
      child.kill(force ? "SIGKILL" : "SIGTERM");
    }
  } catch {
    /* Already gone. */
  }
}

module.exports = { BotManager, DEFAULT_OPTIONS };
