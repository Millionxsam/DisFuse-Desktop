/* Renders build/dmg/background.html into the DMG window background:
   build/background.tiff, holding a 1x and a 2x (Retina) image.

   Run with `npm run dmg:background` after changing the HTML. The output
   is committed, so normal builds don't need this. */
const { app, BrowserWindow } = require("electron");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const BUILD = path.join(__dirname, "..", "build");
const WIDTH = 660;
const HEIGHT = 450;

app.dock?.hide();
// Each size gets its own window; closing the first mustn't quit the app.
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  const out = [];
  for (const scale of [1, 2]) {
    const win = new BrowserWindow({
      // Drawn at the target size with page zoom, rather than scaled up
      // afterwards, so the 2x image is actually sharp.
      width: WIDTH * scale,
      height: HEIGHT * scale,
      show: false,
      frame: false,
      useContentSize: true,
      webPreferences: { offscreen: true, zoomFactor: scale },
    });
    win.webContents.on("did-fail-load", (_e, code, desc, url) => console.error("failed", code, desc, url));
    await win.loadFile(path.join(BUILD, "dmg", "background.html")).catch((e) => console.error(scale, e.message));
    await win.webContents.executeJavaScript("document.fonts.ready.then(() => true)");
    await new Promise((r) => setTimeout(r, 400));
    let image = await win.webContents.capturePage();
    const size = image.getSize();
    if (size.width !== WIDTH * scale) image = image.resize({ width: WIDTH * scale, height: HEIGHT * scale, quality: "best" });
    const file = path.join(app.getPath("temp"), `dmg-bg${scale === 2 ? "@2x" : ""}.png`);
    fs.writeFileSync(file, image.toPNG());
    out.push(file);
    win.destroy();
  }
  const tiff = path.join(BUILD, "background.tiff");
  execFileSync("tiffutil", ["-cathidpicheck", ...out, "-out", tiff]);
  console.log("wrote", tiff);
  app.quit();
});
