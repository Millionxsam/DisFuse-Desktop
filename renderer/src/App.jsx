import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";

import WorkspaceGate from "@site/Pages/Workspace/WorkspaceGate.jsx";
import Auth from "@site/Auth";
import Sidebar from "@site/Pages/Dashboard/Sidebar";
import Explore from "@site/Pages/Dashboard/Explore";
import Favorites from "@site/Pages/Dashboard/Favorites";
import Settings from "@site/Pages/Dashboard/Settings/Settings";
import MyProjects from "@site/Pages/Dashboard/Projects/MyProjects";
import UserPage from "@site/Pages/Dashboard/UserPage";
import ProjectPage from "@site/Pages/Dashboard/Projects/ProjectPage";
import ViewGate from "@site/Pages/Workspace/ViewGate.jsx";
import Inbox from "@site/Pages/Dashboard/Inbox";
import WorkspaceSettings from "@site/Pages/Dashboard/Settings/WorkspaceSettings";
import NotificationSettings from "@site/Pages/Dashboard/Settings/NotificationSettings";
import OptimizationSettings from "@site/Pages/Dashboard/Settings/OptimizationSettings";
import ExportSettings from "@site/Pages/Dashboard/Settings/ExportSettings";
import AppearanceSettings from "@site/Pages/Dashboard/Settings/AppearanceSettings";
import StaffPanel from "@site/Pages/Dashboard/StaffPanel";
import Workshop from "@site/Pages/Dashboard/Workshop/Workshop";
import BlockPackPage from "@site/Pages/Dashboard/Workshop/BlockPackPage";
import PackWorkspaceGate from "@site/Pages/Dashboard/Workshop/PackWorkspaceGate.jsx";
import "@site/styles/index.css";
import Library from "@site/Pages/Dashboard/Workshop/Library";
import Templates from "@site/Pages/Dashboard/Templates/Templates";
import TemplatePage from "@site/Pages/Dashboard/Templates/TemplatePage";
import TemplateBuilderGate from "@site/Pages/Templates/TemplateBuilderGate.jsx";
import NewProject from "@site/Pages/Dashboard/Projects/NewProject";
import EditProject from "@site/Pages/Dashboard/Projects/EditProject";
import CloneProject from "@site/Pages/Dashboard/Projects/CloneProject";
import Websites from "@site/Pages/Dashboard/Websites/Websites";
import NewWebsite from "@site/Pages/Dashboard/Websites/NewWebsite";
import WebsiteEditor from "@site/Pages/Dashboard/Websites/WebsiteEditor";
import PremiumSettings from "@site/Pages/Dashboard/Settings/PremiumSettings";
import Insights from "@site/Pages/Dashboard/Insights/Insights";
import BotInsights from "@site/Pages/Dashboard/Insights/BotInsights";
import InsightsLogs from "@site/Pages/Dashboard/Insights/InsightsLogs";
import Control from "@site/Pages/Dashboard/Control/Control";
import BotControl from "@site/Pages/Dashboard/Control/BotControl";
import { authToken, tokenExpired } from "@site/api/client.js";

import SignIn from "./pages/SignIn.jsx";
import HostingOverview from "./hosting/HostingOverview.jsx";
import DesktopSettings from "./pages/DesktopSettings.jsx";
import ConnectionGate from "./components/ConnectionGate.jsx";
import useDesktopNavigation from "./useDesktopNavigation.js";

/* =====================================================================
   The desktop app's routes
   ---------------------------------------------------------------------
   The same routes as the website's App.jsx, minus the public marketing
   and legal pages (home, staff, terms, privacy), which open in the
   browser instead. Added: /signin and /hosting.
   ===================================================================== */

/** Website-only pages: opened on disfuse.xyz in the browser. */
const WEBSITE_ONLY = ["/staff", "/tos", "/pp"];

function OpenOnWebsite() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.disfuse?.openExternal(`https://disfuse.xyz${pathname}`);
  }, [pathname]);
  return <Navigate to="/projects" replace />;
}

function showBanNotice(bannedUntil) {
  document.body.replaceChildren();
  const container = document.createElement("div");
  container.className = "home-container";
  container.innerHTML = `
    <div class="head">
      <h1>You are banned from DisFuse</h1>
      <h2>You may not access DisFuse until: ${new Date(bannedUntil).toDateString()}.</h2>
    </div>`;
  document.body.appendChild(container);
}

