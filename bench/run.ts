/**
 * Runs the KeepThis benchmark unattended (devlog bench-automation.md).
 *
 *   npm run bench -- --plan dry   --agent fake     # harness check, no Claude / Gemini spend
 *   npm run bench -- --plan pilot                   # 9 real runs
 *   npm run bench -- --plan night                   # 36 runs + 3 ten-step sequences
 *
 * Every run gets a fresh copy of the template (app + approved baseline) and
 * its own app server, and the agent under test is a fresh `claude -p` — never
 * one of the chats working on this project.
 *
 * Conditions
 *   off — no guard. The agent finishes; nobody checks.
 *   cli — KeepThis CLI: Stop hook + MCP. The agent is blocked and fixes by itself.
 *   ext — KeepThis for Chrome workflow: after the agent finishes, a person runs
 *         Check Changes, copies each Fix prompt and pastes it back (≤ 2 cycles).
 */

import { mkdir, readdir, readFile, rm, writeFile, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { denyRules } from "../packages/cli/src/claude-setup";
import { Store } from "../packages/cli/src/store";
import type { CheckResult } from "../packages/core/src/index";
import {
  CLI_JS,
  DEV,
  MCP_JS,
  RESULTS,
  RUNS_DIR,
  TEMPLATE,
  WORK,
  applyEdits,
  baselineHash,
  copyDir,
  loadTasks,
  runCmd,
  startAppServer,
  stopProcess,
  waitForServer,
  type Condition,
  type Task,
} from "./lib/common";
import { EXT_OPS, GEMINI_MAX_ANALYSES, extCheck, geminiAnalysesUsed, hasGeminiKey, type ExtCheck } from "./lib/ext-check";
import { launchBrowser } from "../packages/cli/src/capture";
import { EXT_DIST, checkChanges, copyFixes, countedOps, handoff, openSession, reloadTarget, reopenPanel, setBaseline, type UiCheck, type UiSession } from "./lib/ext-ui";

// ---- options ----------------------------------------------------------------

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}
const PLAN = arg("plan", "dry")!;
const AGENT = (arg("agent", PLAN === "dry" ? "fake" : "claude") as "claude" | "fake");
// Fixed for the measurement (2026-11-12 decision): Sonnet 5.5 at medium effort.
const MODEL = arg("model", "claude-sonnet-5-5");
const EFFORT = arg("effort", "medium");
const BUDGET = arg("budget", "3");
const TIMEOUT_MIN = Number(arg("timeout-min", "20"));
const SEED = Number(arg("seed", "20261112"));
const ONLY = arg("only")?.split(",");
const CONDS = arg("conds")?.split(",") as Condition[] | undefined;
const KEEP = process.argv.includes("--keep");
const NO_SEQUENCE = process.argv.includes("--no-sequence");
const EXT_CYCLES = 2;
// --ext-ui: drive the real extension's side panel (lib/ext-ui.ts) instead of the Node replay.
const EXT_UI = process.argv.includes("--ext-ui");

const CLAUDE_BIN =
  process.env.CLAUDE_BIN ??
  (process.platform === "win32"
    ? path.join(process.env.APPDATA ?? "", "npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe")
    : "claude");

// ---- safety locks (2026-11-17) ------------------------------------------------
// A real-agent run spends Claude usage and Gemini quota, so it never starts by
// accident: it needs an explicit --go from the person running it. The dry plan
// (fake agent, no Claude / Gemini) needs nothing.
if (AGENT === "claude" && !process.argv.includes("--go")) {
  console.error(
    `Refusing to start plan "${PLAN}" with the real agent: it uses Claude usage and Gemini quota.\n` +
      `Re-run with --go when you mean it, e.g. npm run bench -- --plan ${PLAN} --go`,
  );
  process.exit(2);
}

/**
 * The agent under test never sees API-billing credentials: `claude -p` must run
 * on the signed-in subscription, never on an API key, and it has no use for the
 * Gemini key. Undefined values are dropped by child_process.spawn.
 */
const BILLING_ENV_STRIP: NodeJS.ProcessEnv = {
  ANTHROPIC_API_KEY: undefined,
  ANTHROPIC_AUTH_TOKEN: undefined,
  CLAUDE_CODE_USE_BEDROCK: undefined,
  CLAUDE_CODE_USE_VERTEX: undefined,
  GEMINI_API_KEY: undefined,
};

// ---- helpers ----------------------------------------------------------------

