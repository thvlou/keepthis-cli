/**
 * Measurement log for the Phase 5 benchmark (devlog measurement-plan 3.1).
 *
 * Off unless KEEPTHIS_METRICS=1. It is local experiment data, not telemetry:
 * one JSON line per check in .keepthis/state/metrics.jsonl, never sent anywhere.
 */

import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { CheckResult } from "@keepthis/core";
import type { Store } from "./store";

export type Timings = {
  launchMs?: number;
  captureMs: Record<string, number>;
  evaluateMs: Record<string, number>;
};

export function newTimings(): Timings {
  return { captureMs: {}, evaluateMs: {} };
}

export type MetricsEntry = {
  trigger: "hook" | "cli" | "mcp";
  totalMs: number;
  timings: Timings;
  results: CheckResult[];
  decision?: "block" | "pass" | "handover" | "error" | "none";
  attempt?: number;
  sessionId?: string | null;
  transcriptPath?: string | null;
  error?: string;
};

export function metricsEnabled(): boolean {
  return process.env.KEEPTHIS_METRICS === "1";
}

export async function recordCheck(store: Store, entry: MetricsEntry): Promise<void> {
  if (!metricsEnabled()) return;
  const verdicts = entry.results.flatMap((r) =>
    r.viewports.flatMap((v) =>
      v.verdicts.map((x) => ({ route: r.routeKey, viewport: v.viewport, guardrailId: x.guardrailId, priority: x.priority, result: x.result })),
    ),
  );
  const line = {
    ts: new Date().toISOString(),
    runId: process.env.KEEPTHIS_RUN_ID ?? null,
    version: "0.1.0",
    trigger: entry.trigger,
    sessionId: entry.sessionId ?? null,
    transcriptPath: entry.transcriptPath ?? null,
    decision: entry.decision ?? "none",
    attempt: entry.attempt ?? null,
    totalMs: entry.totalMs,
    timings: entry.timings,
    routes: entry.results.map((r) => ({
      routeKey: r.routeKey,
      status: r.status,
      mustViolated: r.mustViolated,
      unmeasurable: r.viewports.filter((v) => v.unmeasurableReason).map((v) => v.viewport),
    })),
    verdicts,
    removed: entry.results.flatMap((r) => r.viewports.flatMap((v) => v.removedElements.map((e) => `${v.viewport}:${e.name}`))),
    error: entry.error ?? null,
  };
  const file = store.p("state", "metrics.jsonl");
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, JSON.stringify(line) + "\n");
}
