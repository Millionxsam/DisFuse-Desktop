import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";

import Switch from "@site/components/Switch.jsx";
import LoadingAnim from "@site/components/LoadingAnim";
import DocsLink from "@site/components/DocsLink.jsx";

import { DESKTOP_DOCS } from "../docs.js";
import ReleaseNotes from "../components/ReleaseNotes.jsx";

/* Settings → Desktop app: how the app behaves on this computer. Stored
   locally, not on the account, since they're about this machine. */

const OPTIONS = [
  { key: "openAtLogin", label: "Open DisFuse when you log in to your computer" },
  {
    key: "alwaysShowTray",
    label: `Always show DisFuse in the ${window.disfuse?.platform === "darwin" ? "menu bar" : "system tray"} (otherwise only while a bot is running)`,
  },
  { key: "notifyOnCrash", label: "Notify me when a hosted bot crashes" },
  { key: "notifyOnOnline", label: "Notify me when a hosted bot comes online" },
  { key: "confirmQuitWithBots", label: "Ask before quitting while bots are running" },
  { key: "preventSleepWhileHosting", label: "Keep the computer awake while bots are running" },
];

export default function DesktopSettings() {
  const [settings, setSettings] = useState(null);
  const [info, setInfo] = useState(null);

  useEffect(() => {
    window.disfuse?.settings.get().then(setSettings);
    window.disfuse?.info().then(setInfo);
  }, []);

  if (!window.disfuse) return <p>These settings are only in the DisFuse desktop app.</p>;
  if (!settings) return <LoadingAnim />;

  const update = async (key, value) => {
    await window.disfuse.settings.set({ [key]: value });
    setSettings(await window.disfuse.settings.get());
  };

  return (
    <div className="settings">
      <Helmet>
        <title>Desktop App Settings | DisFuse</title>
      </Helmet>
      <h1>Desktop app</h1>
      <p>
        How DisFuse behaves on this computer. These settings are saved on this computer only.{" "}
        <DocsLink page={DESKTOP_DOCS.settings} variant="inline" label="What each setting does" />
      </p>

      {OPTIONS.map((option) => (
        <div className="option" key={option.key}>
          <label htmlFor={`desktop-${option.key}`}>{option.label}</label>
          <Switch id={`desktop-${option.key}`} defaultChecked={Boolean(settings[option.key])} onChange={(e) => update(option.key, e.currentTarget.checked)} />
        </div>
      ))}

      <UpdatesPanel info={info} />
    </div>
  );
}

/* ---- Updates ----------------------------------------------------------- */

const PLATFORM = { darwin: "macOS", win32: "Windows", linux: "Linux" };

function formatBytes(bytes) {
  if (!bytes) return "0 MB";
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

function formatAgo(ms) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}

function UpdatesPanel({ info }) {
  const [state, setState] = useState(null);
  const [, tick] = useState(0);

  useEffect(() => {
    const updates = window.disfuse?.updates;
    if (!updates) return;
    updates.state().then(setState);
    const off = updates.onState(setState);
    /* keeps "checked … ago" fresh */
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);

  const status = state?.status ?? "idle";
  const version = state?.version;
  const p = state?.progress;
  const percent = Math.max(0, Math.min(100, p?.percent ?? 0));

  let title;
  let detail = null;
  let action = null;

  const checkButton = (label = "Check for updates") => (
    <button type="button" className="df-primary-btn" onClick={() => window.disfuse.updates.check()}>
      {label}
    </button>
  );

  switch (status) {
    case "unsupported":
      title = "Updates are only available in the installed app.";
      break;
    case "checking":
      title = "Checking for updates…";
      action = (
        <button type="button" className="df-primary-btn" disabled>
          Checking…
        </button>
      );
      break;
    case "downloading":
      title = `Downloading DisFuse ${version}…`;
      detail = p?.total
        ? `${Math.floor(percent)}% · ${formatBytes(p.transferred)} of ${formatBytes(p.total)}${p.bytesPerSecond ? ` · ${formatBytes(p.bytesPerSecond)}/s` : ""}`
        : "Starting download…";
      break;
    case "ready":
      title = `DisFuse ${version} is ready to install`;
      detail = "Restart now to update, or it will be installed automatically the next time you quit DisFuse.";
      action = (
        <button type="button" className="df-primary-btn" onClick={() => window.disfuse.updates.install()}>
          Restart to update
        </button>
      );
      break;
    case "installing":
      title = `Installing DisFuse ${version}…`;
      detail = "DisFuse will close and reopen on the new version in a moment.";
      break;
    case "up-to-date":
      title = "DisFuse is up to date";
      detail = state.checkedAt ? `Checked ${formatAgo(state.checkedAt)}` : null;
      action = checkButton("Check again");
      break;
    case "error":
      title = "Couldn't update DisFuse";
      detail = state.error;
      action = (
        <>
          <button type="button" className="dfd-updates__link" onClick={() => window.disfuse.openExternal("https://disfuse.xyz")}>
            Download manually
          </button>
          {checkButton("Try again")}
        </>
      );
      break;
    default:
      title = "Updates";
      detail = "DisFuse checks for updates automatically.";
      action = checkButton();
  }

  return (
    <section className={`dfd-updates is-${status}`}>
      <div className="dfd-updates__head">
        <div className="dfd-updates__meta">
          <span className="dfd-updates__eyebrow">
            Version {info?.version ?? state?.currentVersion}
            {info ? ` · ${PLATFORM[info.platform] ?? info.platform} ${info.arch}` : ""}
          </span>
          <strong className="dfd-updates__title">
            {(status === "checking" || status === "installing") && <span className="dfd-updates__spinner" aria-hidden />}
            {status === "ready" && <span className="dfd-updates__dot" aria-hidden />}
            {title}
          </strong>
          {detail && <span className={`dfd-updates__detail${status === "error" ? " is-error" : ""}`}>{detail}</span>}
        </div>
        {action && <div className="dfd-updates__actions">{action}</div>}
      </div>

      {status === "downloading" && (
        <div className="dfd-updates__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(percent)}>
          <div className="dfd-updates__fill" style={{ width: `${Math.max(percent, 2)}%` }} />
        </div>
      )}

      {(status === "downloading" || status === "ready") && state?.releaseNotes && (
        <div className="dfd-updates__notes">
          <ReleaseNotes markdown={state.releaseNotes} />
        </div>
      )}
    </section>
  );
}
