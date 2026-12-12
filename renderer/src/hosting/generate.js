import getExportFiles from "@site/config/getExportFiles";
import { format } from "@site/functions/pretty.js";
import { generateWorkspaceCode, getWholeProjectWorkspace, updateCode } from "@site/functions/updateCode";
import { refreshProjectWorkspaces } from "@site/functions/projectData";
import { executeRestrictions } from "@site/blocks/lib/restrictions";
import { envLine, prepareExport } from "@site/builder/codegen/export.js";

/* =====================================================================
   The files a hosted bot runs from
   ---------------------------------------------------------------------
   Exactly what Export puts in the ZIP — the same code generators, the
   same package.json — always set up for Node.js and npm, because that is
   what the app runs bots with. Nothing is sent anywhere: the files go
   straight to the bot's folder on this computer.
   ===================================================================== */

const HOSTING_SETTINGS = { runtime: "node", packageManager: "npm" };

export class HostingError extends Error {}

function checkToken(token) {
  if (!token || token === "invalid_token")
    throw new HostingError("This bot has no token yet. Add your bot's token in the project's settings, then run it again.");
  if (token === "[HIDDEN]" || token === "PASTE_THE_BOT_TOKEN_HERE")
    throw new HostingError("You can't see this bot's token, so it can't run on your computer. Ask the project's owner to host it, or to let you view the token.");
}

const envFile = (project) =>
  [envLine("DISFUSE_SECURE_BOT_TOKEN", project?.botToken), ...(project?.secrets ?? []).map((s) => envLine(s.name, s.value))].join("\n");

/** A block editor project: the whole project, as it is on screen. */
export async function generateBlocksBot({ workspace, project, projectId, currentWorkspaceId, blockPacks = [] }) {
  if (!workspace || !project) throw new HostingError("The editor is still loading. Try again in a moment.");
  checkToken(project.botToken);

  await updateCode(workspace, project, currentWorkspaceId);
  const latest = await refreshProjectWorkspaces(project, projectId);
  const whole = getWholeProjectWorkspace(latest, workspace, currentWorkspaceId);

  try {
    const code = await generateWorkspaceCode(latest, whole);
    executeRestrictions(whole);
    const blocks = whole.getAllBlocks(false);
    const warnings = blocks
      .filter((block) => block.data?.length)
      .map((block) => ({
        where: block.type.replaceAll("_", " "),
        message: block.data.join(" "),
      }));

    const dependencies = blockPacks.flatMap((pack) => pack.dependencies || []);
    const files = getExportFiles(dependencies, blocks, HOSTING_SETTINGS).filter((f) => f.name === "package.json");
    files.push({ name: "index.js", content: await format(code) });
    files.push({ name: ".env", content: envFile(latest.botToken ? latest : project) });

    return { files, warnings };
  } finally {
    whole.dispose();
  }
}

/** A DisFuse Builder project. */
export async function generateBuilderBot({ project, builder, catalog }) {
  if (!project || !builder) throw new HostingError("The project is still loading. Try again in a moment.");
  checkToken(project.botToken);
  const prepared = await prepareExport(project, builder, catalog, HOSTING_SETTINGS);
  const files = prepared.files.filter((f) => ["package.json", "index.js", ".env"].includes(f.name));
  const warnings = prepared.problems.map((p) => ({ where: p.where ?? "", message: p.message, level: p.level, to: p.to }));
  return { files, warnings };
}