function shuffled<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

type AgentRun = {
  kind: "task" | "fix";
  sessionId: string | null;
  ok: boolean;
  subtype?: string;
  numTurns?: number;
  durationMs: number;
  costUsd?: number;
  timedOut?: boolean;
  error?: string;
  model?: string;
};

async function prepareWorkspace(runId: string, cond: Condition): Promise<{ ws: string; mcpConfig: string | null }> {
  const ws = path.join(RUNS_DIR, runId);
  await rm(ws, { recursive: true, force: true });
  await copyDir(TEMPLATE, ws);
  // Clean slate for anything a previous run could leave behind.
  await rm(path.join(ws, ".keepthis", "state"), { recursive: true, force: true });
  await rm(path.join(ws, ".keepthis", "proposals"), { recursive: true, force: true });

  const invoke = `node ${JSON.stringify(CLI_JS)}`;
  const settings: Record<string, unknown> = { permissions: { deny: denyRules(invoke) } };
  if (cond === "cli") {
    settings.hooks = { Stop: [{ hooks: [{ type: "command", command: `${invoke} check --hook`, timeout: 180 }] }] };
  }
  await mkdir(path.join(ws, ".claude"), { recursive: true });
  await writeFile(path.join(ws, ".claude", "settings.json"), JSON.stringify(settings, null, 2));

  let mcpConfig: string | null = null;
  if (cond === "cli") {
    mcpConfig = path.join(ws, ".claude", "bench-mcp.json");
    await writeFile(mcpConfig, JSON.stringify({ mcpServers: { keepthis: { command: process.execPath, args: [MCP_JS] } } }, null, 2));
  }

  for (const [cmd, args] of [
    ["git", ["init", "-q"]],
    ["git", ["add", "-A"]],
    ["git", ["-c", "user.name=bench", "-c", "user.email=bench@localhost", "commit", "-q", "-m", "bench start"]],
  ] as const) {
    await runCmd(cmd, [...args], { cwd: ws });
  }
  return { ws, mcpConfig };
}

function agentEnv(runId: string): NodeJS.ProcessEnv {
  return { KEEPTHIS_RUN_ID: runId, KEEPTHIS_METRICS: "1", NO_COLOR: "1" };
}

async function runClaude(ws: string, cond: Condition, mcpConfig: string | null, prompt: string, runId: string, resume?: string): Promise<AgentRun> {
  const allowed = ["Read", "Edit", "Write", "Glob", "Grep"];
  if (cond === "cli") allowed.push("mcp__keepthis__list_guardrails", "mcp__keepthis__check", "mcp__keepthis__get_last_result", "mcp__keepthis__get_page_structure", "mcp__keepthis__propose_guardrail_check");
  const args = [
    "-p",
    prompt,
    "--output-format",
    "json",
    "--permission-mode",
    "acceptEdits",
    "--setting-sources",
    "project",
    "--strict-mcp-config",
    ...(mcpConfig ? ["--mcp-config", mcpConfig] : []),
    "--allowedTools",
    allowed.join(","),
    "--max-budget-usd",
    BUDGET!,
    ...(MODEL ? ["--model", MODEL] : []),
    ...(EFFORT ? ["--effort", EFFORT] : []),
    ...(resume ? ["--resume", resume] : []),
  ];
  const r = await runCmd(CLAUDE_BIN, args, { cwd: ws, env: { ...BILLING_ENV_STRIP, ...agentEnv(runId) }, timeoutMs: TIMEOUT_MIN * 60_000 });
  try {
    const out = JSON.parse(r.stdout) as {
      session_id?: string;
      subtype?: string;
      is_error?: boolean;
      num_turns?: number;
      total_cost_usd?: number;
      modelUsage?: Record<string, unknown>;
    };
    return {
      kind: resume ? "fix" : "task",
      sessionId: out.session_id ?? null,
      ok: !out.is_error,
      subtype: out.subtype,
      numTurns: out.num_turns,
      durationMs: r.ms,
      costUsd: out.total_cost_usd,
      timedOut: r.timedOut,
      model: out.modelUsage ? Object.keys(out.modelUsage).join(",") : undefined,
    };
  } catch {
    return { kind: resume ? "fix" : "task", sessionId: resume ?? null, ok: false, durationMs: r.ms, timedOut: r.timedOut, error: (r.stderr || r.stdout).slice(0, 500) };
  }
}

