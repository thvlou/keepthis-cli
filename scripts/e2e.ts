/**
 * End-to-end check against a real browser and the real demo page
 * (PRD NFR-09: the extension's 228 unit tests caught none of its real bugs —
 * every one surfaced only in a browser).
 *
 *   npm run build && npm run e2e
 *
 * Runs the built CLI and MCP server exactly as Claude Code would.
 */

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { observeGuardrailCandidates, type BaselineRecordV2, type CheckResult } from "../packages/core/src/index";
import { captureAll, launchBrowser, parseViewport, resolveRoute, type CaptureOk } from "../packages/cli/src/capture";
import { DEFAULT_CONFIG, Store } from "../packages/cli/src/store";
// @ts-expect-error — plain .mjs helper
import { startDemoServer } from "../examples/demo-site/server.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(repo, "packages/cli/dist/cli.js");
const MCP = path.join(repo, "packages/cli/dist/mcp.js");
const PORT = 4179;
const DEV = `http://127.0.0.1:${PORT}`;

let failures = 0;
function expect(label: string, ok: boolean, detail = ""): void {
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
}

// Async on purpose: the demo server runs in this process, and spawnSync would
// block the event loop that has to answer the CLI's browser.
function cli(cwd: string, args: string[], stdin?: string): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, env: { ...process.env, NO_COLOR: "1" } });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code: code ?? -1, out, err }));
    child.stdin.end(stdin ?? "");
  });
}

