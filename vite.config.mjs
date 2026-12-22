import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import { SITE_ROOT, SITE_SRC, assertSite } from "./scripts/site.mjs";
import { OVERRIDES, PATCHES } from "./renderer/site-integration.mjs";

/* =====================================================================
   The renderer build
   ---------------------------------------------------------------------
   The desktop app does not keep its own copy of the website. It builds
   the pages straight out of the DisFuse repository (../DisFuse by
   default, or DISFUSE_WEB_PATH), so every change made to the website
   lands in the next desktop build without anyone copying it across.

   Three plugins make that work without touching the website:

   - site-deps     every bare import ("react", "blockly", …) resolves
                   from the website's node_modules, even when it comes
                   from desktop code, so there is one React, one Blockly
                   and one router in the bundle.
   - site-override a handful of website modules are swapped for desktop
                   versions (renderer/overrides): the API config, the
                   sign-in redirect and the dashboard sidebar.
   - site-patches  small, anchored insertions into website files: the
                   Run button beside Export, and the Hosting page in
                   DisFuse Builder. Each patch names the exact text it
                   attaches to and the build FAILS if that text is gone,
                   so a website refactor can never silently drop a
                   desktop feature.
   ===================================================================== */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RENDERER = path.join(HERE, "renderer");
const SITE_ENTRY = path.join(SITE_SRC, "index.jsx");
const DEV_PORT = Number(process.env.DISFUSE_DEV_PORT || 5199);

assertSite();

const norm = (p) => p.split(path.sep).join("/");

function siteDeps() {
  return {
    name: "disfuse:site-deps",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer || source.startsWith("\0")) return null;
      /* The website imports some files by root-relative path ("/public/…"),
         which means its own root, not this one. */
      if ((source.startsWith("/public/") || source.startsWith("/src/")) && norm(importer).startsWith(norm(SITE_ROOT)))
        return this.resolve(path.join(SITE_ROOT, source), importer, { ...options, skipSelf: true });
      if (source.startsWith(".") || source.startsWith("/") || source.startsWith("@/")) return null;
      if (path.isAbsolute(source) || /^[a-z]+:/i.test(source)) return null;
      const from = norm(importer.split("?")[0]);
      if (!from.startsWith(norm(RENDERER))) return null;
      /* Resolve as though the website itself imported it. */
      const resolved = await this.resolve(source, SITE_ENTRY, { ...options, skipSelf: true });
      return resolved ?? null;
    },
  };
}

function siteOverride() {
  const map = new Map(
    Object.entries(OVERRIDES).map(([site, desktop]) => [
      norm(path.join(SITE_SRC, site)),
      path.join(RENDERER, desktop),
    ]),
  );

  return {
    name: "disfuse:site-override",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer) return null;
      const from = norm(importer.split("?")[0]);
      /* The desktop replacements may import the original they wrap. */
      if (from.startsWith(norm(path.join(RENDERER, "overrides")))) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved) return null;
      const target = map.get(norm(resolved.id.split("?")[0]));
      return target ? { id: target } : null;
    },
  };
}

function sitePatches() {
  const byFile = new Map();
  for (const patch of PATCHES) {
    const file = norm(path.join(SITE_SRC, patch.file));
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push(patch);
  }

  return {
    name: "disfuse:site-patches",
    enforce: "pre",
    buildStart() {
      /* Checked up front, so a stale anchor fails the build immediately
         and says which feature it would have broken. */
      for (const [file, patches] of byFile) {
        const text = fs.readFileSync(file, "utf8");
        for (const patch of patches)
          for (const [anchor] of patch.edits)
            if (text.split(anchor).length !== 2)
              this.error(
                `[desktop patch "${patch.name}"] expected exactly one match of:\n  ${anchor}\nin ${file}.\n` +
                  `The website changed; update renderer/site-integration.mjs.`,
              );
      }
    },
    transform(code, id) {
      const patches = byFile.get(norm(id.split("?")[0]));
      if (!patches) return null;
      let out = code;
      for (const patch of patches)
        for (const [anchor, replace] of patch.edits) {
          if (out.split(anchor).length !== 2)
            this.error(`[desktop patch "${patch.name}"] anchor not found in ${id}: ${anchor}`);
          out = out.replace(anchor, () => replace(anchor));
        }
      return { code: out, map: null };
    },
  };
}

/* The website's public/ folder also holds its index.html, robots.txt and
   service worker, none of which belong in the app. Only media is used:
   public/media, and public/blockly for Blockly's own sprites and sounds
   (the workspace's trash can and zoom buttons). */
const SITE_MEDIA = ["media", "blockly"];

function siteMedia() {
  let outDir;
  return {
    name: "disfuse:site-media",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      for (const folder of SITE_MEDIA) {
        const media = path.join(SITE_ROOT, "public", folder);
        server.middlewares.use(`/${folder}`, (req, res, next) => {
          const file = path.join(media, decodeURIComponent(req.url.split("?")[0]));
          if (!file.startsWith(media) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return next();
          fs.createReadStream(file).pipe(res);
        });
      }
    },
    closeBundle() {
      for (const folder of SITE_MEDIA) fs.cpSync(path.join(SITE_ROOT, "public", folder), path.join(outDir, folder), { recursive: true });
    },
  };
}

export default defineConfig({
  root: RENDERER,
  base: "/",
  publicDir: false,
  plugins: [
    siteOverride(),
    sitePatches(),
    siteDeps(),
    siteMedia(),
    react({ babel: { parserOpts: { plugins: ["jsx", "importMeta"] } } }),
  ],
  resolve: {
    alias: {
      "@": SITE_SRC,
      "@site": SITE_SRC,
      "@desktop": path.join(RENDERER, "src"),
      /* plugin-react asks for these by name from this folder; they live with the website. */
      react: path.join(SITE_ROOT, "node_modules", "react"),
      "react-dom": path.join(SITE_ROOT, "node_modules", "react-dom"),
    },
  },
  define: {
    __DISFUSE_DESKTOP__: "true",
  },
  server: {
    port: DEV_PORT,
    strictPort: true,
    host: "localhost",
    hmr: { protocol: "ws", host: "localhost", port: DEV_PORT },
    fs: { allow: [HERE, SITE_ROOT] },
  },
  optimizeDeps: {
    entries: [path.join(RENDERER, "index.html")],
  },
  build: {
    outDir: path.join(HERE, "dist", "renderer"),
    emptyOutDir: true,
    sourcemap: false,
    target: "chrome130",
    chunkSizeWarningLimit: 8000,
    /* The app loads from disk, so many small requests cost nothing and
       one module per route keeps the first window quick. */
    modulePreload: { polyfill: false },
  },
});
