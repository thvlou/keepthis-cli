import { readFile } from "node:fs/promises";
import path from "node:path";
import { launchBrowser } from "../capture";
import { c } from "../format";
import { Store, findProjectRoot } from "../store";

type Line = { ok: boolean | "warn"; label: string; detail: string };

export async function runDoctor(): Promise<number> {
  const lines: Line[] = [];
  const root = findProjectRoot();
  lines.push({ ok: root !== null, label: "Project", detail: root ? root : "no .keepthis/ — run `keepthis init`" });

  if (root) {
    const store = new Store(root);
    const config = await store.readConfig();
    const reachable = await fetch(config.devServer, { signal: AbortSignal.timeout(3000) }).then(
      (r) => r.status < 500,
      () => false,
    );
    lines.push({ ok: reachable, label: "Dev server", detail: `${config.devServer}${reachable ? "" : " — not reachable"}` });
    const baselines = await store.listBaselines();
    lines.push({
      ok: baselines.length > 0 ? true : "warn",
      label: "Baselines",
      detail: baselines.length > 0 ? baselines.map((b) => b.route.routeKey).join(", ") : "none yet — run `keepthis baseline /`",
    });

    const settings = await readFile(path.join(root, ".claude", "settings.json"), "utf8").catch(() => "");
    lines.push({
      ok: settings.includes("check --hook") ? true : "warn",
      label: "Claude Code hook",
      detail: settings.includes("check --hook") ? "Stop hook installed" : "not installed — `keepthis init` to connect",
    });
    lines.push({
      ok: settings.includes("Edit(.keepthis/**)") ? true : "warn",
      label: "Agent permissions",
      detail: settings.includes("Edit(.keepthis/**)") ? "baseline is protected from the agent" : "deny rules missing",
    });
    const mcp = await readFile(path.join(root, ".mcp.json"), "utf8").catch(() => "");
    lines.push({ ok: mcp.includes("keepthis") ? true : "warn", label: "MCP server", detail: mcp.includes("keepthis") ? "configured" : "not configured" });
  }

  try {
    const browser = await launchBrowser();
    lines.push({ ok: true, label: "Browser", detail: `${browser.browserType().name()} ${browser.version()}` });
    await browser.close();
  } catch (err) {
    lines.push({ ok: false, label: "Browser", detail: (err as Error).message });
  }

  for (const line of lines) {
    const mark = line.ok === true ? c.green("✓") : line.ok === "warn" ? c.yellow("!") : c.red("✗");
    console.log(`${mark} ${line.label.padEnd(18)} ${line.detail}`);
  }
  return lines.some((l) => l.ok === false) ? 3 : 0;
}
