/**
 * Claude Code wiring installed by `keepthis init` (PRD AG-01..03, AC-CLI-08).
 *
 * KeepThis never *reads* project instructions (D-03). It does write two
 * Claude Code config files, so init shows exactly what will change and asks
 * before touching them.
 */

import path from "node:path";
import { readFile } from "node:fs/promises";

/** Commands that change the approved contract — people only (D-11). */
const HUMAN_ONLY_SUBCOMMANDS = ["accept", "baseline", "guardrails", "ignore", "init"];

export function denyRules(invoke: string): string[] {
  const prefixes = new Set(["keepthis", "npx keepthis", invoke]);
  const rules = ["Edit(.keepthis/**)", "Write(.keepthis/**)"];
  for (const prefix of prefixes) {
    for (const sub of HUMAN_ONLY_SUBCOMMANDS) rules.push(`Bash(${prefix} ${sub}:*)`);
  }
  return rules;
}

type HookEntry = { type: "command"; command: string; timeout?: number };
type Settings = {
  hooks?: Record<string, Array<{ matcher?: string; hooks: HookEntry[] }>>;
  permissions?: { deny?: string[]; [k: string]: unknown };
  [k: string]: unknown;
};

export type ClaudePlan = {
  settingsPath: string;
  settings: Settings;
  addedHook: boolean;
  addedDeny: string[];
  mcpPath: string;
  mcp: { mcpServers: Record<string, unknown>; [k: string]: unknown };
  addedMcp: boolean;
};

async function readJsonOr<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function mcpCommand(invoke: string): { command: string; args: string[] } {
  // `keepthis-mcp` ships next to `keepthis`; derive its invocation from how
  // the user runs keepthis. npx needs a shell wrapper on Windows.
  const parts = invoke.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? "keepthis";
  const mcpParts = [...parts.slice(0, -1), last.endsWith("cli.js") ? last.replace(/cli\.js$/, "mcp.js") : `${last}-mcp`];
  const [command, ...args] = mcpParts;
  if (process.platform === "win32" && command === "npx") return { command: "cmd", args: ["/c", "npx", ...args] };
  return { command: command ?? "npx", args };
}

export async function planClaudeSetup(root: string, invoke: string): Promise<ClaudePlan> {
  const settingsPath = path.join(root, ".claude", "settings.json");
  const settings = await readJsonOr<Settings>(settingsPath, {});
  const hookCommand = `${invoke} check --hook`;

  settings.hooks ??= {};
  const stop = (settings.hooks.Stop ??= []);
  const hasHook = stop.some((group) => group.hooks.some((h) => h.command.includes("check --hook")));
  if (!hasHook) stop.push({ hooks: [{ type: "command", command: hookCommand, timeout: 180 }] });

  settings.permissions ??= {};
  const deny = (settings.permissions.deny ??= []);
  const addedDeny = denyRules(invoke).filter((rule) => !deny.includes(rule));
  deny.push(...addedDeny);

  const mcpPath = path.join(root, ".mcp.json");
  const mcp = await readJsonOr<ClaudePlan["mcp"]>(mcpPath, { mcpServers: {} });
  mcp.mcpServers ??= {};
  const addedMcp = !("keepthis" in mcp.mcpServers);
  if (addedMcp) mcp.mcpServers.keepthis = mcpCommand(invoke);

  return { settingsPath, settings, addedHook: !hasHook, addedDeny, mcpPath, mcp, addedMcp };
}

export function describePlan(plan: ClaudePlan, root: string): string {
  const lines: string[] = [];
  const rel = (p: string) => path.relative(root, p) || p;
  if (plan.addedHook) lines.push(`  ${rel(plan.settingsPath)}  + Stop hook: run \`check --hook\` when the agent finishes a turn`);
  if (plan.addedDeny.length > 0) {
    lines.push(`  ${rel(plan.settingsPath)}  + deny ${plan.addedDeny.length} rules: the agent cannot edit .keepthis/ or run accept/baseline/guardrails/ignore/init`);
  }
  if (plan.addedMcp) lines.push(`  ${rel(plan.mcpPath)}  + MCP server "keepthis" (read-only tools + propose_guardrail_check)`);
  return lines.join("\n");
}
