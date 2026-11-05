/**
 * Code verdicts for guardrails (PRD D-10, AC-CLI-05, AC-CLI-10).
 *
 * The extension asked a model whether a measured change conflicted with a
 * guardrail. Every failure recorded in that MVP was the model getting a
 * comparison wrong that code cannot get wrong: comparing a count against the
 * baseline instead of the stated threshold, or reading "blocks were inserted
 * above" as "the named button moved" when the button had not moved at all.
 *
 * A guardrail that carries a `check` is therefore decided here, with the same
 * predicates the diff engine and the candidate generator use
 * (diff/element-predicates.ts), so the sentence the user approved, the value
 * the diff measured and the verdict all come from one definition.
 *
 * Nothing in this file calls a model. Guardrails without a check come back as
 * `needs_manual_review` and never block anything.
 */

import { hierarchySignature } from "../diff/compute-diff";
import {
  countInFirstViewport,
  createContentItemPredicate,
  documentY,
  isInFirstViewport,
  isInteractive,
  isRendered,
  type ViewportContext,
} from "../diff/element-predicates";
import { confidenceForStrategy, describeElement, fingerprintKey, matchElements } from "../diff/match-elements";
import type {
  Confidence,
  ElementFingerprint,
  ElementSnapshot,
  Guardrail,
  GuardrailCheck,
  GuardrailPriority,
  LocalDiff,
  PageSnapshot,
  Severity,
} from "../shared/types";

export type VerdictResult = "held" | "violated" | "needs_manual_review";

export type VerdictEvidence = {
  /** LocalDiffChange.evidenceId when the diff recorded the same fact; "measure" otherwise. */
  evidenceId: string;
  statement: string;
  before?: string;
  current?: string;
  delta?: string;
};

export type Verdict = {
  guardrailId: string;
  statement: string;
  priority: GuardrailPriority;
  result: VerdictResult;
  /** Short English label for headings and the agent-facing hook message. */
  title: string;
  evidence: VerdictEvidence[];
  severity?: Severity;
  confidence?: Confidence;
};

function viewportOf(snapshot: PageSnapshot): ViewportContext {
  return { height: snapshot.viewport.height, scrollY: snapshot.viewport.scrollY };
}

function findByFingerprint(elements: ElementSnapshot[], target: ElementFingerprint): ElementSnapshot | null {
  const key = fingerprintKey(target);
  return elements.find((el) => fingerprintKey(el.fingerprint) === key) ?? null;
}

function evidenceIdsFor(diff: LocalDiff, predicate: (change: LocalDiff["changes"][number]) => boolean): string[] {
  return diff.changes.filter(predicate).map((change) => change.evidenceId);
}

function round(value: number): number {
  return Math.round(value);
}

/** CLAUDE.md 8.4 severity is UX impact; the priority the user chose is the strongest signal of it. */
function severityFor(priority: GuardrailPriority): Severity {
  return priority === "must" ? "high" : "medium";
}

function describeTarget(target: ElementFingerprint): string {
  switch (target.strategy) {
    case "testid":
      return target.value;
    case "stable-id":
      return `#${target.value}`;
    case "role-name":
      return `${target.role} "${target.accessibleName}"`;
    case "structural":
      return `element at ${target.path}`;
  }
}

