import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { confirm, input } from "@inquirer/prompts";
import { describePlan, planClaudeSetup } from "../claude-setup";
import { parseViewport } from "../capture";
import { c } from "../format";
import { DEFAULT_CONFIG, KEEPTHIS_GITIGNORE, Store, findProjectRoot, type Config } from "../store";

export type InitOptions = {
  devServer?: string;
  viewports?: string;
  claude?: boolean;
  yes?: boolean;
  /** How hooks and MCP should invoke keepthis. Default "npx keepthis". */
  command?: string;
};

export async function runInit(opts: InitOptions): Promise<void> {
  const root = process.cwd();
  const interactive = !opts.yes && process.stdin.isTTY;
  const existing = findProjectRoot(root) === root ? await new Store(root).readConfig().catch(() => null) : null;

  const devServer =
    opts.devServer ??
    (interactive
      ? await input({ message: "Dev server URL", default: existing?.devServer ?? DEFAULT_CONFIG.devServer })
      : (existing?.devServer ?? DEFAULT_CONFIG.devServer));
  const viewportText =
    opts.viewports ??
    (interactive
      ? await input({
          message: "Viewports to guard (first = primary)",
          default: (existing?.viewports ?? DEFAULT_CONFIG.viewports).join(", "),
        })
      : (existing?.viewports ?? DEFAULT_CONFIG.viewports).join(","));
  const viewports = viewportText.split(/[,\s]+/).filter(Boolean).map((v) => parseViewport(v).label);

  const config: Config = { ...DEFAULT_CONFIG, ...existing, devServer: devServer.replace(/\/+$/, ""), viewports };
  const store = new Store(root);
  await store.writeConfig(config);
  await mkdir(store.p("baselines"), { recursive: true });
  await writeFile(store.p(".gitignore"), KEEPTHIS_GITIGNORE);
  console.log(`${c.green("✓")} .keepthis/ ready · ${config.devServer} · ${config.viewports.join(", ")}`);

  if (opts.claude === false) return;

  // AC-CLI-08: show exactly what changes in Claude Code's config, then ask.
  const invoke = opts.command ?? "npx keepthis";
  const plan = await planClaudeSetup(root, invoke);
  const summary = describePlan(plan, root);
  if (!summary) {
    console.log(`${c.green("✓")} Claude Code is already connected.`);
    return;
  }
  console.log(`\nClaude Code 연결을 위해 다음 파일을 수정합니다:\n${summary}`);
  const ok = opts.yes ? true : interactive ? await confirm({ message: "Apply these changes?", default: true }) : false;
  if (!ok) {
    console.log(c.dim("건너뛰었습니다. 나중에 `keepthis init`을 다시 실행하면 연결할 수 있습니다."));
    return;
  }
  await mkdir(path.dirname(plan.settingsPath), { recursive: true });
  await writeFile(plan.settingsPath, JSON.stringify(plan.settings, null, 2) + "\n");
  await writeFile(plan.mcpPath, JSON.stringify(plan.mcp, null, 2) + "\n");
  console.log(`${c.green("✓")} Claude Code connected. Next: open your page until it looks right, then run ${c.bold("keepthis baseline /")}`);
}
