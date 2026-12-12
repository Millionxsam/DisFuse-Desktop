import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

import DocsLink from "@site/components/DocsLink.jsx";

import HostingView from "./HostingView.jsx";
import { DESKTOP_DOCS } from "../docs.js";
import { generateBlocksBot } from "./generate.js";
import { useBot, useRunningCount } from "./store.js";

/* =====================================================================
   The block editor's Run button, beside Export, and its panel
   ---------------------------------------------------------------------
   The panel covers most of the editor and closes with Esc or the close
   button. Closing it, or leaving the project, doesn't stop the bot.
   ===================================================================== */

function RunPanel({ project, desktopRun, onClose }) {
  const botId = String(project?._id ?? "");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const generate = useCallback(() => generateBlocksBot(desktopRun.getContext()), [desktopRun]);
  const route = `/@${project?.owner?.username ?? project?.ownerUsername ?? ""}/${botId}/workspace`;
  const otherCount = useRunningCount() - (useBot(botId)?.active ? 1 : 0);

  return createPortal(
    <div className="dfh-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dfh-panel" role="dialog" aria-label="Run your bot">
        <div className="dfh-panel__top">
          <span className="dfh-panel__title">
            <i className="fa-solid fa-server" aria-hidden /> Hosting
            {otherCount > 0 && (
              <Link to="/hosting" className="dfh-panel__others">
                {otherCount} other bot{otherCount === 1 ? "" : "s"} running
              </Link>
            )}
          </span>
          <div className="dfh-panel__tools">
            <DocsLink page={DESKTOP_DOCS.hosting} title="Help: hosting your bot on this computer" />
            <button type="button" className="dfh-icon-btn dfh-panel__close" onClick={onClose} title="Close (the bot keeps running)">
              <i className="fa-solid fa-xmark" aria-hidden />
            </button>
          </div>
        </div>
        <HostingView botId={botId} name={project?.name} kind="blocks" route={route} generate={generate} />
      </div>
    </div>,
    document.body,
  );
}

export default function RunButton({ desktopRun, project }) {
  const [open, setOpen] = useState(false);
  const bot = useBot(project?._id);
  const close = useCallback(() => setOpen(false), []);

  if (!window.disfuse || !desktopRun || !project?._id) return null;

  return (
    <>
      <button type="button" className={`df-run-btn${bot?.active ? " is-running" : ""}`} onClick={() => setOpen(true)} title={bot?.active ? "Your bot is running on this computer" : "Run your bot on this computer"}>
        <div>{bot?.active ? "Running" : "Run"}</div>
        <i className={bot?.active ? "fa-solid fa-circle df-run-btn__dot" : "fa-solid fa-play"} />
      </button>
      {open && <RunPanel project={project} desktopRun={desktopRun} onClose={close} />}
    </>
  );
}
