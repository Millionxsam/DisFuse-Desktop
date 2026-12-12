const { app, dialog } = require("electron");

/* =====================================================================
   Updates
   ---------------------------------------------------------------------
   electron-updater reads where to look from the `publish` section of
   electron-builder.yml (GitHub Releases by default). Updates download in
   the background and install the next time the app quits, so a running
   bot is never restarted by an update behind the user's back.
   ===================================================================== */

let updater = null;

function getUpdater() {
  if (!app.isPackaged) return null;
  if (updater) return updater;
  try {
    ({ autoUpdater: updater } = require("electron-updater"));
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.logger = null;
    return updater;
  } catch {
    return null;
  }
}

function checkInBackground() {
  const u = getUpdater();
  if (!u) return;
  u.checkForUpdates().catch(() => {
    /* No release feed configured yet, or offline: try again next launch. */
  });
}

async function checkManually() {
  const u = getUpdater();
  if (!u) {
    dialog.showMessageBox({ type: "info", message: "Updates are only available in the installed app.", detail: `You're running DisFuse ${app.getVersion()} from source.` });
    return;
  }
  try {
    const result = await u.checkForUpdates();
    const latest = result?.updateInfo?.version;
    if (!latest || latest === app.getVersion())
      dialog.showMessageBox({ type: "info", message: "DisFuse is up to date.", detail: `Version ${app.getVersion()}` });
    else
      dialog.showMessageBox({
        type: "info",
        message: `DisFuse ${latest} is downloading.`,
        detail: "It will be installed the next time you quit DisFuse.",
      });
  } catch (error) {
    dialog.showMessageBox({ type: "warning", message: "Couldn't check for updates.", detail: error.message });
  }
}

module.exports = { checkInBackground, checkManually };
