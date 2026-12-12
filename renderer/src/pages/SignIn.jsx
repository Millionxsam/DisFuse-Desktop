import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { useLocation } from "react-router-dom";

import { redirectToLogin } from "@site/functions/authRedirect.js";

/* =====================================================================
   Signing in, desktop edition
   ---------------------------------------------------------------------
   The website sends a signed-out visitor straight to Discord. The app
   shows this first, then opens Discord's sign-in in a window of its own
   (electron/lib/windows.cjs). Discord hands the token back to
   https://disfuse.xyz/projects, which is this app, and the website's own
   <Auth> takes it from there.
   ===================================================================== */

export default function SignIn() {
  const location = useLocation();
  const [waiting, setWaiting] = useState(false);
  const params = new URLSearchParams(location.search);
  const cancelled = params.get("error") === "cancelled";

  useEffect(() => window.disfuse?.onLoginCancelled(() => setWaiting(false)), []);

  function signIn() {
    setWaiting(true);
    const here = location.pathname === "/signin" ? params.get("next") || "/projects" : location.pathname + location.search;
    redirectToLogin(here);
  }

  return (
    <div className="dfd-signin">
      <Helmet>
        <title>Sign in | DisFuse</title>
      </Helmet>
      <div className="dfd-signin__card">
        <img src="/media/disfuse-clear.png" alt="" className="dfd-signin__logo" />
        <h1>Welcome to DisFuse</h1>
        <p>Build Discord bots with blocks, and run them right here on your computer.</p>
        {cancelled && !waiting && <div className="dfd-signin__note">Sign-in was cancelled. You can try again whenever you're ready.</div>}
        <button type="button" className="dfd-signin__btn" onClick={signIn} disabled={waiting}>
          <i className={waiting ? "fa-solid fa-spinner fa-spin" : "fa-brands fa-discord"} aria-hidden />
          {waiting ? "Waiting for Discord…" : "Sign in with Discord"}
        </button>
        <small>
          A Discord window opens to sign you in. By signing in you agree to the{" "}
          <a href="https://disfuse.xyz/tos" target="_blank" rel="noreferrer">
            Terms of Service
          </a>{" "}
          and{" "}
          <a href="https://disfuse.xyz/pp" target="_blank" rel="noreferrer">
            Privacy Policy
          </a>
          .
        </small>
      </div>
    </div>
  );
}