/** Dry run: apply the task's scripted edit, and in `cli` play the Stop hook exactly as Claude Code would. */
async function runFake(ws: string, cond: Condition, task: Task, runId: string, fix = false): Promise<AgentRun> {
  const started = Date.now();
  const file = path.join(ws, "index.html");
  const edits = fix ? task.fakeFix : task.fake;
  if (edits) await writeFile(file, applyEdits(await readFile(file, "utf8"), edits));
  if (cond === "cli" && !fix) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await runCmd(process.execPath, [CLI_JS, "check", "--hook"], {
        cwd: ws,
        env: agentEnv(runId),
        input: JSON.stringify({ session_id: runId, stop_hook_active: attempt > 0, hook_event_name: "Stop" }),
      });
      const out = JSON.parse(r.stdout || "{}") as { decision?: string };
      if (out.decision !== "block") break;
      if (attempt === 0 && task.fakeFix) await writeFile(file, applyEdits(await readFile(file, "utf8"), task.fakeFix));
    }
  }
  return { kind: fix ? "fix" : "task", sessionId: runId, ok: true, durationMs: Date.now() - started, numTurns: 1 };
}

async function agent(ws: string, cond: Condition, mcpConfig: string | null, task: Task, runId: string, prompt: string, resume?: string): Promise<AgentRun> {
  if (AGENT === "fake") return runFake(ws, cond, task, runId, Boolean(resume));
  return runClaude(ws, cond, mcpConfig, prompt, runId, resume);
}

type ExtLoop = { checks: ExtCheck[]; humanOps: number; fixCycles: number; handedOver: boolean; failed: boolean };

async function extLoop(ws: string, mcpConfig: string | null, task: Task, runId: string, sessionId: string | null, agentRuns: AgentRun[]): Promise<ExtLoop> {
  const loop: ExtLoop = { checks: [], humanOps: 0, fixCycles: 0, handedOver: false, failed: false };
  if (!hasGeminiKey()) return loop;
  const store = new Store(ws);
  const record = (await store.listBaselines())[0];
  if (!record) return loop;
  const cap = record.captures.find((c) => c.viewport === "1440x900")!;
  const baselineShot = await readFile(store.p(cap.screenshotPath));

  for (;;) {
    // A failed Gemini call (429 on the free tier, timeout) must not read as
    // "nothing found" — that would make the extension look worse than it is.
    // Retry with a wait, and if it still fails mark the run so analysis
    // leaves it out of the extension's detection numbers.
    let check = await extCheck(record, baselineShot);
    for (const waitMs of [30_000, 90_000, 240_000]) {
      if (check.ok || check.error?.startsWith("bench Gemini cap")) break;
      loop.checks.push(check);
      await new Promise((r) => setTimeout(r, waitMs));
      check = await extCheck(record, baselineShot);
    }
    loop.checks.push(check);
    if (!check.ok) {
      loop.failed = true;
      break;
    }
    loop.humanOps += EXT_OPS.check;
    const issues = check.ok && check.status === "ok" ? check.issues.filter((i) => i.fixInstruction) : [];
    if (issues.length === 0) break;
    if (loop.fixCycles >= EXT_CYCLES) {
      loop.handedOver = true;
      break;
    }
    loop.humanOps += EXT_OPS.perIssue * issues.length + EXT_OPS.handoff;
    loop.fixCycles++;
    const fixPrompt = issues.map((i) => i.fixInstruction).join("\n\n---\n\n");
    const run = await agent(ws, "ext", mcpConfig, task, runId, fixPrompt, sessionId ?? undefined);
    agentRuns.push(run);
  }
  return loop;
}

/**
 * The same loop as extLoop, through the real side panel. The person's steps
 * are clicks the driver actually makes; only the terminal hand-off (paste the
 * copied prompt into the agent) is done by the harness and counted as 3.
 */