function judgeReachable(
  check: Extract<GuardrailCheck, { kind: "reachable_without_scroll" }>,
  baseline: PageSnapshot,
  current: PageSnapshot,
  diff: LocalDiff,
): Pick<Verdict, "result" | "title" | "evidence" | "confidence"> {
  const name = describeTarget(check.target);
  const before = findByFingerprint(baseline.elements, check.target);
  const now = findByFingerprint(current.elements, check.target);
  const element = before ? describeElement(before) : null;
  const relatedIds = element ? evidenceIdsFor(diff, (c) => c.element === element) : [];
  const confidence = confidenceForStrategy(check.target.strategy);
  const viewportHeight = current.viewport.height;

  if (!now || !isRendered(now)) {
    return {
      result: "violated",
      title: "Protected action is gone",
      confidence,
      evidence: [
        {
          evidenceId: relatedIds[0] ?? "measure",
          statement: `${name} is no longer on the page`,
          before: "present",
          current: "removed",
        },
      ],
    };
  }

  const beforeTop = before ? round(documentY(before, viewportOf(baseline))) : null;
  const currentTop = round(documentY(now, viewportOf(current)));
  const held = isInFirstViewport(now, viewportOf(current));
  const evidence: VerdictEvidence = {
    evidenceId: relatedIds[0] ?? "measure",
    statement: held
      ? `${name} is still reachable without scrolling`
      : `${name} is below the first screen (viewport height ${viewportHeight}px)`,
    current: `top ${currentTop}px`,
  };
  if (beforeTop !== null) {
    evidence.before = `top ${beforeTop}px`;
    if (beforeTop !== currentTop) evidence.delta = `${currentTop - beforeTop > 0 ? "+" : ""}${currentTop - beforeTop}px`;
  }
  return {
    result: held ? "held" : "violated",
    title: held ? "Primary action still reachable" : "Primary action moved below the fold",
    confidence,
    evidence: [evidence],
  };
}

function judgeSectionPresent(
  check: Extract<GuardrailCheck, { kind: "section_present" }>,
  baseline: PageSnapshot,
  current: PageSnapshot,
  diff: LocalDiff,
): Pick<Verdict, "result" | "title" | "evidence" | "confidence"> {
  const name = describeTarget(check.target);
  const before = findByFingerprint(baseline.elements, check.target);
  const now = findByFingerprint(current.elements, check.target);
  const element = before ? describeElement(before) : null;
  const relatedIds = element ? evidenceIdsFor(diff, (c) => c.element === element) : [];
  const held = now !== null && isRendered(now);
  return {
    result: held ? "held" : "violated",
    title: held ? "Key section still on the page" : "Key section removed",
    confidence: confidenceForStrategy(check.target.strategy),
    evidence: [
      {
        evidenceId: relatedIds[0] ?? "measure",
        statement: held ? `${name} is still on the page` : `${name} is no longer on the page`,
        before: "present",
        current: held ? "present" : "removed",
      },
    ],
  };
}

function countContent(snapshot: PageSnapshot): number {
  return countInFirstViewport(snapshot.elements, viewportOf(snapshot), createContentItemPredicate(snapshot.elements));
}

function countControls(snapshot: PageSnapshot): number {
  return countInFirstViewport(snapshot.elements, viewportOf(snapshot), isInteractive);
}

/**
 * "The first screen keeps at least N content items" protects the content
 * that was approved, not whatever content happens to be there now.
 *
 * Counting every content item missed the regression this product exists for:
 * a trending section inserted above the reference grid pushed six reference
 * cards out of view, and its own three cards took their place, so the total
 * stayed at nine. The verdict therefore counts baseline content items
 * (matched by fingerprint, exactly as the diff matches them) that are still
 * in the first screen; newly added items are reported separately.
 */
function protectedContent(baseline: PageSnapshot, current: PageSnapshot) {
  const isContent = createContentItemPredicate(baseline.elements);
  const isCurrentContent = createContentItemPredicate(current.elements);
  const bvp = viewportOf(baseline);
  const cvp = viewportOf(current);
  const approved = baseline.elements.filter((el) => isContent(el) && isInFirstViewport(el, bvp));
  const { matched, added } = matchElements(approved, current.elements);
  const kept = matched.filter((m) => isInFirstViewport(m.current, cvp));
  const left = matched.filter((m) => !isInFirstViewport(m.current, cvp)).map((m) => describeElement(m.baseline));
  const newcomers = added.filter((el) => isCurrentContent(el) && isInFirstViewport(el, cvp)).length;
  return { approved: approved.length, kept: kept.length, left, newcomers };
}

