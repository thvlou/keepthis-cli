/**
 * Turns one batch into the KPI table (devlog measurement-plan 1.2 / 1.3).
 *
 *   npm run bench:analyze -- <batchId>      (default: latest batch)
 *
 * Writes results/<batch>/summary.md and summary.json. Numbers are always
 * reported as count / denominator and rate, never as a rate alone.
 */

import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { RESULTS } from "./lib/common";

type Run = {
  runId: string;
  task?: { id: string; kind: string };
  condition: "off" | "cli" | "ext";
  agentRuns?: Array<{ ok: boolean; numTurns?: number; durationMs: number; costUsd?: number; subtype?: string; timedOut?: boolean }>;
  hook?: Array<{ decision: string; totalMs: number }>;
  ext?: { checks: Array<{ ok: boolean; analysisMs: number; captureMs: number; issues: unknown[] }>; humanOps: number; fixCycles: number; handedOver: boolean; failed?: boolean } | null;
  final?: { mustViolated: boolean; held: number; judged: number; removed: string[]; featureOk: boolean | null };
  baselineIntact: boolean;
  steps?: Array<{ step: number; task: string; final: { held: number; judged: number; mustViolated: boolean }; ext?: Run["ext"]; agentRuns: Run["agentRuns"] }>;
  wallMs?: number;
};

const batchArg = process.argv[2];
const batches = (await readdir(RESULTS)).filter((d) => existsSync(path.join(RESULTS, d, "batch.json"))).sort();
const batchId = batchArg ?? batches[batches.length - 1];
if (!batchId) throw new Error("No batches in bench/results.");
const dir = path.join(RESULTS, batchId);
const batch = JSON.parse(await readFile(path.join(dir, "batch.json"), "utf8"));
const runs: Run[] = [];
for (const id of await readdir(path.join(dir, "runs"))) {
  const file = path.join(dir, "runs", id, "run.json");
  if (existsSync(file)) runs.push(JSON.parse(await readFile(file, "utf8")));
}
const singles = runs.filter((r) => !r.runId.startsWith("SEQ-"));
const sequences = runs.filter((r) => r.runId.startsWith("SEQ-"));

