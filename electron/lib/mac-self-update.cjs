const { net } = require("electron");
const { execFile, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

/* =====================================================================
   macOS updates without a Developer ID
   ---------------------------------------------------------------------
   electron-updater hands a Mac update to Squirrel.Mac, which only
   installs it if it's signed by the same Developer ID as the running
   app. An ad hoc signed build (electron-builder.yml → mac.identity "-")
   has none, so Squirrel rejects every update. For those builds DisFuse
   does it itself: download the release's zip, check its SHA-512 against
   latest-mac.yml, unpack it next to the cache, and once DisFuse has
   exited swap the new DisFuse.app in place of the old one.

   Once the app is signed with a Developer ID, isAdHocSigned() turns
   false and the normal electron-updater path takes over.
   ===================================================================== */

const CACHE = path.join(os.homedir(), "Library", "Caches", "disfuse-desktop-updater", "self-update");

/** The running DisFuse.app. */
function bundlePath() {
  return path.resolve(process.execPath, "..", "..", "..");
}

let adHoc = null;
/** True when the running app has no Developer ID (Squirrel can't update it). */
function isAdHocSigned() {
  if (adHoc !== null) return Promise.resolve(adHoc);
  return new Promise((resolve) => {
    execFile("/usr/bin/codesign", ["-dv", "--verbose=2", bundlePath()], (_error, stdout, stderr) => {
      const out = `${stdout}\n${stderr}`;
      adHoc = /Signature=adhoc/.test(out) || /TeamIdentifier=not set/.test(out) || !/Authority=Developer ID/.test(out);
      resolve(adHoc);
    });
  });
}

/** Why the app can't replace itself where it is, or null if it can. */
function installBlocker() {
  const target = bundlePath();
  if (target.includes("/AppTranslocation/") || target.startsWith("/Volumes/"))
    return "DisFuse is running from the disk image or Downloads. Move it to your Applications folder, open it from there, and update again.";
  try {
    fs.accessSync(path.dirname(target), fs.constants.W_OK);
    fs.accessSync(target, fs.constants.W_OK);
  } catch {
    return `DisFuse can't write to ${path.dirname(target)}. Download the new version from disfuse.xyz instead.`;
  }
  return null;
}

/** The zip in latest-mac.yml for this Mac's architecture. */
function pickFile(info) {
  const files = info.files ?? [];
  return (
    files.find((f) => f.url.endsWith(`-mac-${process.arch}.zip`)) ??
    files.find((f) => f.url.endsWith(".zip") && !/-(x64|arm64)\.zip$/.test(f.url)) ??
    null
  );
}

/** GitHub release download URL, from the feed electron-builder baked into the app. */
function releaseUrl(version, fileName) {
  const yml = fs.readFileSync(path.join(process.resourcesPath, "app-update.yml"), "utf8");
  const owner = /^owner:\s*(.+)$/m.exec(yml)?.[1].trim();
  const repo = /^repo:\s*(.+)$/m.exec(yml)?.[1].trim();
  if (!owner || !repo) throw new Error("This build has no update feed.");
  return `https://github.com/${owner}/${repo}/releases/download/v${version}/${encodeURIComponent(fileName)}`;
}

function sha512(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha512");
    fs.createReadStream(file)
      .on("data", (d) => hash.update(d))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("base64")));
  });
}

/**
 * Downloads the update zip (or reuses an earlier complete one), checks
 * it, and unpacks it. Resolves to the unpacked DisFuse.app.
 * onProgress({ percent, transferred, total, bytesPerSecond }).
 */
async function download(info, { onProgress, signal } = {}) {
  const file = pickFile(info);
  if (!file) throw new Error(`The ${info.version} release has no download for this Mac.`);
  fs.mkdirSync(CACHE, { recursive: true });

  /* Drop leftovers from other versions. */
  for (const name of fs.readdirSync(CACHE))
    if (!name.includes(info.version)) fs.rmSync(path.join(CACHE, name), { recursive: true, force: true });

  const zip = path.join(CACHE, file.url);
  const total = file.size ?? 0;
  const reused = fs.existsSync(zip) && (await sha512(zip)) === file.sha512;

  if (!reused) {
    const partial = `${zip}.part`;
    const response = await net.fetch(releaseUrl(info.version, file.url), { signal, cache: "no-store" });
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
    const size = Number(response.headers.get("content-length")) || total;
    const out = fs.createWriteStream(partial);
    const hash = crypto.createHash("sha512");
    const started = Date.now();
    let transferred = 0;
    let lastReport = 0;
    try {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        hash.update(value);
        transferred += value.length;
        if (!out.write(value)) await new Promise((r) => out.once("drain", r));
        const now = Date.now();
        if (now - lastReport > 200) {
          lastReport = now;
          const seconds = Math.max((now - started) / 1000, 0.001);
          onProgress?.({ percent: size ? (transferred / size) * 100 : 0, transferred, total: size, bytesPerSecond: transferred / seconds });
        }
      }
    } finally {
      await new Promise((r) => out.end(r));
    }
    if (hash.digest("base64") !== file.sha512) {
      fs.rmSync(partial, { force: true });
      throw new Error("The download was damaged (checksum mismatch). Try again.");
    }
    fs.renameSync(partial, zip);
  }
  onProgress?.({ percent: 100, transferred: total, total, bytesPerSecond: 0 });

  /* Unpack with ditto, which keeps the bundle's symlinks and signature intact. */
  const staged = path.join(CACHE, `staged-${info.version}`);
  fs.rmSync(staged, { recursive: true, force: true });
  fs.mkdirSync(staged, { recursive: true });
  await new Promise((resolve, reject) =>
    execFile("/usr/bin/ditto", ["-x", "-k", zip, staged], (error) => (error ? reject(new Error(`Couldn't unpack the update: ${error.message}`)) : resolve())),
  );
  const appName = fs.readdirSync(staged).find((n) => n.endsWith(".app"));
  if (!appName) throw new Error("The update doesn't contain DisFuse.app.");
  return path.join(staged, appName);
}

/* Waits for DisFuse to exit, swaps the bundle (restoring the old one if
   anything fails), clears quarantine and optionally reopens it. */
const SWAP_SCRIPT = `#!/bin/bash
PID="$1"; NEW="$2"; TARGET="$3"; RELAUNCH="$4"
for i in $(seq 1 600); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done
BACKUP="$TARGET.updating-$$"
mv "$TARGET" "$BACKUP" || exit 1
if mv "$NEW" "$TARGET" 2>/dev/null || ditto "$NEW" "$TARGET"; then
  rm -rf "$BACKUP"
else
  rm -rf "$TARGET"; mv "$BACKUP" "$TARGET"
fi
xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null
touch "$TARGET"
rm -rf "$(dirname "$NEW")"
if [ "$RELAUNCH" = "1" ]; then open "$TARGET"; fi
`;

/** Starts the swap; it runs once this process has exited. Call right before quitting. */
function scheduleSwap(stagedApp, { relaunch }) {
  const script = path.join(CACHE, "swap.sh");
  fs.writeFileSync(script, SWAP_SCRIPT, { mode: 0o755 });
  const child = spawn("/bin/bash", [script, String(process.pid), stagedApp, bundlePath(), relaunch ? "1" : "0"], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

module.exports = { isAdHocSigned, installBlocker, download, scheduleSwap, bundlePath, pickFile };
