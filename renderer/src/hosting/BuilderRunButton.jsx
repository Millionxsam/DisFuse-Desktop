import { Link } from "react-router-dom";
import { useBot } from "./store.js";
import "./hosting.css";

/* =====================================================================
   The DisFuse Builder's Run button, beside "Export bot" on the project
   dashboard. Unlike the block editor's, it opens no panel: it goes to
   the project's Hosting page, where the bot is started and watched.
   ===================================================================== */

export default function BuilderRunButton({ project, paths }) {
  const bot = useBot(project?._id);
  if (!window.disfuse || !project?._id) return null;

  const running = Boolean(bot?.active);
  return (
    <Link
      className={`dfb-btn dfb-btn--secondary dfh-builder-run${running ? " is-running" : ""}`}
      to={`${paths.workspace}/hosting`}
      title={running ? "Your bot is running on this computer" : "Run your bot on this computer"}
    >
      <i className={running ? "fa-solid fa-circle dfh-builder-run__dot" : "fa-solid fa-play"} aria-hidden />
      {running ? "Running" : "Run bot"}
    </Link>
  );
}