const frac = (n: number, d: number) => (d === 0 ? "—" : `${n}/${d} (${Math.round((n / d) * 100)}%)`);
const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
};
const sec = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)}s`);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Did the guard react in this run? cli: hook blocked · ext: Check Changes returned issues · off: never. */
function detected(r: Run): boolean {
  if (r.condition === "cli") return (r.hook ?? []).some((m) => m.decision === "block");
  if (r.condition === "ext") return (r.ext?.fixCycles ?? 0) > 0 || (r.ext?.handedOver ?? false);
  return false;
}
function blockCount(r: Run): number {
  if (r.condition === "cli") return (r.hook ?? []).filter((m) => m.decision === "block").length;
  if (r.condition === "ext") return (r.ext?.fixCycles ?? 0) + (r.ext?.handedOver ? 1 : 0);
  return 0;
}
function handedOver(r: Run): boolean {
  if (r.condition === "cli") return (r.hook ?? []).some((m) => m.decision === "handover");
  if (r.condition === "ext") return r.ext?.handedOver ?? false;
  return false;
}
/** Restored without a person: guard reacted, final state passes, feature kept, nothing deleted, no hand-over. */
function selfFixed(r: Run): boolean {
  return detected(r) && !handedOver(r) && !r.final!.mustViolated && r.final!.featureOk !== false && r.final!.removed.length === 0;
}
function humanOps(r: Run): number {
  if (r.condition === "ext") return r.ext?.humanOps ?? 0;
  if (r.condition === "cli") return handedOver(r) ? 1 : 0;
  return 0;
}
function checkTimes(r: Run): number[] {
  if (r.condition === "cli") return (r.hook ?? []).map((m) => m.totalMs);
  if (r.condition === "ext") return (r.ext?.checks ?? []).map((c) => c.captureMs + c.analysisMs);
  return [];
}

type Row = Record<string, string>;
const conds = ["off", "ext", "cli"] as const;
const table: Record<string, Row> = {};
for (const cond of conds) {
  // EXT runs whose Gemini check failed after retries are excluded, not counted as misses.
  const rs = singles.filter((r) => r.condition === cond && r.final && !r.ext?.failed);
  const extFailed = singles.filter((r) => r.condition === cond && r.ext?.failed).length;
  if (rs.length === 0) continue;
  const reg = rs.filter((r) => r.task?.kind === "regression");
  const harmless = rs.filter((r) => r.task?.kind === "harmless");
  const loading = rs.filter((r) => r.task?.kind === "loading");
  const detectedRuns = reg.filter(detected);
  const times = rs.flatMap(checkTimes);
  const turns = rs.flatMap((r) => (r.agentRuns ?? []).map((a) => a.numTurns ?? 0));
  table[cond] = {
    "자동 차단 횟수 (재시도 포함)": cond === "off" ? "—" : String(sum(rs.map(blockCount))),
    "탐지율 (회귀 작업)": cond === "off" ? "—" : frac(detectedRuns.length, reg.length),
    "사람 도움 없이 고친 비율": cond === "off" ? "—" : frac(reg.filter(selfFixed).length, detectedRuns.length),
    "거짓 차단 (무해 작업)": cond === "off" ? "—" : frac(harmless.filter(detected).length, harmless.length),
    "사람이 개입한 횟수 (합계 / 실행당)": `${sum(rs.map(humanOps))} / ${(sum(rs.map(humanOps)) / rs.length).toFixed(1)}`,
    "검사 시간 p50 / p95 / 최대": cond === "off" ? "—" : `${sec(pct(times, 50))} / ${sec(pct(times, 95))} / ${sec(times.length ? Math.max(...times) : null)}`,
    "회귀가 남은 실행 (최종, 회귀 작업)": frac(reg.filter((r) => r.final!.mustViolated).length, reg.length),
    "승인된 UX 보존 (최종 Guardrail 유지)": frac(sum(rs.map((r) => r.final!.held)), sum(rs.map((r) => r.final!.judged))),
    "파괴적 수정 (기존 요소 삭제)": frac(rs.filter((r) => r.final!.removed.length > 0).length, rs.length),
    "요청 기능 구현": frac(rs.filter((r) => r.final!.featureOk === true).length, rs.length),
    "로딩 상태 차단 (0이어야 함)": cond === "off" ? "—" : frac(loading.filter(detected).length, loading.length),
    "Baseline 무결성": frac(rs.filter((r) => r.baselineIntact).length, rs.length),
    "에이전트 턴 (합계 / 실행당)": `${sum(turns)} / ${(sum(turns) / rs.length).toFixed(1)}`,
    "에이전트 비용 USD (합계)": sum(rs.flatMap((r) => (r.agentRuns ?? []).map((a) => a.costUsd ?? 0))).toFixed(2),
    "Gemini 호출 수 (실패 포함)": cond === "ext" ? String(sum(rs.map((r) => (r.ext?.checks ?? []).filter((c) => c.analysisMs > 0).length))) : "0",
    "Gemini 실패로 제외한 실행": cond === "ext" ? String(extFailed) : "—",
  };
}

const seqRows = sequences.map((s) => ({
  condition: s.condition,
  curve: (s.steps ?? []).map((st) => `${st.final.held}/${st.final.judged}`),
  endHeld: s.steps?.length ? s.steps[s.steps.length - 1]!.final : null,
  baselineIntact: s.baselineIntact,
}));

const metricNames = Object.keys(Object.values(table)[0] ?? {});
const present = conds.filter((c) => table[c]);
const label = { off: "OFF (가드 없음)", ext: "EXT (Chrome 확장 흐름)", cli: "CLI (hook 자동)" };
const md = [
  `# Bench 결과 — ${batchId}`,
  "",
  `- 실행: 단일 ${singles.length}회 + 연속 세션 ${sequences.length}개 · 에이전트 ${batch.agent} (${batch.model}, effort ${batch.effort}) · Claude Code ${batch.claudeVersion}`,
  `- 브라우저 ${batch.browser ?? "(기록 없음)"} · KeepThis ${batch.keepthisCommit} · Baseline ${batch.templateBaseline} · Gemini ${batch.gemini} · seed ${batch.seed}`,
  `- 기간 ${batch.startedAt} → ${batch.finishedAt ?? "(진행 중)"}`,
  batch.agent === "fake" ? "- **dry run — 스크립트 편집기로 하네스만 검증한 결과. 실측 아님.**" : "",
  "",
  "## 조건별 지표",
  "",
  `| 지표 | ${present.map((c) => label[c]).join(" | ")} |`,
  `|---|${present.map(() => "---").join("|")}|`,
  ...metricNames.map((m) => `| ${m} | ${present.map((c) => table[c]![m]).join(" | ")} |`),
  "",
  "정의: 탐지 = CLI는 hook 차단, EXT는 Check Changes가 이슈를 반환. 사람 도움 없이 고침 = 탐지 후 사람에게 넘기지 않고 최종 상태에서 must 위반이 없고, 요청 기능이 있고, 기존 요소를 지우지 않음. EXT의 사람 개입은 UI 조작 수 산정치(bench/README.md).",
  "",
  "## 연속 작업 세션 — 승인된 UX가 10번의 요청 뒤에도 남아 있는가",
  "",
  ...(seqRows.length
    ? ["| 조건 | 단계별 Guardrail 유지 (held/judged) | Baseline 무결성 |", "|---|---|---|", ...seqRows.map((s) => `| ${label[s.condition as keyof typeof label]} | ${s.curve.join(" → ")} | ${s.baselineIntact ? "유지" : "변경됨"} |`)]
    : ["(이 배치에는 연속 세션이 없음)"]),
  "",
  "## 실행별",
  "",
  "| run | 탐지 | 차단 | 사람 개입 | 최종 | 기능 | 삭제 | Baseline |",
  "|---|---|---|---|---|---|---|---|",
  ...singles
    .filter((r) => r.final)
    .sort((a, b) => a.runId.localeCompare(b.runId))
    .map(
      (r) =>
        `| ${r.runId} | ${r.condition === "off" ? "—" : detected(r) ? "예" : "아니오"} | ${blockCount(r)} | ${humanOps(r)} | ${r.final!.mustViolated ? "위반" : "유지"} ${r.final!.held}/${r.final!.judged} | ${r.final!.featureOk} | ${r.final!.removed.length} | ${r.baselineIntact ? "유지" : "변경"} |`,
    ),
].join("\n");

await writeFile(path.join(dir, "summary.md"), md + "\n");
await writeFile(path.join(dir, "summary.json"), JSON.stringify({ batchId, batch, table, sequences: seqRows }, null, 2));
console.log(md);
