import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Where the DisFuse website repository lives. The desktop app is built
   from its source; see vite.config.mjs. */
const HERE = path.dirname(fileURLToPath(import.meta.url));

export const SITE_ROOT = path.resolve(process.env.DISFUSE_WEB_PATH || path.join(HERE, "..", "..", "DisFuse"));
export const SITE_SRC = path.join(SITE_ROOT, "src");

export function assertSite() {
  if (!fs.existsSync(path.join(SITE_SRC, "App.jsx")))
    throw new Error(
      `Couldn't find the DisFuse website at ${SITE_ROOT}.\n` +
        `Clone it next to this folder (../DisFuse) or set DISFUSE_WEB_PATH.`,
    );
  if (!fs.existsSync(path.join(SITE_ROOT, "node_modules", "react")))
    throw new Error(
      `The DisFuse website at ${SITE_ROOT} has no node_modules.\n` +
        `Run "pnpm install" in that folder first.`,
    );
}
