/* Renders build/installer/art.html into the Windows installer bitmaps:
   build/installerSidebar.bmp, build/uninstallerSidebar.bmp and
   build/installerHeader.bmp (24-bit BMPs, the format NSIS draws).

   Run with `npm run installer:art` after changing the HTML. The output
   is committed, so normal builds don't need this. */
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const BUILD = path.join(__dirname, "..", "build");
const ART = [
  { view: "sidebar", width: 164, height: 314, out: "installerSidebar.bmp" },
  { view: "unsidebar", width: 164, height: 314, out: "uninstallerSidebar.bmp" },
  { view: "header", width: 150, height: 57, out: "installerHeader.bmp" },
];

// Electron's raw bitmap is BGRA, top row first. A BMP wants BGR, bottom
// row first, each row padded to 4 bytes.
function toBmp(bgra, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const dataSize = rowSize * height;
  const buf = Buffer.alloc(54 + dataSize);
  buf.write("BM", 0, "ascii");
  buf.writeUInt32LE(54 + dataSize, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(dataSize, 34);
  buf.writeInt32LE(2835, 38); // 72 dpi
  buf.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    const src = y * width * 4;
    const dst = 54 + (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      buf[dst + x * 3] = bgra[src + x * 4];
      buf[dst + x * 3 + 1] = bgra[src + x * 4 + 1];
      buf[dst + x * 3 + 2] = bgra[src + x * 4 + 2];
    }
  }
  return buf;
}

app.dock?.hide();
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  for (const { view, width, height, out } of ART) {
    const win = new BrowserWindow({
      width,
      height,
      show: false,
      frame: false,
      useContentSize: true,
      webPreferences: { offscreen: true },
    });
    await win.loadFile(path.join(BUILD, "installer", "art.html"), { hash: view });
    await win.webContents.executeJavaScript("document.fonts.ready.then(() => true)");
    await new Promise((r) => setTimeout(r, 400));
    let image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
    const size = image.getSize();
    if (size.width !== width || size.height !== height) image = image.resize({ width, height, quality: "best" });
    fs.writeFileSync(path.join(BUILD, out), toBmp(image.toBitmap(), width, height));
    // Optional PNG copies for previewing (not used by the build).
    if (process.env.ART_PREVIEW_DIR) fs.writeFileSync(path.join(process.env.ART_PREVIEW_DIR, out.replace(".bmp", ".png")), image.toPNG());
    console.log("wrote", path.join(BUILD, out));
    win.destroy();
  }
  app.quit();
});
