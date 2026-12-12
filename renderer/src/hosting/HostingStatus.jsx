import { StatusPill } from "./HostingView.jsx";
import { useBot } from "./store.js";

/** The bot's hosting status, for the DisFuse Builder dashboard card. */
export function HostingStatusBadge({ projectId }) {
  const bot = useBot(projectId);
  if (!window.disfuse || !bot?.active) return null;
  return <StatusPill bot={bot} />;
}