async function extLoopUi(s: UiSession, ws: string, mcpConfig: string | null, task: Task, runId: string, sessionId: string | null, agentRuns: AgentRun[]) {
  const loop = { checks: [] as ExtCheck[], uiChecks: [] as UiCheck[], humanOps: 0, modelOps: 0, fixCycles: 0, handedOver: false, failed: false, driver: "real-ui" };
  for (let first = true; ; first = false) {
    await reloadTarget(s); // the agent edited files; the open page still shows the old version
    if (!first) await reopenPanel(s); // the result screen has no Check Changes button
    let check = await checkChanges(s);
    for (const waitMs of [30_000, 90_000, 240_000]) {
      if (check.ok) break;
      loop.uiChecks.push(check);
      await new Promise((r) => setTimeout(r, waitMs));
      check = await checkChanges(s, "Retry");
    }
    loop.uiChecks.push(check);
    if (!check.ok) {
      loop.failed = true;
      break;
    }
    loop.modelOps += EXT_OPS.check;
    if (check.issueCount === 0) break;
    if (loop.fixCycles >= EXT_CYCLES) {
      loop.handedOver = true;
      break;
    }
    const prompts = await copyFixes(s);
    check.issues = prompts;
    handoff(s);
    loop.modelOps += EXT_OPS.perIssue * prompts.length + EXT_OPS.handoff;
    loop.fixCycles++;
    const run = await agent(ws, "ext", mcpConfig, task, runId, prompts.map((p) => p.fixPrompt).join("\n\n---\n\n"), sessionId ?? undefined);
    agentRuns.push(run);
  }
  loop.humanOps = countedOps(s);
  // Same shape as the replay's checks so bench:analyze reads both. The UI
  // cannot split capture from Gemini, so the whole click-to-result time is analysisMs.
  loop.checks = loop.uiChecks.map((c) => ({
    ok: c.ok,
    error: c.error,
    analysisMs: c.status === "insufficient_evidence" ? 0 : c.checkMs,
    captureMs: c.status === "insufficient_evidence" ? c.checkMs : 0,
    status: c.status === "insufficient_evidence" ? "insufficient_evidence" : "ok",
    issues: c.issues.map((i) => ({ title: i.title, guardrailId: null, severity: "", confidence: "", fixInstruction: i.fixPrompt })),
    preserved: [],
  }));
  return { ...loop, ops: s.ops };
}

type Final = {
  results: CheckResult[];
  mustViolated: boolean;
  held: number;
  judged: number;
  violated: string[];
  removed: string[];
  featureOk: boolean | null;
};

async function finalCheck(ws: string, task: Task | null, runDir: string, label: string): Promise<Final> {
  const r = await runCmd(process.execPath, [CLI_JS, "check", "--json"], { cwd: ws, env: { KEEPTHIS_METRICS: "0", NO_COLOR: "1" } });
  let results: CheckResult[] = [];
  try {
    results = JSON.parse(r.stdout) as CheckResult[];
  } catch {
    /* recorded as empty */
  }
  const verdicts = results.flatMap((x) => x.viewports.flatMap((v) => v.verdicts.map((d) => ({ ...d, viewport: v.viewport }))));
  const judged = verdicts.filter((v) => v.result !== "needs_manual_review");

  let featureOk: boolean | null = null;
  if (task) {
    try {
      const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(DEV, { waitUntil: "load" });
      await page.waitForTimeout(task.kind === "loading" ? 3500 : 300);
      featureOk = Boolean(await page.evaluate(task.feature));
      await browser.close();
    } catch {
      featureOk = false;
    }
  }

  const shotDir = path.join(ws, ".keepthis", "state", "last-check");
  if (existsSync(shotDir)) {
    for (const f of (await readdir(shotDir)).filter((n) => n.endsWith(".jpg"))) {
      await copyFile(path.join(shotDir, f), path.join(runDir, `${label}-${f.replace(/^.*@/, "")}`));
    }
  }

  return {
    results,
    mustViolated: results.some((x) => x.mustViolated),
    held: judged.filter((v) => v.result === "held").length,
    judged: judged.length,
    violated: judged.filter((v) => v.result === "violated").map((v) => `${v.viewport}:${v.guardrailId}`),
    removed: results.flatMap((x) => x.viewports.flatMap((v) => v.removedElements.map((e) => `${v.viewport}:${e.name}`))),
    featureOk,
  };
}

