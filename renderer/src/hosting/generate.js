import * as Blockly from "blockly";
import { javascriptGenerator } from "blockly/javascript";
import getExportFiles from "@site/config/getExportFiles";
import { generateWorkspaceCode, getWholeProjectWorkspace } from "@site/functions/updateCode";
import { parseDfWorkspaceData } from "@site/functions/dfFile.js";
import { mergeVariableLists } from "@site/functions/sharedVariables.js";
import { refreshProjectWorkspaces } from "@site/functions/projectData";
import { executeRestrictions } from "@site/blocks/lib/restrictions";
import { envLine, prepareExport } from "@site/builder/codegen/export.js";

/* =====================================================================
   The files a hosted bot runs from
   ---------------------------------------------------------------------
   Exactly what Export puts in the ZIP (the same code generators, the
   same package.json), always set up for Node.js and npm, because that is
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

/* Lets the browser paint (the "Building…" spinner) before the work below
   takes the main thread for a while. */
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

/**
 * The whole project's blocks in a workspace that is never drawn: the one
 * on screen plus its siblings' saved data, as getWholeProjectWorkspace
 * builds it. Drawing every block of every workspace was most of the time
 * Run and Restart froze the editor for, and code generation doesn't need
 * any of it.
 */
function headlessProjectWorkspace(project, currentWorkspace, workspaceId) {
  const data = Blockly.serialization.workspaces.save(currentWorkspace);
  if (!data.blocks?.blocks) data.blocks = { blocks: [] };
  if (!data.variables) data.variables = [];

  for (const ws of project?.workspaces ?? []) {
    if (String(ws._id) === String(workspaceId)) continue;
    const sibling = parseDfWorkspaceData(ws.data);
    if (!sibling?.blocks?.blocks?.length) continue;
    data.blocks.blocks.push(...sibling.blocks.blocks);
    data.variables = mergeVariableLists([data.variables, sibling.variables]);
  }

  const workspace = new Blockly.Workspace();
  const eventsWereOn = Blockly.Events.isEnabled();
  Blockly.Events.disable();
  try {
    Blockly.serialization.workspaces.load(data, workspace, { recordUndo: false });
  } catch (error) {
    workspace.dispose();
    throw error;
  } finally {
    if (eventsWereOn) Blockly.Events.enable();
  }
  return workspace;
}

function projectWorkspace(project, currentWorkspace, workspaceId) {
  try {
    return headlessProjectWorkspace(project, currentWorkspace, workspaceId);
  } catch (error) {
    console.warn("Building the project off screen failed; drawing it instead.", error);
    javascriptGenerator.init(currentWorkspace);
    return getWholeProjectWorkspace(project, currentWorkspace, workspaceId);
  }
}

/** A block editor project: the whole project, as it is on screen. */
export async function generateBlocksBot({ workspace, project, projectId, currentWorkspaceId, blockPacks = [] }) {
  if (!workspace || !project) throw new HostingError("The editor is still loading. Try again in a moment.");
  checkToken(project.botToken);

  const latest = await refreshProjectWorkspaces(project, projectId);
  await nextFrame();
  const whole = projectWorkspace(latest, workspace, currentWorkspaceId);

  try {
    /* Already formatted, exactly as Export writes it. */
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
    files.push({ name: "index.js", content: code });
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