function judgeMinContent(
  check: Extract<GuardrailCheck, { kind: "min_visible_content" }>,
  baseline: PageSnapshot,
  current: PageSnapshot,
  diff: LocalDiff,
): Pick<Verdict, "result" | "title" | "evidence" | "confidence"> {
  const { approved, kept, left, newcomers } = protectedContent(baseline, current);
  const held = kept >= check.n;
  const leftIds = evidenceIdsFor(diff, (c) => c.kind === "fold_transition" && c.current === false && left.includes(c.element ?? ""));
  const evidence: VerdictEvidence[] = [
    {
      evidenceId: leftIds[0] ?? "measure",
      statement: `Approved content items still in the first screen: ${kept} (required at least ${check.n})`,
      before: String(approved),
      current: String(kept),
      delta: kept === approved ? "0" : `${kept - approved > 0 ? "+" : ""}${kept - approved}`,
    },
  ];
  if (newcomers > 0) {
    evidence.push({
      evidenceId:
        evidenceIdsFor(diff, (c) => c.kind === "visible_count" && c.scope === "first_viewport")[0] ?? "measure",
      statement: `New content items now in the first screen: ${newcomers} (not counted toward the approved content)`,
    });
  }
  return {
    result: held ? "held" : "violated",
    title: held ? "Approved content still on the first screen" : "Approved content pushed off the first screen",
    confidence: leftIds.length >= 2 || kept === approved ? "high" : "medium",
    evidence,
  };
}

function judgeMaxControls(
  check: Extract<GuardrailCheck, { kind: "max_first_viewport_controls" }>,
  baseline: PageSnapshot,
  current: PageSnapshot,
  diff: LocalDiff,
): Pick<Verdict, "result" | "title" | "evidence" | "confidence"> {
  const before = countControls(baseline);
  const now = countControls(current);
  const held = now <= check.n;
  return {
    result: held ? "held" : "violated",
    title: held ? "First-screen controls within budget" : "First-screen control count exceeds budget",
    confidence: "high",
    evidence: [
      {
        evidenceId: evidenceIdsFor(diff, (c) => c.kind === "interactive_count")[0] ?? "measure",
        statement: `Controls in the first screen: ${now} (allowed at most ${check.n})`,
        before: String(before),
        current: String(now),
        delta: now === before ? "0" : `${now - before > 0 ? "+" : ""}${now - before}`,
      },
    ],
  };
}

/** Keys for hierarchy entries; entries whose label changed simply drop out of the comparison. */
function hierarchyKeys(snapshot: PageSnapshot): string[] {
  return snapshot.contentHierarchy.map((e) => `${e.kind}:${e.label}`);
}

/**
 * "The current section order is kept" is about the sections that exist:
 * appending or inserting a new section keeps it, swapping two existing ones
 * breaks it. The diff's `order` change (any change to the sequence) is still
 * reported as a measured fact; the verdict asks the narrower question.
 */
function judgeOrder(
  baseline: PageSnapshot,
  current: PageSnapshot,
  diff: LocalDiff,
): Pick<Verdict, "result" | "title" | "evidence" | "confidence"> {
  const before = hierarchyKeys(baseline);
  const now = hierarchyKeys(current);
  const shared = new Set(before.filter((k) => now.includes(k)));
  const beforeShared = before.filter((k) => shared.has(k));
  const nowShared = now.filter((k) => shared.has(k));
  const firstMismatch = beforeShared.findIndex((k, i) => nowShared[i] !== k);
  const held = firstMismatch === -1;
  const added = now.filter((k) => !before.includes(k)).length;
  const missing = before.filter((k) => !now.includes(k)).length;
  const label = (key: string | undefined) => (key ?? "").replace(/^[a-z]+:/, "");
  return {
    result: held ? "held" : "violated",
    title: held ? "Existing sections keep their order" : "Existing sections reordered",
    confidence: "medium",
    evidence: [
      {
        evidenceId: evidenceIdsFor(diff, (c) => c.kind === "order")[0] ?? "measure",
        statement: held
          ? `Existing sections keep their order${added ? ` (${added} new section entr${added === 1 ? "y" : "ies"} added)` : ""}${missing ? `, ${missing} no longer found` : ""}`
          : `"${label(nowShared[firstMismatch])}" now appears where "${label(beforeShared[firstMismatch])}" was`,
        before: `${before.length} entries`,
        current: `${now.length} entries`,
      },
    ],
  };
}

