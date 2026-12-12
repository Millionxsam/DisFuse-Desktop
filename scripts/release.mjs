#!/usr/bin/env node
/* =====================================================================
   npm run release: build DisFuse for macOS and Windows and publish it
   as a GitHub release the installed apps update from.

   Why not `electron-builder --publish always`: with --mac --win it runs
   one publisher per platform, and both race to create the release. That
   gave "Unprocessable Entity" (422) failures and duplicate releases for
   the same tag, and since the release was public from the start, a run
   that stopped halfway left a live release without latest.yml /
   latest-mac.yml, which every installed app then failed to update from.

   This script instead:
     1. checks the token, the version and the release notes up front
     2. builds everything locally (--publish never)
     3. checks the update feeds against the files they describe
     4. uploads into a *draft* release (invisible to the apps), with
        retries, skipping files that are already there
     5. uploads latest.yml / latest-mac.yml last
     6. checks every file arrived whole, then publishes the release.
   If anything fails, the release stays a draft: fix it and run the
   same command again; it picks up where it stopped.

   Options:
     --dry-run     build and check, but don't touch GitHub releases
     --skip-build  use what's already in release/ (e.g. after an upload failure)
     --draft       leave the release as a draft at the end
     --repair      upload missing files to an already-published release
   ===================================================================== */

import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "release");
const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");
const SKIP_BUILD = args.has("--skip-build");
const KEEP_DRAFT = args.has("--draft");
const REPAIR = args.has("--repair");

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const VERSION = pkg.version;
const TAG = `v${VERSION}`;
const PRODUCT = pkg.productName;

const say = (msg) => console.log(`\x1b[36m▸\x1b[0m ${msg}`);
const ok = (msg) => console.log(`\x1b[32m✓\x1b[0m ${msg}`);
function fail(msg) {
  console.error(`\n\x1b[31m✗ ${msg}\x1b[0m\n`);
  process.exit(1);
}

/* ---- Config ------------------------------------------------------------ */

function loadToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  const envFile = path.join(ROOT, "electron-builder.env");
  if (fs.existsSync(envFile)) {
    const m = /^GH_TOKEN=(.+)$/m.exec(fs.readFileSync(envFile, "utf8"));
    if (m) return m[1].trim();
  }
  return null;
}

function publishTarget() {
  const yml = fs.readFileSync(path.join(ROOT, "electron-builder.yml"), "utf8");
  const section = yml.split(/^publish:\s*$/m)[1] ?? "";
  const owner = /^\s+owner:\s*(\S+)/m.exec(section)?.[1];
  const repo = /^\s+repo:\s*(\S+)/m.exec(section)?.[1];
  if (!owner || !repo) fail("electron-builder.yml has no publish.owner / publish.repo.");
  return { owner, repo };
}

const TOKEN = loadToken();
const { owner: OWNER, repo: REPO } = publishTarget();

/* ---- GitHub ------------------------------------------------------------ */

