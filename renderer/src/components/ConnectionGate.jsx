import { useCallback, useEffect, useState } from "react";

import { apiUrl } from "@site/config/config.js";

/* =====================================================================
   No internet, no DisFuse
   ---------------------------------------------------------------------
   Projects live on your account and save as you go, so there is no
   offline mode: without a connection the app covers itself with this
   screen and comes back by itself when the connection does. Bots that
   are running keep running; they have their own connection to Discord.
   ===================================================================== */

async function reachable() {
  if (!navigator.onLine) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    await fetch(apiUrl, { method: "HEAD", mode: "no-cors", cache: "no-store", signal: controller.signal });
    clearTimeout(timer);
    return true;
  } catch {
    return false;
  }
}

export default function ConnectionGate({ children }) {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    const ok = await reachable();
    setOffline(!ok);
    setChecking(false);
    return ok;
  }, []);

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => check();
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, [check]);

  /* While offline, look again every few seconds. */
  useEffect(() => {
    if (!offline) return undefined;
    const timer = setInterval(check, 5000);
    return () => clearInterval(timer);
  }, [offline, check]);

  return (
    <>
      {children}
      {offline && (
        <div className="dfd-offline" role="alert">
          <div className="dfd-offline__card">
            <i className="fa-solid fa-wifi" aria-hidden />
            <h1>You're offline</h1>
            <p>DisFuse needs an internet connection to open and save your projects. It'll reconnect by itself as soon as you're back online.</p>
            <p className="dfd-offline__sub">Bots running on this computer keep running in the meantime.</p>
            <button type="button" onClick={check} disabled={checking}>
              <i className={checking ? "fa-solid fa-spinner fa-spin" : "fa-solid fa-rotate-right"} aria-hidden /> {checking ? "Checking…" : "Try again"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
