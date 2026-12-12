/* =====================================================================
   How the desktop app plugs into the website's source
   ---------------------------------------------------------------------
   Read by vite.config.mjs. Paths are relative to the website's src/.

   OVERRIDES swap a whole website module for a desktop one.

   PATCHES are small insertions. Every edit is [anchor, replace]: the
   anchor must appear exactly once in the file, and `replace` receives it
   and returns what goes in its place (normally the anchor plus the new
   code). If the website changes so an anchor no longer matches, the
   build stops with the patch's name — update the anchor here.
   ===================================================================== */

export const OVERRIDES = {
  /* The dashboard shell: adds the Hosting page, swaps the website-only
     links (home, logout to the home page) for desktop ones. */
  "Pages/Dashboard/Sidebar.jsx": "overrides/Sidebar.jsx",
};

const after = (code) => (anchor) => anchor + code;
const before = (code) => (anchor) => code + anchor;

export const PATCHES = [
  {
    name: "settings: Desktop tab",
    file: "Pages/Dashboard/Settings/Settings.jsx",
    edits: [
      [
        '  { to: "/settings/export", key: "export", label: "Export" },\n',
        after('  { to: "/settings/desktop", key: "desktop", label: "Desktop app" },\n'),
      ],
    ],
  },
  {
    name: "blocks: hand the Run panel what it needs",
    file: "Pages/Workspace/index.jsx",
    edits: [
      [
        "        onExport={handleExport}\n",
        after(
          `        desktopRun={{
          getContext: () => ({
            workspace: editor.workspaceRef.current,
            project: session.project,
            projectId,
            currentWorkspaceId: currentWorkspace.current?._id,
            blockPacks: blockPacksRef.current,
            isOwner,
          }),
        }}\n`,
        ),
      ],
    ],
  },
  {
    name: "blocks: Run button next to Export",
    file: "components/WorkspaceBar.jsx",
    edits: [
      [
        'import { useEffect, useRef, useState } from "react";\n',
        after('import DesktopRunButton from "@desktop/hosting/RunButton.jsx";\n'),
      ],
      ["  onCopyToBuilder,\n}) {", (a) => a.replace("  onCopyToBuilder,\n", "  onCopyToBuilder,\n  desktopRun,\n")],
      [
        '            <button className="export" onClick={onExport}>',
        before('            <DesktopRunButton desktopRun={desktopRun} project={project} />\n\n'),
      ],
    ],
  },
  {
    name: "builder: Hosting page route",
    file: "builder/pages/BuilderApp.jsx",
    edits: [
      [
        'import VersionsPage from "./VersionsPage.jsx";\n',
        after('import HostingPage from "@desktop/hosting/BuilderHostingPage.jsx";\n'),
      ],
      [
        '        <Route path="versions" element={<VersionsPage />} />\n',
        after('        <Route path="hosting" element={<HostingPage />} />\n'),
      ],
    ],
  },
  {
    name: "builder: Hosting card on the dashboard",
    file: "builder/pages/DashboardPage.jsx",
    edits: [
      [
        'import { AnimatedNumber, Badge, Button, Chip, Skeleton, toast } from "../ui/index.js";\n',
        after('import { HostingStatusBadge } from "@desktop/hosting/HostingStatus.jsx";\n'),
      ],
      [
        "        {showSettings && (\n          <NavCard\n            onClick={() => navigate(paths.edit)}",
        before(`        <NavCard
          to={\`\${paths.workspace}/hosting\`}
          icon="fa-solid fa-server"
          tint="#35d0a0"
          title="Hosting"
          badge={<HostingStatusBadge projectId={project._id} />}
          description="Run your bot on this computer. Start and stop it, and watch its live console."
        />
`),
      ],
    ],
  },
];
