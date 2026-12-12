import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useSearchParams } from "react-router-dom";
import Swal from "sweetalert2";

import DocsLink from "@site/components/DocsLink.jsx";

import HostingView, { StatusPill } from "./HostingView.jsx";
import { DESKTOP_DOCS } from "../docs.js";
import { formatBytes, formatUptime, useBots, useRuntimeStatus, useTicker } from "./store.js";
import "./hosting.css";

/* =====================================================================
   /hosting: every bot that runs on this computer
   ---------------------------------------------------------------------
   The one place to see and control all of them at once, whichever
   project they belong to. A bot is listed here once it has been run;
   starting it from here uses the code it last ran with, and its project
   page rebuilds it from the latest changes.
   ===================================================================== */

const dark = { background: "#1b1f2a", color: "white", customClass: { container: "dark" } };

export default function HostingOverview() {
  const bots = useBots();
  const runtime = useRuntimeStatus();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("bot") ?? bots[0]?.id ?? null;
  const selected = bots.find((b) => b.id === selectedId) ?? null;
  const running = bots.filter((b) => b.active);
  const [info, setInfo] = useState(null);
  useTicker(running.length > 0);

  useEffect(() => {
    window.disfuse?.info().then(setInfo);
  }, []);

  const select = (id) => setParams(id ? { bot: id } : {}, { replace: true });

  async function remove(bot) {
    const { isConfirmed } = await Swal.fire({
      ...dark,
      title: `Remove ${bot.name} from this computer?`,
      text: "Its files and installed packages on this computer are deleted. The project on your account isn't touched, and you can run it again any time.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Remove",
      confirmButtonColor: "#e5484d",
    });
    if (!isConfirmed) return;
    await window.disfuse.bots.remove(bot.id);
    select(null);
  }

  async function updateRuntime() {
    try {
      await window.disfuse.runtime.install(true);
    } catch (e) {
      Swal.fire({ ...dark, icon: "error", title: "Couldn't update Node.js", text: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") });
    }
  }

  return (
    <div className="dfh-overview">
      <Helmet>
        <title>Hosting | DisFuse</title>
      </Helmet>

      <header className="dfh-overview__head">
        <div>
          <h1>
            <i className="fa-solid fa-server" aria-hidden /> Hosting
          </h1>
          <p>
            Bots running on this computer. They keep running while DisFuse is open, on any page.
            {running.length > 0 && ` ${running.length} running now.`}
          </p>
        </div>
        <div className="dfh-overview__actions">
          {running.length > 1 && (
            <button type="button" className="dfh-btn dfh-btn--stop" onClick={() => window.disfuse.bots.stopAll()}>
              <i className="fa-solid fa-stop" aria-hidden /> Stop all
            </button>
          )}
          <DocsLink page={DESKTOP_DOCS.hostingPage} />
        </div>
      </header>

      {!bots.length ? (
        <div className="dfh-empty">
          <i className="fa-solid fa-robot" aria-hidden />
          <h2>No bots on this computer yet</h2>
          <p>
            Open a project and press <b>Run</b> in the block editor's top bar, or open <b>Hosting</b> on a DisFuse Builder project's dashboard.
          </p>
          <p>
            <DocsLink page={DESKTOP_DOCS.hosting} variant="inline" label="How hosting on your computer works" />
          </p>
          <Link className="dfh-btn dfh-btn--go" to="/projects">
            <i className="fa-solid fa-cubes" aria-hidden /> Your projects
          </Link>
        </div>
      ) : (
        <div className="dfh-overview__body">
          <ul className="dfh-botlist">
            {bots.map((bot) => (
              <li key={bot.id}>
                <button type="button" className={`dfh-botlist__item${bot.id === selectedId ? " is-selected" : ""}`} onClick={() => select(bot.id)}>
                  <span className="dfh-avatar dfh-avatar--sm">{bot.avatar ? <img src={bot.avatar} alt="" /> : <i className="fa-solid fa-robot" aria-hidden />}</span>
                  <span className="dfh-botlist__text">
                    <span className="dfh-botlist__name">{bot.name}</span>
                    <span className="dfh-botlist__meta">
                      {bot.active
                        ? `${bot.startedAt ? formatUptime(Date.now() - bot.startedAt) : ""}${bot.stats ? ` · ${formatBytes(bot.stats.rss)}` : ""}`
                        : bot.lastRunAt
                          ? `Last run ${new Date(bot.lastRunAt).toLocaleDateString()}`
                          : ""}
                    </span>
                  </span>
                  <StatusPill bot={bot} />
                </button>
              </li>
            ))}
          </ul>

          <section className="dfh-overview__detail">
            {selected && (
              <>
                <div className="dfh-overview__links">
                  {selected.route && (
                    <Link className="dfh-btn dfh-btn--ghost" to={selected.route}>
                      <i className="fa-solid fa-pen-ruler" aria-hidden /> Open project
                    </Link>
                  )}
                  {!selected.active && (
                    <button type="button" className="dfh-btn dfh-btn--ghost dfh-btn--danger" onClick={() => remove(selected)}>
                      <i className="fa-regular fa-trash-can" aria-hidden /> Remove from this computer
                    </button>
                  )}
                </div>
                <HostingView key={selected.id} botId={selected.id} name={selected.name} kind={selected.kind} route={selected.route} />
                <p className="dfh-hint">Starting here runs the code from the last time this bot ran. To run your latest changes, start it from its project.</p>
              </>
            )}
          </section>
        </div>
      )}

      <footer className="dfh-overview__foot">
        <span>
          <i className="fa-brands fa-node-js" aria-hidden />{" "}
          {runtime?.installing ? runtime.progress?.stage ?? "Installing Node.js…" : runtime?.installed ? `Node.js ${runtime.version}` : "Node.js is downloaded the first time you run a bot."}
        </span>
        {runtime?.installed && !runtime.installing && (
          <button type="button" className="dfh-link" onClick={updateRuntime} disabled={running.length > 0} title={running.length ? "Stop your bots first" : "Download the newest Node.js LTS"}>
            Update to the latest LTS
          </button>
        )}
        {info && <span className="dfh-overview__version">DisFuse {info.version}</span>}
      </footer>
    </div>
  );
}