async function gh(method, url, body, { allow = [] } = {}) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url.startsWith("http") ? url : `https://api.github.com${url}`, {
        method,
        headers: {
          authorization: `Bearer ${TOKEN}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          ...(body ? { "content-type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      if (attempt >= 4) throw error;
      await sleep(attempt * 2000);
      continue;
    }
    if (res.ok || allow.includes(res.status)) return res.status === 204 ? null : { status: res.status, data: await res.json().catch(() => null) };
    if (res.status >= 500 && attempt < 4) {
      await sleep(attempt * 2000);
      continue;
    }
    const text = await res.text();
    throw new Error(`GitHub ${method} ${url} → ${res.status}: ${text.slice(0, 400)}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Every release for this tag (there should be at most one). */
async function releasesForTag() {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const { data } = await gh("GET", `/repos/${OWNER}/${REPO}/releases?per_page=100&page=${page}`);
    all.push(...data);
    if (data.length < 100) break;
  }
  return all.filter((r) => r.tag_name === TAG);
}

async function listAssets(id) {
  const { data } = await gh("GET", `/repos/${OWNER}/${REPO}/releases/${id}/assets?per_page=100`);
  return data;
}

/* Streams the file with progress; plain https so a slow 250 MB upload
   can't hit fetch's response timeouts. */
function uploadOnce(release, file) {
  const name = path.basename(file);
  const size = fs.statSync(file).size;
  const base = release.upload_url.replace(/\{.*$/, "");
  const url = new URL(`${base}?name=${encodeURIComponent(name)}`);
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN}`,
          accept: "application/vnd.github+json",
          "content-type": name.endsWith(".yml") ? "text/yaml" : "application/octet-stream",
          "content-length": size,
        },
      },
      (res) => {
        let text = "";
        res.on("data", (d) => (text += d));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(JSON.parse(text));
          else reject(Object.assign(new Error(`upload ${name} → ${res.statusCode}: ${text.slice(0, 300)}`), { status: res.statusCode }));
        });
      },
    );
    req.on("error", reject);
    req.setTimeout(10 * 60 * 1000, () => req.destroy(new Error(`upload ${name} timed out`)));
    let sent = 0;
    let shown = -1;
    const stream = fs.createReadStream(file);
    stream.on("data", (chunk) => {
      sent += chunk.length;
      const pct = Math.floor((sent / size) * 100);
      if (process.stdout.isTTY && pct !== shown) {
        shown = pct;
        process.stdout.write(`\r    ${name}  ${pct}%   `);
      }
    });
    stream.on("error", reject);
    stream.pipe(req);
  }).finally(() => process.stdout.isTTY && process.stdout.write("\r\x1b[K"));
}

async function upload(release, file) {
  const name = path.basename(file);
  const size = fs.statSync(file).size;
  for (let attempt = 1; ; attempt++) {
    /* A half-finished or different copy from an earlier attempt: replace it. */
    const existing = (await listAssets(release.id)).find((a) => a.name === name);
    if (existing) {
      if (existing.state === "uploaded" && existing.size === size) return existing;
      await gh("DELETE", `/repos/${OWNER}/${REPO}/releases/assets/${existing.id}`, null, { allow: [404] });
    }
    try {
      return await uploadOnce(release, file);
    } catch (error) {
      if (attempt >= 5) throw error;
      console.log(`    retrying ${name} (${error.message.split("\n")[0]})`);
      await sleep(attempt * 3000);
    }
  }
}

/* ---- Local files ------------------------------------------------------- */

const sha512 = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash("sha512");
    fs.createReadStream(file)
      .on("data", (d) => hash.update(d))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("base64")));
  });

/** The fields of an electron-builder update feed we need. */
function parseFeed(file) {
  const text = fs.readFileSync(file, "utf8");
  const version = /^version:\s*(.+)$/m.exec(text)?.[1].trim();
  const files = [...text.matchAll(/- url:\s*(.+)\n\s+sha512:\s*(.+)\n\s+size:\s*(\d+)/g)].map((m) => ({
    url: m[1].trim(),
    sha512: m[2].trim(),
    size: Number(m[3]),
  }));
  return { version, files };
}

async function checkFeed(name) {
  const file = path.join(OUT, name);
  if (!fs.existsSync(file)) fail(`${name} wasn't built. The installed apps can't find an update without it.`);
  const feed = parseFeed(file);
  if (feed.version !== VERSION) fail(`${name} is for ${feed.version}, not ${VERSION}: the build didn't finish. Run without --skip-build.`);
  if (!feed.files.length) fail(`${name} lists no files.`);
  for (const f of feed.files) {
    const local = path.join(OUT, f.url);
    if (!fs.existsSync(local)) fail(`${name} lists ${f.url}, which isn't in release/.`);
    if (fs.statSync(local).size !== f.size || (await sha512(local)) !== f.sha512) fail(`${f.url} doesn't match ${name} (changed after the build?). Rebuild.`);
  }
  ok(`${name}: ${VERSION}, ${feed.files.length} files verified`);
}

/** The installed app finds updates through app-update.yml; make sure the builds carry it. */
function checkAppUpdateYml() {
  const candidates = [
    ...fs.readdirSync(OUT).filter((d) => d.startsWith("mac")).map((d) => path.join(OUT, d, `${PRODUCT}.app`, "Contents", "Resources", "app-update.yml")),
    ...fs.readdirSync(OUT).filter((d) => /^win.*-unpacked$/.test(d)).map((d) => path.join(OUT, d, "resources", "app-update.yml")),
  ];
  if (!candidates.length) fail("No unpacked builds in release/ to check.");
  for (const file of candidates) {
    if (!fs.existsSync(file)) fail(`${path.relative(ROOT, file)} is missing: that build couldn't update itself.`);
    const text = fs.readFileSync(file, "utf8");
    if (!text.includes(`owner: ${OWNER}`) || !text.includes(`repo: ${REPO}`)) fail(`${path.relative(ROOT, file)} points somewhere other than ${OWNER}/${REPO}.`);
  }
  ok(`app-update.yml present in ${candidates.length} builds`);
}

function assetsToUpload() {
  const prefix = `${PRODUCT}-${VERSION}-`;
  const binaries = fs
    .readdirSync(OUT)
    .filter((n) => n.startsWith(prefix) && /\.(dmg|zip|exe|AppImage|deb|blockmap)$/.test(n))
    .sort();
  const required = [`${prefix}mac-arm64.zip`, `${prefix}mac-x64.zip`, `${prefix}mac-arm64.dmg`, `${prefix}mac-x64.dmg`, `${prefix}win.exe`];
  for (const r of required) if (!binaries.includes(r)) fail(`${r} wasn't built.`);
  return { binaries: binaries.map((n) => path.join(OUT, n)), feeds: ["latest-mac.yml", "latest.yml"].map((n) => path.join(OUT, n)) };
}

/* ---- Steps ------------------------------------------------------------- */

async function preflight() {
  say(`Releasing ${PRODUCT} ${VERSION} to ${OWNER}/${REPO}`);
  const notes = fs.existsSync(path.join(ROOT, "release-notes.md")) ? fs.readFileSync(path.join(ROOT, "release-notes.md"), "utf8").trim() : "";
  if (!notes) fail("release-notes.md is empty. Write this version's changelog first.");
  if (DRY) return { notes, existing: null };

  if (!TOKEN) fail("No GH_TOKEN (set it in the environment or in electron-builder.env).");
  const repo = await gh("GET", `/repos/${OWNER}/${REPO}`, null, { allow: [401, 403, 404] });
  if (repo.status === 401) fail("GH_TOKEN was rejected (expired or revoked). Make a new one with Contents: read & write.");
  if (repo.status !== 200) fail(`GH_TOKEN can't see ${OWNER}/${REPO} (HTTP ${repo.status}).`);
  if (repo.data.permissions && !repo.data.permissions.push) fail(`GH_TOKEN can read ${OWNER}/${REPO} but not publish releases. It needs Contents: read & write.`);
  ok("GitHub token can publish releases");

  const existing = await releasesForTag();
  if (existing.length > 1) fail(`There are ${existing.length} releases tagged ${TAG}. Delete the extra ones on GitHub first.`);
  const release = existing[0] ?? null;
  if (release && !release.draft && !REPAIR)
    fail(`${TAG} is already published. Bump "version" in package.json for a new release, or run with --repair to upload files it's missing.`);
  if (release) ok(`Continuing the existing ${release.draft ? "draft" : "published"} release ${TAG}`);
  return { notes, existing: release };
}

function build() {
  if (SKIP_BUILD) return say("Skipping the build (--skip-build)");
  /* Old output for this version, and the previous feeds, mustn't be mistaken for this build's. */
  for (const n of fs.existsSync(OUT) ? fs.readdirSync(OUT) : [])
    if (n.startsWith(`${PRODUCT}-${VERSION}-`) || /^latest.*\.yml$/.test(n)) fs.rmSync(path.join(OUT, n), { force: true });

  say("Building the renderer");
  run("npm", ["run", "build"]);
  say("Building macOS and Windows (nothing is published yet)");
  run("npx", ["electron-builder", "--mac", "--win", "--publish", "never"]);
}

function run(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) fail(`${cmd} ${cmdArgs.join(" ")} failed (exit ${r.status}).`);
}

