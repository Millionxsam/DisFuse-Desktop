const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { net, protocol } = require("electron");

/* =====================================================================
   Serving the app as https://disfuse.xyz
   ---------------------------------------------------------------------
   The window loads https://disfuse.xyz/…, but those requests never leave
   the computer: they are answered from the app's bundled files. To the
   page and to the API it is the real origin, which is why the desktop
   app needs no change to the API or the website:

   - CORS and Socket.IO already accept https://disfuse.xyz;
   - Discord's sign-in already redirects to https://disfuse.xyz/projects,
     which lands straight back in the app with the token;
   - links, localStorage and share URLs all behave like the website.

   Every other https request passes through untouched. In development the
   files come from the Vite dev server instead of the bundle.
   ===================================================================== */

const APP_HOSTS = new Set(["disfuse.xyz", "www.disfuse.xyz"]);
const APP_ORIGIN = "https://disfuse.xyz";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".cur": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".wasm": "application/wasm",
};

function registerAppProtocol({ rendererDir, devServer }) {
  protocol.handle("https", async (request) => {
    const url = new URL(request.url);
    if (!APP_HOSTS.has(url.hostname)) return net.fetch(request, { bypassCustomProtocolHandlers: true });

    if (devServer) {
      const target = new URL(url.pathname + url.search, devServer);
      try {
        /* Only the headers Vite cares about: forwarding the page's own
           (Origin, Sec-Fetch-*) makes Chromium refuse the request. */
        const headers = {};
        for (const key of ["accept", "if-none-match", "range"]) if (request.headers.get(key)) headers[key] = request.headers.get(key);
        const response = await net.fetch(target.toString(), { method: request.method, headers, bypassCustomProtocolHandlers: true });
        /* Vite answers unknown paths with its own 404 unless it's a page. */
        if (response.status === 404 && !path.extname(url.pathname))
          return net.fetch(new URL("/", devServer).toString(), { bypassCustomProtocolHandlers: true });
        return response;
      } catch (error) {
        console.error(`[dev] ${url.pathname}: ${error.message}`);
        return new Response("The Vite dev server isn't running. Start the app with `npm run dev`.", { status: 502 });
      }
    }

    let pathname = decodeURIComponent(url.pathname);
    let file = path.normalize(path.join(rendererDir, pathname));
    if (!file.startsWith(rendererDir)) return new Response("Not found", { status: 404 });

    let isFile = false;
    try {
      isFile = fs.statSync(file).isFile();
    } catch {
      isFile = false;
    }

    /* A route of the single-page app, not a file: the app's index.html. */
    if (!isFile) {
      if (path.extname(pathname) && !pathname.startsWith("/@")) return new Response("Not found", { status: 404 });
      file = path.join(rendererDir, "index.html");
    }

    const response = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(response.headers);
    headers.set("Content-Type", MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream");
    /* Hashed assets never change; index.html always re-reads. */
    headers.set("Cache-Control", file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache");
    return new Response(response.body, { status: 200, headers });
  });
}

const isAppUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && APP_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
};

module.exports = { registerAppProtocol, isAppUrl, APP_ORIGIN, APP_HOSTS };
