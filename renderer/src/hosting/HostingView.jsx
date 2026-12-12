import { useState } from "react";

import DocsLink from "@site/components/DocsLink.jsx";

import BotConsole from "./BotConsole.jsx";
import { DESKTOP_DOCS } from "../docs.js";
import { HostingError } from "./generate.js";
import {
  STATUS,
  formatBytes,
  formatUptime,
  useBot,
  useRuntimeStatus,
  useTicker,
} from "./store.js";
import "./hosting.css";

/* =====================================================================
   Hosting a bot: controls, status, options and the live console
   ---------------------------------------------------------------------
   Shared by the block editor's Run panel, DisFuse Builder's Hosting page
   and the Hosting overview. `generate` builds fresh files from the open
   project; without it (the overview) the bot restarts from the files it
   last ran with.
   ===================================================================== */

export function StatusPill({ bot }) {
  const status = STATUS[bot?.status ?? "stopped"] ?? STATUS.stopped;
  return (
    <span className={`dfh-pill dfh-pill--${status.tone}`}>
      <i className={status.icon} aria-hidden /> {status.label}
    </span>
  );
}

function Stat({ icon, label, value }) {
  return (
    <div className="dfh-stat">
      <i className={icon} aria-hidden />
      <div>
        <span className="dfh-stat__value">{value}</span>
        <span className="dfh-stat__label">{label}</span>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="dfh-toggle">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="dfh-toggle__track" aria-hidden>
        <span className="dfh-toggle__thumb" />
      </span>
      <span className="dfh-toggle__text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

export default function HostingView({
  botId,
  name,
  kind,
  route,
  generate,
  header = true,
  renderWarning,
}) {
  const bot = useBot(botId);
  const runtime = useRuntimeStatus();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [showWarnings, setShowWarnings] = useState(false);
  const [draftOptions, setDraftOptions] = useState({
    keepAlive: false,
    autoRestart: true,
  });

  const active = bot?.active ?? false;
  const online = bot?.status === "online";
  const options = bot?.options ?? draftOptions;
  useTicker(active);

  async function run(action) {
    setBusy(action);
    setError(null);
    try {
      if (action === "stop") return await window.disfuse.bots.stop(botId);

      if (generate) {
        const { files, warnings: found } = await generate();
        setWarnings(found ?? []);
        await window.disfuse.bots.start({
          id: botId,
          name,
          kind,
          route,
          files,
          options,
        });
      } else {
        await window.disfuse.bots.startLast(botId);
      }
    } catch (e) {
      setError(
        e instanceof HostingError
          ? e.message
          : e?.message?.replace(
              /^Error invoking remote method '[^']+': (Error: )?/,
              "",
            ) || "Something went wrong.",
      );
    } finally {
      setBusy(null);
    }
  }

  const setOption = (key, value) => {
    if (bot) window.disfuse.bots.setOptions(botId, { [key]: value });
    else setDraftOptions((o) => ({ ...o, [key]: value }));
  };

  const installingRuntime = runtime?.installing && bot?.status === "preparing";
  const errors = warnings.filter(
    (w) => w.level !== "warning" && w.level !== "info",
  );

  return (
    <div className="dfh-view">
      {header && (
        <div className="dfh-head">
          <div className="dfh-head__who">
            <div className="dfh-avatar">
              {bot?.avatar ? (
                <img src={bot.avatar} alt="" />
              ) : (
                <i className="fa-solid fa-robot" aria-hidden />
              )}
            </div>
            <div>
              <h2>
                {name ?? bot?.name ?? "Bot"} <StatusPill bot={bot} />
              </h2>
              <p>
                {online && bot.ready
                  ? `Online as ${bot.ready.tag} in ${bot.ready.guilds} server${bot.ready.guilds === 1 ? "" : "s"}.`
                  : active
                    ? "Running on this computer."
                    : "Runs on this computer, using your own internet and hardware."}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="dfh-controls">
        <div className="dfh-actions">
          {!active ? (
            <button
              type="button"
              className="dfh-btn dfh-btn--go"
              disabled={Boolean(busy)}
              onClick={() => run("start")}
            >
              <i
                className={
                  busy === "start"
                    ? "fa-solid fa-spinner fa-spin"
                    : "fa-solid fa-play"
                }
                aria-hidden
              />{" "}
              {busy === "start"
                ? "Building…"
                : bot?.status === "crashed"
                  ? "Start again"
                  : "Run bot"}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="dfh-btn dfh-btn--stop"
                disabled={busy === "stop" || bot.status === "stopping"}
                onClick={() => run("stop")}
              >
                <i
                  className={
                    bot.status === "stopping"
                      ? "fa-solid fa-spinner fa-spin"
                      : "fa-solid fa-stop"
                  }
                  aria-hidden
                />{" "}
                Stop
              </button>
              <button
                type="button"
                className="dfh-btn"
                disabled={Boolean(busy) || bot.status === "stopping"}
                onClick={() => run("restart")}
                title={
                  generate
                    ? "Rebuild the bot from your latest changes and restart it"
                    : "Restart with the code it last ran"
                }
              >
                <i
                  className={
                    busy === "restart"
                      ? "fa-solid fa-spinner fa-spin"
                      : "fa-solid fa-rotate-right"
                  }
                  aria-hidden
                />{" "}
                {generate ? "Restart with changes" : "Restart"}
              </button>
            </>
          )}
          {bot?.hasFiles && (
            <button
              type="button"
              className="dfh-btn dfh-btn--ghost"
              onClick={() => window.disfuse.bots.openFolder(botId)}
              title="Open the bot's files and full log"
            >
              <i className="fa-regular fa-folder-open" aria-hidden /> Files
            </button>
          )}
        </div>

        <div className="dfh-stats">
          <Stat
            icon="fa-regular fa-clock"
            label="Uptime"
            value={
              active && bot?.startedAt
                ? formatUptime(Date.now() - bot.startedAt)
                : "–"
            }
          />
          <Stat
            icon="fa-solid fa-memory"
            label="Memory"
            value={active ? formatBytes(bot?.stats?.rss) : "–"}
          />
          <Stat
            icon="fa-solid fa-microchip"
            label="CPU"
            value={active && bot?.stats ? `${bot.stats.cpu.toFixed(1)}%` : "–"}
          />
          <Stat
            icon="fa-solid fa-server"
            label="Servers"
            value={online ? bot.ready.guilds : "–"}
          />
        </div>
      </div>

      <div className="dfh-options">
        <Toggle
          checked={options.keepAlive}
          onChange={(v) => setOption("keepAlive", v)}
          label="Keep running after DisFuse closes"
          hint={`DisFuse stays in the ${window.disfuse?.platform === "darwin" ? "menu bar" : "system tray"} to run it. Clicking Stop or shutting down your ${window.disfuse?.platform === "darwin" ? "Mac" : "PC"} ends it.`}
        />
        <Toggle
          checked={options.autoRestart}
          onChange={(v) => setOption("autoRestart", v)}
          label="Restart if it crashes"
          hint="Restarts up to five times per minute, then stops."
        />
        <DocsLink
          page={DESKTOP_DOCS.keepingOnline}
          variant="inline"
          label="How keeping a bot online works"
          className="dfh-options__help"
        />
      </div>

      {installingRuntime && (
        <div className="dfh-note dfh-note--info">
          <i className="fa-solid fa-download" aria-hidden />
          <div>
            <strong>{runtime.progress?.stage ?? "Setting up Node.js"}</strong>
            <span>
              Bots run on Node.js. DisFuse downloads it once, from nodejs.org,
              the first time you run a bot.{" "}
              <DocsLink page={DESKTOP_DOCS.firstRun} variant="inline" label="Why?" />
            </span>
            {runtime.progress?.fraction != null && (
              <div className="dfh-progress">
                <span
                  style={{
                    width: `${Math.round(runtime.progress.fraction * 100)}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {(error || (bot?.status === "crashed" && bot.error)) && (
        <div className="dfh-note dfh-note--error">
          <i className="fa-solid fa-circle-exclamation" aria-hidden />
          <div>
            <strong>
              {error ? "Couldn't run the bot" : "The bot stopped"}
            </strong>
            <span>
              {error ?? `${bot.error}. The console below shows what happened.`}{" "}
              <DocsLink page={DESKTOP_DOCS.troubleshooting} variant="inline" label="Troubleshooting" />
            </span>
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div
          className={`dfh-note dfh-note--${errors.length ? "warn" : "info"}`}
        >
          <i className="fa-solid fa-triangle-exclamation" aria-hidden />
          <div>
            <strong>
              {warnings.length} thing{warnings.length === 1 ? "" : "s"} to check{" "}
              <button
                type="button"
                className="dfh-link"
                onClick={() => setShowWarnings((s) => !s)}
              >
                {showWarnings ? "Hide" : "Show"}
              </button>
            </strong>
            <span>
              The bot is running anyway, but these parts might not work as
              built.{" "}
              <DocsLink page={DESKTOP_DOCS.thingsToCheck} variant="inline" label="What this means" />
            </span>
            {showWarnings && (
              <ul className="dfh-warnings">
                {warnings.map((w, i) => (
                  <li key={i}>
                    {renderWarning ? (
                      renderWarning(w)
                    ) : (
                      <>
                        {w.where && <small>{w.where}</small>}
                        {w.message}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <BotConsole botId={botId} />
    </div>
  );
}
