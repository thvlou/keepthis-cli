/** One route: capture every baseline viewport, judge, persist the result. */

import type { Browser } from "playwright";
import { evaluateRoute, type BaselineRecordV2, type CheckResult, type ViewportInput } from "@keepthis/core";
import { capturePage, parseViewport, type CaptureOutcome } from "./capture";
import type { Timings } from "./metrics";
import type { Store } from "./store";

export async function checkRoute(store: Store, record: BaselineRecordV2, browser: Browser, timings?: Timings): Promise<CheckResult> {
  const route = record.route;
  const outcomes: CaptureOutcome[] = [];
  for (const capture of record.captures) {
    const started = performance.now();
    outcomes.push(await capturePage(browser, route, parseViewport(capture.viewport)));
    if (timings) timings.captureMs[`${route.routeKey}@${capture.viewport}`] = Math.round(performance.now() - started);
  }

  const inputs: ViewportInput[] = [];
  for (const capture of record.captures) {
    const outcome = outcomes.find((o) => o.viewport.label === capture.viewport);
    const baseline = { snapshot: capture.snapshot, accessibilityFindings: capture.accessibilityFindings };
    if (!outcome || !outcome.ok) {
      inputs.push({ viewport: capture.viewport, baseline, current: { unmeasurable: outcome?.reason ?? "Not captured." } });
      continue;
    }
    await store.writeAtomic(store.p(store.currentScreenshotRelPath(route.routeKey, capture.viewport)), outcome.screenshot);
    inputs.push({
      viewport: capture.viewport,
      baseline,
      current: { snapshot: outcome.snapshot, accessibilityFindings: outcome.accessibilityFindings },
    });
  }

  const evaluated = performance.now();
  const result = evaluateRoute({ route, baselineRoute: record.route, guardrails: record.guardrails, viewports: inputs });
  if (timings) timings.evaluateMs[route.routeKey] = Math.round(performance.now() - evaluated);
  await store.writeLastCheck(result);
  return result;
}
