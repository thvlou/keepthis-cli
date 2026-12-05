/**
 * The EXT condition: KeepThis for Chrome's Check Changes, replayed.
 *
 * Same inputs as the extension: one viewport (the window the person has
 * open — the extension cannot see other sizes), the baseline screenshot, the
 * current screenshot, the code-measured diff and the user's guardrail
 * statements, sent to Gemini with the extension's own prompt and schema
 * (bench/ext, copied unchanged). The Fix prompt the person would copy is the
 * issue's fixInstruction, exactly as the side panel shows it.
 */

import { computeLocalDiff, type AiAnalysis, type BaselineRecordV2 } from "../../packages/core/src/index";
import { capturePage, launchBrowser, parseViewport } from "../../packages/cli/src/capture";
import { analyzeChanges } from "../ext/gemini-client";

export const EXT_VIEWPORT = "1440x900";

/** UI operations per Check Changes cycle, counted from the real side panel (bench/README.md). */
export const EXT_OPS = {
  check: 1, // click Check Changes
  perIssue: 2, // open Fix, click Copy prompt
  handoff: 3, // switch to the terminal, paste + send, switch back to the browser
};

export type ExtCheck = {
  ok: boolean;
  error?: string;
  analysisMs: number;
  captureMs: number;
  status?: AiAnalysis["analysisStatus"];
  issues: Array<{ title: string; guardrailId: string | null; severity: string; confidence: string; fixInstruction: string }>;
  preserved: string[];
};

function toDataUrl(bytes: Uint8Array): string {
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;
}

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

/**
 * Hard cap on Gemini analyses per batch process — a backstop in case the key's
 * project ever has billing on. A normal night run needs well under this; past
 * it, ext checks fail and those runs are excluded (never counted as misses).
 */
export const GEMINI_MAX_ANALYSES = Number(process.env.BENCH_GEMINI_MAX ?? 200);
let geminiAnalyses = 0;
export function geminiAnalysesUsed(): number {
  return geminiAnalyses;
}

export async function extCheck(record: BaselineRecordV2, baselineScreenshot: Uint8Array): Promise<ExtCheck> {
  const capture = record.captures.find((c) => c.viewport === EXT_VIEWPORT);
  if (!capture) return { ok: false, error: "no desktop capture in baseline", analysisMs: 0, captureMs: 0, issues: [], preserved: [] };

  const capStarted = Date.now();
  const browser = await launchBrowser();
  const outcome = await capturePage(browser, record.route, parseViewport(EXT_VIEWPORT));
  await browser.close();
  const captureMs = Date.now() - capStarted;
  if (!outcome.ok) {
    // A page that is still loading is the extension's PAGE_NOT_READY state:
    // the side panel shows "Intent evaluation unavailable", sends nothing to
    // Gemini and offers no Fix. That is a completed check with no issues,
    // not a failure (pilot 2026-12-06: S1 was wrongly excluded and retried).
    if ("code" in outcome && outcome.code === "PAGE_NOT_READY") {
      return { ok: true, status: "insufficient_evidence", analysisMs: 0, captureMs, issues: [], preserved: [] };
    }
    return { ok: false, error: outcome.reason, analysisMs: 0, captureMs, issues: [], preserved: [] };
  }

  // The extension's guardrails are the user's sentences; it has no code checks.
  const guardrails = record.guardrails
    .filter((g) => !g.viewports || g.viewports.includes(EXT_VIEWPORT))
    .map(({ check: _check, viewports: _viewports, ...rest }) => rest);

  if (geminiAnalyses >= GEMINI_MAX_ANALYSES) {
    return { ok: false, error: `bench Gemini cap reached (${GEMINI_MAX_ANALYSES} analyses)`, analysisMs: 0, captureMs, issues: [], preserved: [] };
  }
  geminiAnalyses++;

  const started = Date.now();
  const result = await analyzeChanges({
    analysisMode: guardrails.some((g) => g.enabled) ? "intent_check" : "change_summary",
    guardrails,
    diff: computeLocalDiff(capture.snapshot, outcome.snapshot),
    baselineScreenshot: { mimeType: "image/jpeg", dataUrl: toDataUrl(baselineScreenshot) },
    currentScreenshot: { mimeType: "image/jpeg", dataUrl: toDataUrl(outcome.screenshot) },
  });
  const analysisMs = Date.now() - started;
  if (!result.ok) return { ok: false, error: `${result.error.code}: ${result.error.message.split("\n")[0]}`, analysisMs, captureMs, issues: [], preserved: [] };

  return {
    ok: true,
    analysisMs,
    captureMs,
    status: result.data.analysisStatus,
    issues: result.data.issues.map((i) => ({
      title: i.title,
      guardrailId: i.guardrailId,
      severity: i.severity,
      confidence: i.confidence,
      fixInstruction: i.fixInstruction,
    })),
    preserved: result.data.preserved.map((p) => p.guardrailId),
  };
}
