import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "vite";

/* `npm run dev`: the Vite dev server for the pages (hot reload), and
   Electron pointed at it. The window still shows https://disfuse.xyz;
   the main process fetches those pages from Vite instead of the bundle
   (electron/lib/protocol.cjs). Restart this to pick up main-process changes. */

const require = createRequire(import.meta.url);
const server = await createServer({ configFile: new URL("../vite.config.mjs", import.meta.url).pathname });
await server.listen();
const url = server.resolvedUrls.local[0];
console.log(`Vite dev server: ${url}`);

const electron = spawn(require("electron"), [".", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, DISFUSE_DEV_SERVER: url },
});
electron.on("exit", async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => electron.kill(sig));
