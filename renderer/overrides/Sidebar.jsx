import axios from "axios";
import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";

import { userCache } from "@site/cache.ts";
import api, { authToken, clearToken, data } from "@site/api/client.js";
import { discordUrl } from "@site/config/config.js";
import { DOCS, docsUrl } from "@site/config/docs.js";
import { useRunningCount } from "@desktop/hosting/store.js";

/* =====================================================================
   The dashboard sidebar, desktop edition
   ---------------------------------------------------------------------
   Replaces Pages/Dashboard/Sidebar.jsx in the desktop build (see
   renderer/site-integration.mjs). The same links as the website's, plus
   Hosting with a count of the bots running on this computer. The logo
   goes to Projects (there's no home page in the app) and signing out
   returns to the app's sign-in screen.
   ===================================================================== */

const navItems = [
  { to: "/projects", label: "Projects", icon: "fa-solid fa-cubes" },
  { to: "/hosting", label: "Hosting", icon: "fa-solid fa-server" },
  { to: "/control", label: "Control", icon: "fa-solid fa-satellite-dish" },
  { to: "/insights", label: "Insights", icon: "fa-solid fa-chart-line" },
  { to: "/websites", label: "Websites", icon: "fa-solid fa-globe" },
  { to: "/explore", label: "Explore", icon: "fa-solid fa-earth-americas" },
  { to: "/templates", label: "Templates", icon: "fa-solid fa-shapes" },
  { to: "/favorites", label: "Favorites", icon: "fa-solid fa-star" },
  { to: "/workshop", label: "Workshop", icon: "fa-solid fa-tools" },
  { to: "/inbox", label: "Inbox", icon: "fa-solid fa-inbox" },
  { to: "/settings", label: "Settings", icon: "fa-solid fa-gear" },
];

export default function Sidebar() {
  const [active, setActive] = useState(false);
  const [user, setUser] = useState(userCache.user ?? {});
  const [isStaff, setIsStaff] = useState(userCache?.isStaff ?? false);
  const navigate = useNavigate();
  const location = useLocation();
  const running = useRunningCount();

  useEffect(() => {
    setActive(false);
  }, [location.pathname]);

  useEffect(() => {
    if (userCache.user) {
      setUser(userCache.user);
      setIsStaff(userCache?.isStaff ?? false);
      return;
    }
    axios
      .get(discordUrl + "/users/@me", { headers: { Authorization: authToken() } })
      .then(({ data: discordUser }) => api.get("/users/" + discordUser.id).then(data))
      .then((foundUser) => {
        setUser(foundUser);
        userCache.user = foundUser;
        return api.get("/users/staff").then(data);
      })
      .then((staff) => {
        const staffMember = staff.users.some((i) => i?.id === userCache.user?.id);
        setIsStaff(staffMember);
        userCache.isStaff = staffMember;
      })
      .catch(() => {});
  }, []);

  const unread = user.inbox?.filter((i) => !i.read).length || 0;

  async function logout(e) {
    e.stopPropagation();
    clearToken();
    userCache.user = null;
    /* Discord's own sign-in is remembered separately; forget it too, so
       the next person can sign in with their account. */
    await window.disfuse?.clearDiscordLogin();
    navigate("/signin", { replace: true });
  }

  return (
    <div className="df-shell">
      <div className="df-mobile-bar">
        <button className="icon-btn" onClick={() => setActive(true)}>
          <i className="fa-solid fa-bars"></i>
        </button>
        <Link to="/projects" className="brand">
          <img src="/media/disfuse.png" alt="" style={{ height: "1.7rem", borderRadius: "50%" }} />
          DisFuse
        </Link>
        <div style={{ width: "2.4rem" }} />
      </div>

      <aside className={`df-sidebar ${active ? "active" : ""}`}>
        <div className="df-sidebar-top">
          <div className="df-sidebar-brand">
            <button className="df-sidebar-close" onClick={() => setActive(false)}>
              <i className="fa-solid fa-xmark"></i>
            </button>
            <Link to="/projects" style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
              <img src="/media/disfuse.png" alt="" />
              <span>DisFuse</span>
            </Link>
          </div>
          <ul className="df-nav-list">
            {navItems.map((item) => (
              <li key={item.to}>
                <Link to={item.to} className={location.pathname.startsWith(item.to) ? "active" : ""}>
                  <i className={item.icon}></i>
                  <span>{item.label}</span>
                  {item.to === "/inbox" && unread > 0 && <span className="badge">{unread}</span>}
                  {item.to === "/hosting" && running > 0 && (
                    <span className="badge df-desktop-running-badge" title={`${running} running on this computer`}>
                      {running}
                    </span>
                  )}
                </Link>
              </li>
            ))}
            {isStaff && (
              <li>
                <Link to="/staff/panel" className={location.pathname.startsWith("/staff/panel") ? "active" : ""}>
                  <i className="fa-solid fa-user-tie"></i>
                  <span>Staff</span>
                </Link>
              </li>
            )}
          </ul>
        </div>

        <div className="df-sidebar-bottom">
          <a className="df-sidebar-docs" href={docsUrl(DOCS.intro)} target="_blank" rel="noopener noreferrer">
            <i className="fa-solid fa-book"></i>
            <span>Documentation</span>
            <i className="fa-solid fa-arrow-up-right-from-square small"></i>
          </a>

          <div className="df-nametag" onClick={() => navigate(`/@${user.username}`)}>
            <img src={user?.avatar} alt="" />
            <div className="name">{user?.global_name || user.username}</div>
            <i onClick={logout} title="Sign out" className="fa-solid fa-arrow-right-from-bracket"></i>
          </div>
        </div>
      </aside>

      <div className={`df-overlay ${active ? "active" : ""}`} onClick={() => setActive(false)}></div>

      <div className="df-shell-main">
        <Outlet />
      </div>
    </div>
  );
}
