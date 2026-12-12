import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { parseAnsi, stripAnsi } from "./ansi.js";
import { useBotLogs } from "./store.js";

/* The live console: everything the bot (and npm, and the app) printed,
   with colours, a filter, follow-the-end scrolling, copy and clear. */

const RENDER_LIMIT = 2000;

const Line = memo(function Line({ entry }) {
  const segments = useMemo(() => parseAnsi(entry.text), [entry.text]);
  const time = useMemo(() => new Date(entry.t).toLocaleTimeString([], { hour12: false }), [entry.t]);
  return (
    <div className={`dfh-line dfh-line--${entry.s}`}>
      <span className="dfh-line__time">{time}</span>
      <span className="dfh-line__text">
        {segments.length
          ? segments.map((seg, i) => (
              <span key={i} style={seg.style}>
                {seg.text}
              </span>
            ))
          : " "}
      </span>
    </div>
  );
});

export default function BotConsole({ botId, emptyText = "Nothing here yet. Start the bot to see its console." }) {
  const lines = useBotLogs(botId);
  const [filter, setFilter] = useState("");
  const [follow, setFollow] = useState(true);
  const [copied, setCopied] = useState(false);
  const scroller = useRef(null);

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const matched = needle ? lines.filter((l) => stripAnsi(l.text).toLowerCase().includes(needle)) : lines;
    return matched.length > RENDER_LIMIT ? matched.slice(matched.length - RENDER_LIMIT) : matched;
  }, [lines, filter]);

  useLayoutEffect(() => {
    if (follow && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [visible, follow]);

  /* Scrolling up stops following; scrolling back to the end resumes it. */
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    if (atEnd !== follow) setFollow(atEnd);
  };

  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    await navigator.clipboard.writeText(visible.map((l) => stripAnsi(l.text)).join("\n"));
    setCopied(true);
  };

  return (
    <div className="dfh-console">
      <div className="dfh-console__bar">
        <span className="dfh-console__title">
          <i className="fa-solid fa-terminal" aria-hidden /> Console
        </span>
        <div className="dfh-console__search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" spellCheck={false} />
        </div>
        <button type="button" className={`dfh-icon-btn${follow ? " is-on" : ""}`} onClick={() => setFollow((f) => !f)} title="Follow new output">
          <i className="fa-solid fa-arrow-down-long" aria-hidden />
        </button>
        <button type="button" className="dfh-icon-btn" onClick={copy} title="Copy what's shown">
          <i className={copied ? "fa-solid fa-check" : "fa-regular fa-copy"} aria-hidden />
        </button>
        <button type="button" className="dfh-icon-btn" onClick={() => window.disfuse.bots.clearLogs(botId)} title="Clear the console">
          <i className="fa-solid fa-eraser" aria-hidden />
        </button>
      </div>
      <div className="dfh-console__body" ref={scroller} onScroll={onScroll}>
        {lines.length > RENDER_LIMIT && !filter && <div className="dfh-console__note">Showing the last {RENDER_LIMIT} lines. The full log is in the bot's folder.</div>}
        {visible.length ? visible.map((entry) => <Line key={entry.n} entry={entry} />) : <div className="dfh-console__empty">{filter ? "No lines match." : emptyText}</div>}
      </div>
    </div>
  );
}
