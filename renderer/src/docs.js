/* =====================================================================
   Docs pages for the desktop-only parts of the app
   ---------------------------------------------------------------------
   The website's config/docs.js lists every page the website links to;
   these are the pages about things only the desktop app has (hosting,
   the tray, the Desktop app settings). Pass them to the website's
   <DocsLink page={…} />, the same help control the website uses.

   Anchors are the headings' ids on docs.disfuse.xyz: change a heading
   in the docs and change it here too.
   ===================================================================== */

export const DESKTOP_DOCS = {
  intro: "Desktop/introduction",
  installing: "Desktop/installing",
  hosting: "Desktop/hosting",
  firstRun: "Desktop/hosting#the-first-run-downloads-nodejs",
  thingsToCheck: "Desktop/hosting#things-to-check",
  hostingPage: "Desktop/hosting-page",
  keepingOnline: "Desktop/keeping-bots-online",
  settings: "Desktop/settings",
  troubleshooting: "Desktop/troubleshooting",
};
