/**
 * Assembles one route's check result from per-viewport captures (PRD 6.4).
 * Pure: everything that touches a browser or the file system lives in the CLI.
 */

import { compareAccessibilityFindings } from "../diff/accessibility-diff";
import { computeLocalDiff } from "../diff/compute-diff";
import { summarizeUxImpact, type UxImpact } from "../diff/summarize-impact";
import { judgeGuardrails, type Verdict } from "./judge-guardrails";
import type {
  AccessibilityComparison,
  AccessibilityFinding,
  Guardrail,
  LocalDiff,
  PageSnapshot,
  RouteInfo,
} from "../shared/types";

export type CheckStatus = "pass" | "violation" | "unmeasurable" | "no_guardrails";

export type ViewportCheck = {
  viewport: string;
  comparable: boolean;
  /** Set when this viewport could not be judged; verdicts are then empty. */
  unmeasurableReason?: string;
  verdicts: Verdict[];
  /** MJ-05: always reported, even when every guardrail held. */
  removedElements: Array<{ name: string; evidenceId: string }>;
  /** Count of low-confidence (structural) removals folded out of the list above. */
  removedUnnamedCount: number;
  firstViewportImpact: UxImpact[];
  diff: LocalDiff;
  accessibility: AccessibilityComparison | null;
};

export type CheckResult = {
  routeKey: string;
  fullUrl: string;
  checkedAt: string;
  status: CheckStatus;
  /** true when at least one "must" guardrail is violated — the only thing that blocks an agent. */
  mustViolated: boolean;
  viewports: ViewportCheck[];
  pageStateChanged?: { baselineQuery: string | null; currentQuery: string | null };
};

export type ViewportInput = {
  viewport: string;
  baseline: { snapshot: PageSnapshot; accessibilityFindings: AccessibilityFinding[] };
  /** null with a reason when the current page could not be captured or was not ready. */
  current: { snapshot: PageSnapshot; accessibilityFindings: AccessibilityFinding[] } | { unmeasurable: string };
};

function readinessAnomaly(diff: LocalDiff): boolean {
  return diff.changes.some((c) => c.kind === "readiness");
}

function removedFrom(diff: LocalDiff): Pick<ViewportCheck, "removedElements" | "removedUnnamedCount"> {
  const removed = diff.changes.filter((c) => c.kind === "removed");
  const named = removed.filter((c) => c.matchConfidence !== "low");
  return {
    removedElements: named.map((c) => ({ name: c.element ?? "element", evidenceId: c.evidenceId })),
    removedUnnamedCount: removed.length - named.length,
  };
}

function evaluateViewport(input: ViewportInput, guardrails: Guardrail[]): ViewportCheck {
  const emptyDiff: LocalDiff = {
    routeKey: input.baseline.snapshot.route.routeKey,
    viewport: {
      baseline: { width: input.baseline.snapshot.viewport.width, height: input.baseline.snapshot.viewport.height },
      current: { width: 0, height: 0 },
      comparable: false,
    },
    changes: [],
  };

  if ("unmeasurable" in input.current) {
    return {
      viewport: input.viewport,
      comparable: false,
      unmeasurableReason: input.current.unmeasurable,
      verdicts: [],
      removedElements: [],
      removedUnnamedCount: 0,
      firstViewportImpact: [],
      diff: emptyDiff,
      accessibility: null,
    };
  }

  const diff = computeLocalDiff(input.baseline.snapshot, input.current.snapshot);
  const accessibility = compareAccessibilityFindings(
    input.baseline.accessibilityFindings,
    input.current.accessibilityFindings,
  );
  const shared = {
    viewport: input.viewport,
    comparable: diff.viewport.comparable,
    firstViewportImpact: summarizeUxImpact(diff),
    diff,
    accessibility,
  };

  // AC-CLI-04: a page with far fewer nodes than the baseline is most likely
  // still rendering. Judging it would report loading content as removed —
  // the exact wrong edit the extension had to stop its model from suggesting.
  if (!diff.viewport.comparable) {
    return { ...shared, unmeasurableReason: "Viewport size differs from the baseline.", verdicts: [], removedElements: [], removedUnnamedCount: 0 };
  }
  if (readinessAnomaly(diff)) {
    return {
      ...shared,
      unmeasurableReason: "The page has far fewer elements than the baseline and is probably still rendering.",
      verdicts: [],
      removedElements: [],
      removedUnnamedCount: 0,
    };
  }

  return {
    ...shared,
    verdicts: judgeGuardrails(guardrails, input.baseline.snapshot, input.current.snapshot, diff, input.viewport),
    ...removedFrom(diff),
  };
}

export function evaluateRoute(args: {
  route: RouteInfo;
  baselineRoute: RouteInfo;
  guardrails: Guardrail[];
  viewports: ViewportInput[];
  checkedAt?: string;
}): CheckResult {
  const viewports = args.viewports.map((v) => evaluateViewport(v, args.guardrails));
  const enabled = args.guardrails.filter((g) => g.enabled);
  const all = viewports.flatMap((v) => v.verdicts);
  const mustViolated = all.some((v) => v.result === "violated" && v.priority === "must");
  const anyViolated = all.some((v) => v.result === "violated");
  const anyUnmeasurable = viewports.some((v) => v.unmeasurableReason !== undefined);

  let status: CheckStatus;
  if (enabled.length === 0) status = "no_guardrails";
  else if (anyViolated) status = "violation";
  else if (anyUnmeasurable) status = "unmeasurable";
  else status = "pass";

  const result: CheckResult = {
    routeKey: args.route.routeKey,
    fullUrl: args.route.fullUrl,
    checkedAt: args.checkedAt ?? new Date().toISOString(),
    status,
    // D-01: with no guardrails nothing is ever a violation.
    mustViolated: status === "no_guardrails" ? false : mustViolated,
    viewports,
  };
  if (args.baselineRoute.query !== args.route.query) {
    result.pageStateChanged = { baselineQuery: args.baselineRoute.query, currentQuery: args.route.query };
  }
  return result;
}
