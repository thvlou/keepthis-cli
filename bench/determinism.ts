/**
 * Determinism check (measurement plan K11 / K15): judge the SAME page state
 * N times with the CLI's code verdict and N times with the extension's Gemini
 * analysis, and report how often each gives the same answer.
 *
 *   npm run bench:determinism -- --go [--n 10]
 *
 * States: R1 regression and N1 harmless, produced by the tasks' scripted
 * edits (no agent involved, so the page is byte-identical across repeats).
 * Uses Gemini (free tier quota) but no Claude.
 */

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Store } from "../packages/cli/src/store";
import type { CheckResult } from "../packages/core/src/index";
import { CLI_JS, RESULTS, RUNS_DIR, TEMPLATE, applyEdits, copyDir, loadTasks, runCmd, startAppServer, stopProcess, waitForServer } from "./lib/common";
import { extCheck, hasGeminiKey } from "./lib/ext-check";

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}
if (!process.argv.includes("--go")) {
  console.error("Refusing to start: this uses Gemini quota. Re-run with --go.");
  process.exit(2);
}
if (!hasGeminiKey()) {
  console.error("GEMINI_API_KEY is not set.");
  process.exit(2);
}
const N = Number(arg("n", "10"));
/** --only cli | ext : run one side only (e.g. EXT after the free-tier daily quota resets). */
const ONLY = arg("only");
let extSkipped: string | null = null;
const STATES = ["R1", "N1"];

type Trial = { signature: string; ms: number; ok: boolean; error?: string };
type StateResult = { state: string; kind: string; cli: Trial[]; ext: Trial[] };

function agreement(trials: Trial[]): { modal: string; same: number; total: number; distinct: number } {
  const ok = trials.filter((t) => t.ok);
  const counts = new Map<string, number>();
  for (const t of ok) counts.set(t.signature, (counts.get(t.signature) ?? 0) + 1);
  let modal = "";
  let same = 0;
  for (const [sig, c] of counts) if (c > same) [modal, same] = [sig, c];
  return { modal, same, total: ok.length, distinct: counts.size };
}

const file = await loadTasks();
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = path.join(RESULTS, `${stamp}_determinism`);
await mkdir(outDir, { recursive: true });
const results: StateResult[] = [];

for (const id of STATES) {
  const task = file.tasks.find((t) => t.id === id)!;
  const ws = path.join(RUNS_DIR, `DET-${id}`);
  await rm(ws, { recursive: true, force: true });
  await copyDir(TEMPLATE, ws);
  const page = path.join(ws, "index.html");
  await writeFile(page, applyEdits(await readFile(page, "utf8"), task.fake ?? []));

  const server = startAppServer(ws);
  const res: StateResult = { state: id, kind: task.kind, cli: [], ext: [] };
  try {
    await waitForServer();
    // CLI: the code verdict, exactly as the hook and final check run it.
    for (let i = 0; i < (ONLY === "ext" ? 0 : N); i++) {
      const r = await runCmd(process.execPath, [CLI_JS, "check", "--json"], { cwd: ws, env: { KEEPTHIS_METRICS: "0", NO_COLOR: "1" } });
      try {
        const parsed = JSON.parse(r.stdout) as CheckResult[];
        const sig = parsed
          .flatMap((x) => x.viewports.flatMap((v) => v.verdicts.map((d) => `${v.viewport}:${d.guardrailId}=${d.result}`)))
          .sort()
          .join("|");
        res.cli.push({ signature: sig, ms: r.ms, ok: true });
      } catch {
        res.cli.push({ signature: "", ms: r.ms, ok: false, error: (r.stderr || r.stdout).slice(0, 200) });
      }
      console.log(`${id} cli ${i + 1}/${N} ${r.ms}ms`);
    }
    // EXT: the extension's Gemini analysis on the same state.
    const store = new Store(ws);
    const record = (await store.listBaselines())[0]!;
    const cap = record.captures.find((c) => c.viewport === "1440x900")!;
    const shot = await readFile(store.p(cap.screenshotPath));
    // One probe first: if the free-tier daily quota is gone, every repeat would
    // burn 6 minutes of retries for nothing. Record the skip instead.
    if (ONLY !== "cli" && !extSkipped) {
      const probe = await extCheck(record, shot);
      if (!probe.ok && /RATE_LIMITED/.test(probe.error ?? "")) extSkipped = `Gemini quota exhausted at ${new Date().toISOString()} (${probe.error})`;
      else if (probe.ok) res.ext.push({ signature: `${probe.status}:${probe.issues.map((x) => x.guardrailId ?? "none").sort().join(",") || "no-issues"}`, ms: probe.captureMs + probe.analysisMs, ok: true });
    }
    for (let i = res.ext.length; i < (ONLY === "cli" || extSkipped ? 0 : N); i++) {
      let c = await extCheck(record, shot);
      for (const wait of [30_000, 90_000, 240_000]) {
        if (c.ok) break;
        await new Promise((r) => setTimeout(r, wait));
        c = await extCheck(record, shot);
      }
      const sig = c.ok ? `${c.status}:${c.issues.map((x) => x.guardrailId ?? "none").sort().join(",") || "no-issues"}` : "";
      res.ext.push({ signature: sig, ms: c.captureMs + c.analysisMs, ok: c.ok, error: c.error });
      console.log(`${id} ext ${i + 1}/${N} ${c.ok ? sig : "FAILED " + c.error}`);
    }
  } finally {
    stopProcess(server);
  }
  results.push(res);
}

const rows = results.map((r) => ({ state: r.state, kind: r.kind, cli: agreement(r.cli), ext: agreement(r.ext), extFailed: r.ext.filter((t) => !t.ok).length }));
const md = [
  `# Determinism — ${stamp}`,
  "",
  `같은 화면 상태를 ${N}번씩 판정. CLI = 코드 판정(\`keepthis check\`), EXT = 확장의 Gemini 분석(가드레일별 이슈 집합).`,
  "",
  "| 상태 | 종류 | CLI 같은 답 | CLI 서로 다른 답 수 | EXT 같은 답 | EXT 서로 다른 답 수 | EXT 실패(제외) |",
  "|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.state} | ${r.kind} | ${r.cli.same}/${r.cli.total} | ${r.cli.distinct} | ${r.ext.same}/${r.ext.total} | ${r.ext.distinct} | ${r.extFailed} |`),
  "",
  extSkipped ? `EXT 건너뜀: ${extSkipped}` : "",
  "EXT 답 목록:",
  ...results.map((r) => `- ${r.state}: ${r.ext.map((t) => (t.ok ? t.signature : "FAILED")).join(" · ")}`),
].join("\n");
await writeFile(path.join(outDir, "determinism.json"), JSON.stringify({ stamp, n: N, only: ONLY ?? "both", extSkipped, results, rows }, null, 2));
await writeFile(path.join(outDir, "summary.md"), md + "\n");
console.log(md);

process.exit(0);