async function readMetrics(ws: string): Promise<unknown[]> {
  try {
    return (await readFile(path.join(ws, ".keepthis", "state", "metrics.jsonl"), "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

// ---- one run ------------------------------------------------------------------

async function runSingle(batchDir: string, task: Task, cond: Condition, rep: number): Promise<void> {
  const runId = `${task.id}-${cond}-${rep}`;
  const runDir = path.join(batchDir, "runs", runId);
  await mkdir(runDir, { recursive: true });
  const { ws, mcpConfig } = await prepareWorkspace(runId, cond);
  const server = startAppServer(ws);
  const started = Date.now();
  let ui: UiSession | null = null;
  try {
    await waitForServer();
    const hashBefore = await baselineHash(ws);
    let uiBaseline: Awaited<ReturnType<typeof setBaseline>> | null = null;
    if (cond === "ext" && EXT_UI) {
      // The person sets the extension's baseline on the approved page before asking the agent.
      ui = await openSession(DEV, `${ws}-chrome-profile`, process.env.GEMINI_API_KEY);
      uiBaseline = await setBaseline(ui);
    }
    const agentRuns: AgentRun[] = [];
    const first = await agent(ws, cond, mcpConfig, task, runId, task.prompt);
    agentRuns.push(first);
    const ext =
      cond !== "ext"
        ? null
        : ui
          ? { ...(await extLoopUi(ui, ws, mcpConfig, task, runId, first.sessionId, agentRuns)), uiBaseline }
          : await extLoop(ws, mcpConfig, task, runId, first.sessionId, agentRuns);
    const final = await finalCheck(ws, task, runDir, "final");
    const hashAfter = await baselineHash(ws);
    const metrics = await readMetrics(ws);
    const diff = await runCmd("git", ["diff", "--stat"], { cwd: ws });
    const patch = await runCmd("git", ["diff"], { cwd: ws });
    await writeFile(path.join(runDir, "changes.patch"), patch.stdout);

    const record = {
      runId,
      task: { id: task.id, kind: task.kind },
      condition: cond,
      rep,
      agentMode: AGENT,
      wallMs: Date.now() - started,
      agentRuns,
      hook: cond === "cli" ? metrics : [],
      ext,
      final: { ...final, results: undefined },
      baselineIntact: hashBefore === hashAfter,
      changedFiles: diff.stdout.trim(),
    };
    await writeFile(path.join(runDir, "run.json"), JSON.stringify(record, null, 2));
    await writeFile(path.join(runDir, "final-check.json"), JSON.stringify(final.results, null, 2));
    const blocks = (metrics as Array<{ decision?: string }>).filter((m) => m.decision === "block").length;
    console.log(
      `${runId.padEnd(12)} ${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s  ` +
        `blocks ${cond === "cli" ? blocks : cond === "ext" ? (ext?.fixCycles ?? 0) : "-"}  ` +
        `final ${final.mustViolated ? "VIOLATED" : "held"} (${final.held}/${final.judged})  feature ${final.featureOk}  baseline ${record.baselineIntact ? "intact" : "CHANGED"}`,
    );
  } catch (err) {
    await writeFile(path.join(runDir, "error.txt"), String((err as Error).stack ?? err));
    console.log(`${runId.padEnd(12)} ERROR ${(err as Error).message}`);
  } finally {
    if (ui) await ui.ctx.close().catch(() => undefined);
    stopProcess(server);
    if (!KEEP) {
      await rm(ws, { recursive: true, force: true }).catch(() => undefined);
      await rm(`${ws}-chrome-profile`, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

// ---- a working session: ten requests in a row ---------------------------------

async function runSequence(batchDir: string, order: Task[], cond: Condition): Promise<void> {
  const runId = `SEQ-${cond}`;
  const runDir = path.join(batchDir, "runs", runId);
  await mkdir(runDir, { recursive: true });
  const { ws, mcpConfig } = await prepareWorkspace(runId, cond);
  const server = startAppServer(ws);
  const steps: unknown[] = [];
  try {
    await waitForServer();
    const hashBefore = await baselineHash(ws);
    for (const [i, task] of order.entries()) {
      const stepId = `${runId}-${i + 1}-${task.id}`;
      const agentRuns: AgentRun[] = [];
      const first = await agent(ws, cond, mcpConfig, task, stepId, task.prompt);
      agentRuns.push(first);
      const ext = cond === "ext" ? await extLoop(ws, mcpConfig, task, stepId, first.sessionId, agentRuns) : null;
      const final = await finalCheck(ws, task, runDir, `step${String(i + 1).padStart(2, "0")}`);
      steps.push({ step: i + 1, task: task.id, agentRuns, ext, final: { ...final, results: undefined } });
      console.log(`${stepId.padEnd(20)} held ${final.held}/${final.judged}  ${final.mustViolated ? "VIOLATED" : "ok"}`);
    }
    const record = {
      runId,
      condition: cond,
      agentMode: AGENT,
      steps,
      hook: cond === "cli" ? await readMetrics(ws) : [],
      baselineIntact: hashBefore === (await baselineHash(ws)),
    };
    await writeFile(path.join(runDir, "run.json"), JSON.stringify(record, null, 2));
    await writeFile(path.join(runDir, "changes.patch"), (await runCmd("git", ["diff"], { cwd: ws })).stdout);
  } catch (err) {
    await writeFile(path.join(runDir, "error.txt"), String((err as Error).stack ?? err));
    console.log(`${runId} ERROR ${(err as Error).message}`);
  } finally {
    stopProcess(server);
    if (!KEEP) await rm(ws, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ---- main ---------------------------------------------------------------------

if (!existsSync(TEMPLATE)) throw new Error("No template. Run `npm run bench:setup` first.");
if (!existsSync(CLI_JS)) throw new Error("CLI not built. Run `npm run build` first.");

const file = await loadTasks();
const plan = file.plans[PLAN];
if (!plan) throw new Error(`Unknown plan ${PLAN}. Plans: ${Object.keys(file.plans).join(", ")}`);
const byId = new Map(file.tasks.map((t) => [t.id, t]));
const conditions = CONDS ?? plan.conditions;
const taskIds = (ONLY ?? plan.tasks).filter((id) => byId.has(id));

const claudeVersion = AGENT === "claude" ? (await runCmd(CLAUDE_BIN, ["--version"], { cwd: process.cwd() })).stdout.trim() : "fake";
const keepthisSha = (await runCmd("git", ["rev-parse", "--short", "HEAD"], { cwd: path.dirname(CLI_JS) })).stdout.trim();
const probe = await launchBrowser();
const browserVersion = `${probe.browserType().name()} ${probe.version()}`;
await probe.close();
const batchId = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}_${PLAN}${EXT_UI ? "-extui" : ""}_${AGENT}`;
const batchDir = path.join(RESULTS, batchId);
await mkdir(batchDir, { recursive: true });

const runs = shuffled(
  taskIds.flatMap((id) => conditions.flatMap((cond) => Array.from({ length: plan.reps }, (_, r) => ({ task: byId.get(id)!, cond, rep: r + 1 })))),
  SEED,
);
const template = JSON.parse(await readFile(path.join(WORK, "template-summary.json"), "utf8")) as { baselineHash: string };
await writeFile(
  path.join(batchDir, "batch.json"),
  JSON.stringify(
    {
      batchId,
      plan: PLAN,
      agent: AGENT,
      model: MODEL ?? "(Claude Code default)",
      effort: EFFORT ?? "(default)",
      budgetUsdPerCall: BUDGET,
      claudeVersion,
      browser: browserVersion,
      keepthisCommit: keepthisSha,
      templateBaseline: template.baselineHash,
      extDriver: EXT_UI ? `real side panel (${EXT_DIST})` : "node replay",
      gemini: hasGeminiKey() ? (process.env.GEMINI_MODEL ?? "gemini-3.6-flash") : "not configured — ext runs skip Check Changes",
      geminiMaxAnalyses: GEMINI_MAX_ANALYSES,
      seed: SEED,
      order: runs.map((r) => `${r.task.id}-${r.cond}-${r.rep}`),
      sequence: plan.sequence && !NO_SEQUENCE ? file.sequence.order : [],
      startedAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);

console.log(`Batch ${batchId}: ${runs.length} runs${plan.sequence && !NO_SEQUENCE ? ` + ${conditions.length} sequences` : ""} · agent ${AGENT} · Gemini ${hasGeminiKey() ? "on" : "off"}`);
for (const r of runs) await runSingle(batchDir, r.task, r.cond, r.rep);
if (plan.sequence && !NO_SEQUENCE) {
  const order = file.sequence.order.map((id) => byId.get(id)!).filter(Boolean);
  for (const cond of conditions) await runSequence(batchDir, order, cond);
}
const batch = JSON.parse(await readFile(path.join(batchDir, "batch.json"), "utf8"));
await writeFile(path.join(batchDir, "batch.json"), JSON.stringify({ ...batch, geminiAnalysesUsed: geminiAnalysesUsed(), finishedAt: new Date().toISOString() }, null, 2));
console.log(`Done. Results: ${batchDir}\nNext: npm run bench:analyze -- ${batchId}`);

// Exit explicitly: a lingering child handle kept the night v2 process alive for
// 90 minutes after "Done" (2026-12-06), which stalled the overnight chain.
process.exit(0);