/** Signed out? Show the desktop sign-in screen instead of bouncing to Discord. */
function Signed({ children }) {
  const fragment = window.location.hash.includes("access_token=");
  if (!fragment && (!authToken() || tokenExpired())) return <SignIn />;
  return <Auth>{children}</Auth>;
}

export default function App() {
  useDesktopNavigation();

  useEffect(() => {
    function onRejection(event) {
      const data = event?.reason?.response?.data;
      if (!data?.error) return;
      if (data.error !== "You are temporarily banned from DisFuse.") return console.error(event.reason);
      event.preventDefault();
      showBanNotice(data.bannedUntil);
    }
    window.addEventListener("unhandledrejection", onRejection);
    return () => window.removeEventListener("unhandledrejection", onRejection);
  }, []);

  return (
    <ConnectionGate>
      <Routes>
        <Route path="/" element={<Navigate to="/projects" replace />} />
        <Route path="/signin" element={<SignIn />} />
        {WEBSITE_ONLY.map((path) => (
          <Route key={path} path={path} element={<OpenOnWebsite />} />
        ))}

        <Route path="/dashboard/projects" element={<Navigate to="/projects" />} />
        <Route path="/dashboard/explore" element={<Navigate to="/explore" />} />
        <Route path="/dashboard/favorites" element={<Navigate to="/favorites" />} />
        <Route path="/dashboard/settings" element={<Navigate to="/settings" />} />

        <Route
          path="/"
          element={
            <Signed>
              <Sidebar />
            </Signed>
          }
        >
          <Route path="projects" element={<MyProjects />} />
          <Route path="projects/new" element={<NewProject />} />
          <Route path="hosting" element={<HostingOverview />} />
          <Route path="websites" element={<Websites />} />
          <Route path="websites/new" element={<NewWebsite />} />
          <Route path="insights" element={<Insights />} />
          <Route path="insights/:projectId" element={<BotInsights />} />
          <Route path="insights/:projectId/logs" element={<InsightsLogs />} />
          <Route path="control" element={<Control />} />
          <Route path="explore" element={<Explore />} />
          <Route path="templates" element={<Templates />} />
          <Route path="templates/:templateId" element={<TemplatePage />} />
          <Route path="favorites" element={<Favorites />} />
          <Route path="workshop" element={<Workshop />} />
          <Route path="workshop/library" element={<Library />} />
          <Route path="workshop/:packId" element={<BlockPackPage />} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="/:username" element={<UserPage />} />
          <Route path="/:username/:projectId" element={<ProjectPage />} />
          <Route path="/:username/:projectId/edit" element={<EditProject />} />
          <Route path="/:username/:projectId/clone" element={<CloneProject />} />
          <Route path="settings" element={<Settings />}>
            <Route index element={<Navigate to="/settings/workspace" />} />
            <Route path="workspace" element={<WorkspaceSettings />} />
            <Route path="appearance" element={<AppearanceSettings />} />
            <Route path="notifications" element={<NotificationSettings />} />
            <Route path="optimization" element={<OptimizationSettings />} />
            <Route path="export" element={<ExportSettings />} />
            <Route path="premium" element={<PremiumSettings />} />
            <Route path="desktop" element={<DesktopSettings />} />
          </Route>
          <Route path="staff/panel" element={<StaffPanel />} />
        </Route>

        <Route path="/:username/:projectId/view" element={<ViewGate />} />
        <Route
          path="/:username/:projectId/workspace/*"
          element={
            <Signed>
              <WorkspaceGate />
            </Signed>
          }
        />
        <Route
          path="/workshop/:packId/workspace"
          element={
            <Signed>
              <PackWorkspaceGate />
            </Signed>
          }
        />
        <Route
          path="/templates/:templateId/builder/*"
          element={
            <Signed>
              <TemplateBuilderGate />
            </Signed>
          }
        />
        <Route
          path="/websites/:websiteId/editor"
          element={
            <Signed>
              <WebsiteEditor />
            </Signed>
          }
        />
        <Route
          path="/control/:projectId"
          element={
            <Signed>
              <BotControl />
            </Signed>
          }
        />
        <Route path="/site/*" element={<OpenOnWebsite />} />
        <Route path="*" element={<Navigate to="/projects" replace />} />
      </Routes>
    </ConnectionGate>
  );
}