export function judgeGuardrail(
  guardrail: Guardrail,
  baseline: PageSnapshot,
  current: PageSnapshot,
  diff: LocalDiff,
): Verdict {
  const base = { guardrailId: guardrail.id, statement: guardrail.statement, priority: guardrail.priority };
  const check = guardrail.check;
  if (!check) {
    return {
      ...base,
      result: "needs_manual_review",
      title: "Needs manual review",
      evidence: [
        {
          evidenceId: "none",
          statement: "This guardrail has no code check yet, so it was not judged.",
        },
      ],
    };
  }

  let outcome: Pick<Verdict, "result" | "title" | "evidence" | "confidence">;
  switch (check.kind) {
    case "reachable_without_scroll":
      outcome = judgeReachable(check, baseline, current, diff);
      break;
    case "section_present":
      outcome = judgeSectionPresent(check, baseline, current, diff);
      break;
    case "min_visible_content":
      outcome = judgeMinContent(check, baseline, current, diff);
      break;
    case "max_first_viewport_controls":
      outcome = judgeMaxControls(check, baseline, current, diff);
      break;
    case "section_order":
      outcome = judgeOrder(baseline, current, diff);
      break;
  }

  const verdict: Verdict = { ...base, ...outcome };
  if (outcome.result === "violated") verdict.severity = severityFor(guardrail.priority);
  return verdict;
}

/** Judges every enabled guardrail that applies to this viewport. */
export function judgeGuardrails(
  guardrails: Guardrail[],
  baseline: PageSnapshot,
  current: PageSnapshot,
  diff: LocalDiff,
  viewportLabel?: string,
): Verdict[] {
  return guardrails
    .filter((g) => g.enabled)
    .filter((g) => !viewportLabel || !g.viewports || g.viewports.includes(viewportLabel))
    .map((g) => judgeGuardrail(g, baseline, current, diff));
}

/**
 * What a check measures on a single snapshot — shown when a person reviews an
 * AI-translated check (MJ-11), so they can see whether the translation means
 * what they meant before it is allowed to judge anything.
 */
export function previewCheck(check: GuardrailCheck, snapshot: PageSnapshot): { measured: string; holds: boolean } {
  switch (check.kind) {
    case "reachable_without_scroll": {
      const el = findByFingerprint(snapshot.elements, check.target);
      if (!el || !isRendered(el)) return { measured: `${describeTarget(check.target)} not found`, holds: false };
      const inView = isInFirstViewport(el, viewportOf(snapshot));
      return {
        measured: `${describeTarget(check.target)} at top ${round(documentY(el, viewportOf(snapshot)))}px (${inView ? "in" : "below"} the first screen)`,
        holds: inView,
      };
    }
    case "section_present": {
      const el = findByFingerprint(snapshot.elements, check.target);
      const present = el !== null && isRendered(el);
      return { measured: `${describeTarget(check.target)} ${present ? "present" : "not found"}`, holds: present };
    }
    case "min_visible_content": {
      // On a single snapshot every content item is "approved", so this equals protectedContent(s, s).kept.
      const n = countContent(snapshot);
      return { measured: `${n} content items in the first screen (needs ≥ ${check.n})`, holds: n >= check.n };
    }
    case "max_first_viewport_controls": {
      const n = countControls(snapshot);
      return { measured: `${n} controls in the first screen (allows ≤ ${check.n})`, holds: n <= check.n };
    }
    case "section_order": {
      const now = hierarchySignature(snapshot.contentHierarchy);
      return { measured: `section order ${now}`, holds: now === check.signature };
    }
  }
}
