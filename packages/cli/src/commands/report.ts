import { copyFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveRoute } from "../capture";
import { KeepThisError } from "../errors";
import { c } from "../format";
import { renderReport } from "../report/render";
import { Store, requireProjectRoot, routeSlug } from "../store";

async function exists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}

function openFile(file: string): void {
  const cmd = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", file] : [file];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
}

export async function runReport(routeArg: string | undefined, opts: { open?: boolean }): Promise<string> {
  const store = new Store(requireProjectRoot());
  const config = await store.readConfig();
  const route = resolveRoute(config.devServer, routeArg ?? "/");
  const baseline = await store.readBaseline(route.routeKey);
  if (!baseline) throw new KeepThisError("NO_BASELINE", `No baseline for ${route.routeKey}.`);
  const result = await store.readLastCheck(route.routeKey);
  if (!result) throw new KeepThisError("NO_BASELINE", `No check has run for ${route.routeKey} yet. Run \`keepthis check\` first.`);

  const fontTarget = store.p("reports", "DungGeunMo.ttf");
  if (!(await exists(fontTarget))) {
    // Bundled: dist/cli.js → ../assets. From source: src/commands → ../../assets.
    const here = path.dirname(fileURLToPath(import.meta.url));
    for (const dir of [path.join(here, "..", "assets"), path.join(here, "..", "..", "assets")]) {
      const src = path.join(dir, "DungGeunMo.ttf");
      if (await exists(src)) {
        await store.writeAtomic(fontTarget, new Uint8Array());
        await copyFile(src, fontTarget); // 7MB bitmap font: copied once, never inlined
        break;
      }
    }
  }

  const html = renderReport({
    result,
    baseline,
    fontHref: "DungGeunMo.ttf",
    currentShot: (viewport) => store.currentScreenshotRelPath(route.routeKey, viewport),
  });
  const file = store.p("reports", `${routeSlug(route.routeKey)}.html`);
  await store.writeAtomic(file, html);
  console.log(`${c.green("✓")} ${path.relative(process.cwd(), file)}`);
  if (opts.open) openFile(file);
  return file;
}

