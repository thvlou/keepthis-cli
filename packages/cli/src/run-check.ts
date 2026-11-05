/** One route: capture every baseline viewport, judge, persist the result. */

import type { Browser } from "playwright";
import { evaluateRoute, type BaselineRecordV2, type CheckResult, type ViewportInput } from "@keepthis/core";
import { captureAll, parseViewport } from "./capture";
import type { Store } from "./store";

export async function checkRoute(store: Store, record: BaselineRecordV2, browser: Browser): Promise<CheckResult> {
  const route = record.route;
  const viewports = record.captures.map((c) => parseViewport(c.viewport));
  const outcomes = await captureAll(browser, route, viewports);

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

  const result = evaluateRoute({ route, baselineRoute: record.route, guardrails: record.guardrails, viewports: inputs });
  await store.writeLastCheck(result);
  return result;
}
