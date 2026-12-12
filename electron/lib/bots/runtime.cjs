const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const { app, net } = require("electron");

/* =====================================================================
   The Node.js runtime bots run on
   ---------------------------------------------------------------------
   Bots run on a real, official Node.js — the same thing someone running
   an exported bot by hand would install — rather than on the copy of
   Node inside Electron. Electron's Node has a different native-module
   ABI, so any package with a native part (and Workshop packs can add
   any package) would fail to install or load there, and it has no npm.

   The runtime is downloaded once, the first time a bot is started, from
   nodejs.org: the newest LTS release for this OS and CPU, checked
   against the SHA-256 sum nodejs.org publishes for it. It lives in the
   app's data folder, shared by every bot, and is never put on PATH or
   touched outside the app.
   ===================================================================== */

const DIST = "https://nodejs.org/dist";

class Runtime extends EventEmitter {
  constructor() {
    super();
    this.root = path.join(app.getPath("userData"), "runtime");
    this.stateFile = path.join(this.root, "current.json");
    this.installing = null;
    this.progress = null;
  }

  platformTarget() {
    const arch = process.arch === "arm64" ? "arm64" : "x64";
    if (process.platform === "win32") return { os: "win", arch, ext: "zip" };
    if (process.platform === "darwin") return { os: "darwin", arch, ext: "tar.gz" };
    return { os: "linux", arch, ext: "tar.gz" };
  }

  paths(dir) {
    return process.platform === "win32"
      ? { node: path.join(dir, "node.exe"), npmCli: path.join(dir, "node_modules", "npm", "bin", "npm-cli.js") }
      : { node: path.join(dir, "bin", "node"), npmCli: path.join(dir, "lib", "node_modules", "npm", "bin", "npm-cli.js") };
  }

  /** The installed runtime, or null. */
  installed() {
    try {
      const state = JSON.parse(fs.readFileSync(this.stateFile, "utf8"));
      const dir = path.join(this.root, state.dir);
      const p = this.paths(dir);
      if (fs.existsSync(p.node) && fs.existsSync(p.npmCli)) return { version: state.version, dir, ...p };
    } catch {
      /* Not installed yet. */
    }
    return null;
  }

  status() {
    const current = this.installed();
    return {
      installed: Boolean(current),
      version: current?.version ?? null,
      installing: Boolean(this.installing),
      progress: this.progress,
    };
  }

  /** The runtime, installing it first if needed. */
  async ensure() {
    return this.installed() ?? this.install();
  }

  install({ force = false } = {}) {
    if (this.installing) return this.installing;
    if (!force) {
      const current = this.installed();
      if (current) return Promise.resolve(current);
    }
    this.installing = this.#install().finally(() => {
      this.installing = null;
      this.progress = null;
      this.emit("status", this.status());
    });
    return this.installing;
  }

  #report(stage, fraction = null) {
    this.progress = { stage, fraction };
    this.emit("status", this.status());
  }

  async #install() {
    const target = this.platformTarget();
    this.#report("Finding the latest Node.js LTS");

    const index = await fetchJson(`${DIST}/index.json`);
    const release = index.find((r) => r.lts && hasBuild(r, target));
    if (!release) throw new Error("Couldn't find a Node.js release for this computer.");

    const version = release.version;
    const base = `node-${version}-${target.os}-${target.arch}`;
    const fileName = `${base}.${target.ext}`;

    const sums = await fetchText(`${DIST}/${version}/SHASUMS256.txt`);
    const expected = sums
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .find(([, name]) => name === fileName)?.[0];
    if (!expected) throw new Error(`nodejs.org has no checksum for ${fileName}.`);

    fs.mkdirSync(this.root, { recursive: true });
    const archive = path.join(this.root, `${fileName}.download`);
    const actual = await download(`${DIST}/${version}/${fileName}`, archive, (fraction) =>
      this.#report(`Downloading Node.js ${version}`, fraction),
    );
    if (actual !== expected) {
      fs.rmSync(archive, { force: true });
      throw new Error("The Node.js download didn't match its published checksum, so it wasn't used.");
    }

    this.#report(`Installing Node.js ${version}`);
    const staging = path.join(this.root, `.staging-${Date.now()}`);
    fs.mkdirSync(staging, { recursive: true });
    try {
      if (target.ext === "zip") {
        const extract = require("extract-zip");
        await extract(archive, { dir: staging });
      } else {
        const tar = require("tar");
        await tar.x({ file: archive, cwd: staging });
      }
      const finalDir = path.join(this.root, base);
      fs.rmSync(finalDir, { recursive: true, force: true });
      fs.renameSync(path.join(staging, base), finalDir);
      fs.writeFileSync(this.stateFile, JSON.stringify({ version, dir: base, installedAt: new Date().toISOString() }));
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
      fs.rmSync(archive, { force: true });
    }

    /* Older runtimes are only removed once nothing could be using them:
       a running bot keeps its node binary open on Windows. */
    this.cleanup(base);

    return this.installed();
  }

  cleanup(keep) {
    try {
      for (const entry of fs.readdirSync(this.root))
        if (entry.startsWith("node-v") && entry !== keep && !entry.endsWith(".download"))
          fs.rmSync(path.join(this.root, entry), { recursive: true, force: true });
    } catch {
      /* In use or already gone; tried again next update. */
    }
  }
}

function hasBuild(release, { os, arch, ext }) {
  const files = release.files ?? [];
  if (os === "win") return files.includes(`win-${arch}-zip`);
  if (os === "darwin") return files.includes(`osx-${arch}-tar`);
  return files.includes(`linux-${arch}`);
}

async function fetchText(url) {
  const response = await net.fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}

async function fetchJson(url) {
  return JSON.parse(await fetchText(url));
}

async function download(url, file, onProgress) {
  const response = await net.fetch(url);
  if (!response.ok || !response.body) throw new Error(`Couldn't download Node.js (${response.status}).`);
  const total = Number(response.headers.get("content-length")) || 0;
  const hash = crypto.createHash("sha256");
  const out = fs.createWriteStream(file);
  let received = 0;
  let lastReport = 0;

  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      received += value.length;
      if (!out.write(value)) await new Promise((resolve) => out.once("drain", resolve));
      if (total && Date.now() - lastReport > 120) {
        lastReport = Date.now();
        onProgress(received / total);
      }
    }
  } finally {
    await new Promise((resolve) => out.end(resolve));
  }
  onProgress(1);
  return hash.digest("hex");
}

module.exports = { Runtime };
