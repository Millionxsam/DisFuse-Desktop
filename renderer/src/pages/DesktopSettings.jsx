import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";

import Switch from "@site/components/Switch.jsx";
import LoadingAnim from "@site/components/LoadingAnim";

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
      <p>How DisFuse behaves on this computer. These settings are saved on this computer only.</p>

      {OPTIONS.map((option) => (
        <div className="option" key={option.key}>
          <label htmlFor={`desktop-${option.key}`}>{option.label}</label>
          <Switch id={`desktop-${option.key}`} defaultChecked={Boolean(settings[option.key])} onChange={(e) => update(option.key, e.currentTarget.checked)} />
        </div>
      ))}

      <div className="option">
        <label>
          DisFuse {info?.version} ({info?.platform} {info?.arch})
        </label>
        <button type="button" className="df-primary-btn" onClick={() => window.disfuse.checkForUpdates()}>
          Check for updates
        </button>
      </div>
    </div>
  );
}