async function verifyLocal() {
  say("Checking the build");
  await checkFeed("latest-mac.yml");
  await checkFeed("latest.yml");
  checkAppUpdateYml();
  return assetsToUpload();
}

async function publish({ notes, existing }, { binaries, feeds }) {
  let release = existing;
  if (!release) {
    say(`Creating draft release ${TAG}`);
    ({ data: release } = await gh("POST", `/repos/${OWNER}/${REPO}/releases`, { tag_name: TAG, name: VERSION, body: notes, draft: true }));
  } else if (release.draft) {
    await gh("PATCH", `/repos/${OWNER}/${REPO}/releases/${release.id}`, { body: notes, name: VERSION });
  }

  /* Binaries first, update feeds last: a feed must never point at a file that isn't up yet. */
  const files = [...binaries, ...feeds];
  for (const [i, file] of files.entries()) {
    const mb = (fs.statSync(file).size / 1024 / 1024).toFixed(1);
    say(`[${i + 1}/${files.length}] ${path.basename(file)} (${mb} MB)`);
    await upload(release, file);
  }

  say("Checking the uploads");
  const remote = await listAssets(release.id);
  for (const file of files) {
    const asset = remote.find((a) => a.name === path.basename(file));
    if (!asset || asset.state !== "uploaded" || asset.size !== fs.statSync(file).size)
      fail(`${path.basename(file)} didn't arrive intact. The release is still ${release.draft ? "a draft" : "as it was"}: run \`npm run release -- --skip-build${REPAIR ? " --repair" : ""}\` to retry.`);
  }
  ok(`All ${files.length} files are on GitHub`);

  if (KEEP_DRAFT) return ok(`Left ${TAG} as a draft (--draft). Publish it on GitHub when ready.`);
  if (release.draft) {
    say("Publishing");
    await gh("PATCH", `/repos/${OWNER}/${REPO}/releases/${release.id}`, { draft: false, make_latest: "true" });
  }

  /* What the installed apps will see. */
  const { data: latest } = await gh("GET", `/repos/${OWNER}/${REPO}/releases/latest`);
  if (latest.tag_name !== TAG) fail(`Published, but GitHub's latest release is ${latest.tag_name}, not ${TAG}. Mark ${TAG} as latest on GitHub.`);
  for (const feed of ["latest.yml", "latest-mac.yml"]) {
    const asset = latest.assets.find((a) => a.name === feed);
    if (!asset) fail(`The published release has no ${feed}.`);
    const text = await (await fetch(asset.browser_download_url)).text();
    if (!text.includes(`version: ${VERSION}`)) fail(`The published ${feed} isn't for ${VERSION}.`);
  }
  ok(`${TAG} is live: installed apps will offer ${VERSION} on their next check.`);
  console.log(`  ${latest.html_url}`);
}

const state = await preflight();
build();
const assets = await verifyLocal();
if (DRY) {
  say(`Dry run: would upload ${assets.binaries.length + assets.feeds.length} files to ${TAG}:`);
  for (const f of [...assets.binaries, ...assets.feeds]) console.log(`    ${path.basename(f)}`);
} else {
  await publish(state, assets);
}

/* The git tag GitHub created on publish, fetched so `git describe` etc. know it. */
if (!DRY && !KEEP_DRAFT) {
  try {
    execFileSync("git", ["fetch", "--tags", "--quiet"], { cwd: ROOT, stdio: "ignore" });
  } catch {
    /* not important */
  }
}