const demo = await startDemoServer({ port: PORT });
const project = await mkdtemp(path.join(os.tmpdir(), "keepthis-e2e-"));
try {
  // init (non-interactive), wired as Claude Code would call the built CLI
  const init = await cli(project, ["init", "--yes", "--dev-server", DEV, "--viewports", "1440x900,390x844", "--command", `node ${CLI}`]);
  expect("init", init.code === 0, init.err.trim());
  const settings = JSON.parse(await readFile(path.join(project, ".claude/settings.json"), "utf8"));
  expect("init installs the Stop hook", JSON.stringify(settings.hooks.Stop).includes("check --hook"));
  expect("init denies agent edits to .keepthis/", settings.permissions.deny.includes("Edit(.keepthis/**)"));
  expect("init denies agent accept", settings.permissions.deny.some((r: string) => r.endsWith("accept:*)")));

  // baseline — people only through the CLI; here we drive the same steps directly
  const store = new Store(project);
  const route = resolveRoute(DEV, "/");
  const browser = await launchBrowser();
  const captures = (await captureAll(browser, route, DEFAULT_CONFIG.viewports.map(parseViewport))) as CaptureOk[];
  await browser.close();
  expect("baseline capture", captures.every((x) => x.ok), captures.map((x) => x.viewport.label).join(","));
  const desktop = captures[0]!;
  const candidates = observeGuardrailCandidates(desktop.snapshot, { maxCandidates: 5 });
  console.log("  observed candidates:\n" + candidates.map((g) => `    · ${g.statement}  [${g.check?.kind}]`).join("\n"));
  const record: BaselineRecordV2 = {
    schemaVersion: 2,
    baselineId: "e2e00000-0000-0000-0000-000000000000",
    route,
    createdAt: new Date().toISOString(),
    surface: "cli",
    captures: captures.map((cap) => ({
      viewport: cap.viewport.label,
      screenshotPath: store.screenshotRelPath(route.routeKey, cap.viewport.label, "e2e00000"),
      snapshot: cap.snapshot,
      accessibilityFindings: cap.accessibilityFindings,
    })),
    guardrails: candidates.map((g) => ({ ...g, enabled: true, viewports: ["1440x900"] })),
  };
  await store.writeBaseline(record, new Map(captures.map((cap) => [cap.viewport.label, cap.screenshot])));

  // unchanged page
  let r = await cli(project, ["check", "--json"]);
  let results = JSON.parse(r.out) as CheckResult[];
  expect("unchanged page passes (exit 0)", r.code === 0 && results[0]?.status === "pass", `status ${results[0]?.status}`);

  // section 17.1 regression
  demo.setState("changed");
  r = await cli(project, ["check", "--json"]);
  results = JSON.parse(r.out) as CheckResult[];
  const desktopView = results[0]?.viewports.find((v) => v.viewport === "1440x900");
  const violated = desktopView?.verdicts.filter((v) => v.result === "violated") ?? [];
  expect("regression is a must violation (exit 1)", r.code === 1 && results[0]?.mustViolated === true);
  for (const v of desktopView?.verdicts ?? []) {
    console.log(`    ${v.result.padEnd(9)} ${v.statement}  ${v.evidence.map((e) => `${e.before ?? ""} → ${e.current ?? ""}`).join("; ")}`);
  }
  expect("at least one guardrail violated", violated.length > 0);
  const content = desktopView?.verdicts.find((v) => v.title.startsWith("Approved content"));
  expect(
    "section 17.1: approved content pushed off the first screen is caught",
    content?.result === "violated",
    content ? `${content.evidence[0]?.before} → ${content.evidence[0]?.current}` : "no content verdict",
  );
  const save = desktopView?.verdicts.find((v) => v.title.startsWith("Primary action"));
  expect("the unmoved Save button is not reported as moved", save?.result === "held");

  // Stop hook: block, block, then hand over (retryCap 2)
  const hookInput = JSON.stringify({ session_id: "e2e", stop_hook_active: false, hook_event_name: "Stop" });
  const h1 = JSON.parse((await cli(project, ["check", "--hook"], hookInput)).out);
  expect("hook blocks the agent on a must violation", h1.decision === "block");
  expect("hook reason carries measured numbers", typeof h1.reason === "string" && /→/.test(h1.reason));
  console.log("  --- hook reason sent to the agent ---\n" + String(h1.reason).split("\n").map((l: string) => "  | " + l).join("\n"));
  const h2 = JSON.parse((await cli(project, ["check", "--hook"], hookInput)).out);
  const h3 = JSON.parse((await cli(project, ["check", "--hook"], hookInput)).out);
  expect("hook blocks a second time", h2.decision === "block");
  expect("hook hands over after the retry cap (AC-CLI-03)", h3.decision === undefined && /Handing over/.test(h3.systemMessage));

  // report
  r = await cli(project, ["report", "/"]);
  const reportFile = path.join(project, ".keepthis/reports/127-0-0-1-4179.html");
  expect("report written", r.code === 0 && (await stat(reportFile).then(() => true, () => false)), r.err.trim());

  // people-only commands refuse a non-interactive shell (D-11)
  const before = await readFile(store.baselineFile(route.routeKey), "utf8");
  r = await cli(project, ["accept", "/"]);
  expect("accept refuses a non-interactive shell", r.code === 3 && /interactive terminal/.test(r.err), r.err.trim());
  r = await cli(project, ["guardrails", "toggle", record.guardrails[0]!.id]);
  expect("guardrail edits refuse a non-interactive shell", r.code === 3);
  expect("baseline unchanged after refused commands", before === (await readFile(store.baselineFile(route.routeKey), "utf8")));

  // still rendering → not judged, never blocks (AC-CLI-04)
  demo.setState("loading");
  r = await cli(project, ["check", "--json"]);
  results = JSON.parse(r.out) as CheckResult[];
  expect("loading page is not judged (exit 2)", r.code === 2 && results[0]?.status === "unmeasurable", results[0]?.viewports.map((v) => v.unmeasurableReason).join(" | "));
  const h4 = JSON.parse((await cli(project, ["check", "--hook"], JSON.stringify({ session_id: "e2e-2" }))).out);
  expect("hook does not block a loading page", h4.decision === undefined);

  // MCP: read-only tools + proposal queue
  demo.setState("changed");
  const client = new Client({ name: "e2e", version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [MCP], cwd: project }));
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  expect("MCP exposes the planned tools", tools.join(",") === "check,get_last_result,get_page_structure,list_guardrails,propose_guardrail_check", tools.join(","));
  const listed = await client.callTool({ name: "list_guardrails", arguments: {} });
  expect("MCP list_guardrails", JSON.stringify(listed.content).includes("MUST"));
  const checked = await client.callTool({ name: "check", arguments: { route: "/" } });
  expect("MCP check reports the violation", JSON.stringify(checked.content).includes("VIOLATED"));
  const proposed = await client.callTool({
    name: "propose_guardrail_check",
    arguments: { route: "/", statement: "Reference cards stay visible in the first screen", check: { kind: "min_visible_content", n: 6 } },
  });
  expect("MCP propose_guardrail_check queues a proposal", !proposed.isError && JSON.stringify(proposed.content).includes("waiting"));
  const bad = await client.callTool({ name: "propose_guardrail_check", arguments: { route: "/", statement: "x", check: { kind: "delete_everything" } } });
  expect("MCP rejects an invalid check", bad.isError === true);
  await client.close();
  const pending = JSON.parse(await readFile(store.proposalFile(route.routeKey), "utf8"));
  expect("proposal is pending, not active (D-11)", pending.length === 1 && before === (await readFile(store.baselineFile(route.routeKey), "utf8")));

  console.log(`\nproject: ${project}\nreport:  ${reportFile}`);
} finally {
  await demo.close();
  if (process.env.KEEP_E2E !== "1") await rm(project, { recursive: true, force: true });
}

console.log(failures === 0 ? "\nE2E PASSED" : `\nE2E FAILED (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
