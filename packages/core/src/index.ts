/**
 * @keepthis/core — the measurement and verdict engine shared by
 * KeepThis for Chrome and KeepThis CLI. See ORIGIN.md for which files came
 * from the extension and which are new in v2.
 */

export * from "./shared/types";
export { buildRouteInfo, isSupportedRoute } from "./shared/route-key";

export { extractSnapshot } from "./content/extract-snapshot";
export { isAxeLoaded, runAccessibilityCheck } from "./content/run-accessibility-check";

export { computeLocalDiff, hierarchySignature } from "./diff/compute-diff";
export { observeGuardrailCandidates } from "./diff/observe-baseline";
export { summarizeUxImpact, type UxImpact } from "./diff/summarize-impact";
export { buildMetricRows, type MetricRow } from "./diff/metric-rows";
export { describeElement, fingerprintKey } from "./diff/match-elements";
export {
  countInFirstViewport,
  createContentItemPredicate,
  documentY,
  isInFirstViewport,
  isInteractive,
  isRendered,
} from "./diff/element-predicates";
export { groupAccessibilityFindings, type FindingGroup } from "./diff/group-accessibility-findings";
export { explainRule } from "./copy/accessibility-rule-copy";

export { judgeGuardrail, judgeGuardrails, previewCheck, type Verdict, type VerdictEvidence } from "./judge/judge-guardrails";
export { evaluateRoute, type CheckResult, type CheckStatus, type ViewportCheck, type ViewportInput } from "./judge/evaluate";

export {
  guardrailCheckSchema,
  parseBaselineRecord,
  viewportLabel,
  type BaselineCapture,
  type BaselineRecordV2,
  type ParseResult,
} from "./baseline/record";
