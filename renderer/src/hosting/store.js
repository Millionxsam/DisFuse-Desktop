import { useEffect, useState, useSyncExternalStore } from "react";

/* =====================================================================
   Hosted bots, as the pages see them
   ---------------------------------------------------------------------
   One subscription to the main process for the whole window; components
   read from it with hooks. Bots live in the main process, so this is
   only a mirror: closing a page (or the window) changes nothing about
   them.
   ===================================================================== */

const desktop = () => window.disfuse;
const bots = new Map();
const listeners = new Set();
let snapshot = [];
let started = false;

function emit() {
  snapshot = [...bots.values()].sort(
    (a, b) => Number(b.active) - Number(a.active) || (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0),
  );
  for (const listener of listeners) listener();
}

function start() {
  if (started || !desktop()) return;
  started = true;
  desktop().bots.onUpdate((summary) => {
    if (!summary) return;
    bots.set(summary.id, summary);
    emit();
  });
  desktop().bots.onRemoved(({ id }) => {
    bots.delete(id);
    emit();
  });
  desktop()
    .bots.list()
    .then((list) => {
      for (const bot of list) bots.set(bot.id, bot);
      emit();
    });
}

function subscribe(listener) {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBots() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

export function useBot(id) {
  const all = useBots();
  return all.find((bot) => bot.id === String(id)) ?? null;
}

export function useRunningCount() {
  return useBots().filter((bot) => bot.active).length;
}

const MAX_LINES = 5000;

/** The bot's console: what's there now, then every line as it arrives. */
export function useBotLogs(id) {
  const [lines, setLines] = useState([]);

  useEffect(() => {
    if (!id || !desktop()) return undefined;
    let alive = true;
    let pending = [];
    let loaded = false;

    const off = desktop().bots.onLogs((batch) => {
      if (batch.id !== String(id)) return;
      if (batch.cleared) {
        pending = [];
        return setLines([]);
      }
      if (!loaded) return pending.push(...batch.lines);
      setLines((current) => {
        const next = current.concat(batch.lines);
        return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
      });
    });

    desktop()
      .bots.get(id)
      .then(({ logs }) => {
        if (!alive) return;
        loaded = true;
        const last = logs.at(-1)?.n ?? 0;
        setLines(logs.concat(pending.filter((line) => line.n > last)));
        pending = [];
      });

    return () => {
      alive = false;
      off();
    };
  }, [id]);

  return lines;
}

/** The Node.js runtime's install state, for the first-run download. */
export function useRuntimeStatus() {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    if (!desktop()) return undefined;
    desktop().runtime.status().then(setStatus);
    return desktop().runtime.onStatus(setStatus);
  }, []);
  return status;
}

export const STATUS = {
  stopped: { label: "Offline", tone: "idle", icon: "fa-solid fa-circle-stop" },
  preparing: { label: "Preparing", tone: "busy", icon: "fa-solid fa-spinner fa-spin" },
  installing: { label: "Installing packages", tone: "busy", icon: "fa-solid fa-box-open" },
  starting: { label: "Starting", tone: "busy", icon: "fa-solid fa-spinner fa-spin" },
  running: { label: "Running", tone: "online", icon: "fa-solid fa-circle" },
  online: { label: "Online", tone: "online", icon: "fa-solid fa-circle" },
  stopping: { label: "Stopping", tone: "busy", icon: "fa-solid fa-spinner fa-spin" },
  crashed: { label: "Crashed", tone: "error", icon: "fa-solid fa-triangle-exclamation" },
};

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return "–";
  const mb = bytes / 1024 / 1024;
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(0)} MB`;
}

export function formatUptime(ms) {
  if (!ms || ms < 0) return "–";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

/** Re-renders every second while `on`, for uptimes. */
export function useTicker(on) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [on]);
}
