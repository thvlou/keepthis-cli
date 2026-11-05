import { describe, expect, it } from "vitest";
import { computeLocalDiff } from "../diff/compute-diff";
import { observeGuardrailCandidates } from "../diff/observe-baseline";
import { evaluateRoute } from "./evaluate";
import { judgeGuardrail, previewCheck } from "./judge-guardrails";
import type { ElementSnapshot, Guardrail, GuardrailCheck, PageSnapshot } from "../shared/types";

const route = { routeKey: "http://localhost:3000/discover", fullUrl: "http://localhost:3000/discover", query: null, hash: null };

function el(overrides: Partial<ElementSnapshot>): ElementSnapshot {
  return {
    fingerprint: { strategy: "testid", value: "el" },
    tag: "div",
    role: null,
    accessibleName: null,
    geometry: { x: 0, y: 0, width: 100, height: 100, viewportCoveragePercent: 100 },
    visibility: { display: "block", visibility: "visible", opacity: 1, intersectsViewport: true },
    landmark: "main",
    headingLevel: null,
    ...overrides,
  };
}

function snapshot(elements: ElementSnapshot[], overrides: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    schemaVersion: 1,
    route,
    capturedAt: "2026-11-05T00:00:00.000Z",
    viewport: { width: 1440, height: 900, devicePixelRatio: 1, scrollX: 0, scrollY: 0 },
    readiness: { documentReadyState: "complete", ariaBusy: false, skeletonCandidateCount: 0, majorNodeCount: 50 },
    elements,
    contentHierarchy: [],
    interactionSummary: { buttonCount: 0, linkCount: 0, inputCount: 0, ctaCandidateCount: 0, navItemCount: 0 },
    ...overrides,
  };
}

function guardrail(check: GuardrailCheck | undefined, priority: "must" | "should" = "must"): Guardrail {
  return {
    id: "g1",
    statement: "test guardrail",
    priority,
    evidenceTypes: ["count"],
    scope: "route",
    enabled: true,
    source: "user_written",
    check,
  };
}

const card = (i: number, y: number) =>
  el({ fingerprint: { strategy: "testid", value: `card-${i}` }, geometry: { x: 0, y, width: 200, height: 150, viewportCoveragePercent: 100 } });

const save = (y: number) =>
  el({
    fingerprint: { strategy: "role-name", role: "button", accessibleName: "Save to collection" },
    tag: "button",
    role: "button",
    accessibleName: "Save to collection",
    geometry: { x: 900, y, width: 160, height: 40, viewportCoveragePercent: 100 },
  });

describe("judgeGuardrail — section 17.1 scenario", () => {
  // Baseline: 8 cards in the first screen. Current: a 472px block pushed
  // the grid down so only 2 remain above the fold.
  const baseline = snapshot(Array.from({ length: 8 }, (_, i) => card(i, 214 + Math.floor(i / 4) * 170)));
  const current = snapshot(Array.from({ length: 8 }, (_, i) => card(i, 686 + Math.floor(i / 4) * 300 + (i % 4 > 1 ? 300 : 0))));
  const diff = computeLocalDiff(baseline, current);

  it("violates a min_visible_content threshold and compares against the threshold, not the baseline", () => {
    const verdict = judgeGuardrail(guardrail({ kind: "min_visible_content", n: 6 }), baseline, current, diff);
    expect(verdict.result).toBe("violated");
    expect(verdict.severity).toBe("high");
    expect(verdict.confidence).toBe("high");
    expect(verdict.evidence[0]?.before).toBe("8");
    expect(verdict.evidence[0]?.current).toBe("2");
    // Backed by the diff's own visible_count evidence, not a separate measurement.
    expect(diff.changes.map((c) => c.evidenceId)).toContain(verdict.evidence[0]?.evidenceId);
  });

  it("does not let new items replace approved content (the demo's trending section)", () => {
    // Trending cards fill the first screen while the reference cards are pushed down:
    // the total stays at 8, but only 2 of the approved cards remain visible.
    const trending = Array.from({ length: 6 }, (_, i) =>
      el({ fingerprint: { strategy: "testid", value: `trend-${i}` }, geometry: { x: i * 210, y: 300, width: 200, height: 300, viewportCoveragePercent: 100 } }),
    );
    const pushed = snapshot([...trending, ...current.elements]);
    const verdict = judgeGuardrail(guardrail({ kind: "min_visible_content", n: 6 }), baseline, pushed, computeLocalDiff(baseline, pushed));
    expect(verdict.result).toBe("violated");
    expect(verdict.evidence[0]?.current).toBe("2");
    expect(verdict.evidence[1]?.statement).toContain("New content items now in the first screen: 6");
  });

  it("holds when the count fell but still meets the threshold", () => {
    const verdict = judgeGuardrail(guardrail({ kind: "min_visible_content", n: 2 }), baseline, current, diff);
    expect(verdict.result).toBe("held");
    expect(verdict.severity).toBeUndefined();
  });
});

describe("judgeGuardrail — named element", () => {
  it("does not report an unmoved button as moved when blocks were inserted elsewhere", () => {
    // The extension's model made exactly this inference once; code cannot.
    const baseline = snapshot([save(200), card(0, 300)]);
    const current = snapshot([save(200), card(0, 900), el({ fingerprint: { strategy: "testid", value: "banner" }, geometry: { x: 0, y: 300, width: 1440, height: 600, viewportCoveragePercent: 100 } })]);
    const target = save(200).fingerprint;
    const verdict = judgeGuardrail(guardrail({ kind: "reachable_without_scroll", target }), baseline, current, computeLocalDiff(baseline, current));
    expect(verdict.result).toBe("held");
  });

  it("violates when the button crosses the fold, with before/current/delta", () => {
    const baseline = snapshot([save(200)]);
    const current = snapshot([save(1000)]);
    const verdict = judgeGuardrail(
      guardrail({ kind: "reachable_without_scroll", target: save(0).fingerprint }),
      baseline,
      current,
      computeLocalDiff(baseline, current),
    );
    expect(verdict.result).toBe("violated");
    expect(verdict.confidence).toBe("medium");
    expect(verdict.evidence[0]).toMatchObject({ before: "top 200px", current: "top 1000px", delta: "+800px" });
  });

  it("violates section_present when the section is removed", () => {
    const heading = el({ fingerprint: { strategy: "stable-id", value: "library" }, headingLevel: 2 });
    const baseline = snapshot([heading]);
    const current = snapshot([]);
    const verdict = judgeGuardrail(guardrail({ kind: "section_present", target: heading.fingerprint }), baseline, current, computeLocalDiff(baseline, current));
    expect(verdict.result).toBe("violated");
    expect(verdict.evidence[0]?.current).toBe("removed");
  });

  it("uses the scroll-normalised position, matching the diff engine", () => {
    // Captured half-way down the page: viewport-relative y is negative but the
    // document position is unchanged, so nothing moved.
    const baseline = snapshot([save(200)]);
    const current = snapshot([save(-300)], { viewport: { width: 1440, height: 900, devicePixelRatio: 1, scrollX: 0, scrollY: 500 } });
    const verdict = judgeGuardrail(guardrail({ kind: "reachable_without_scroll", target: save(0).fingerprint }), baseline, current, computeLocalDiff(baseline, current));
    expect(verdict.result).toBe("held");
  });
});

describe("judgeGuardrail — counts and order", () => {
  it("violates the control budget", () => {
    const button = (i: number) => el({ fingerprint: { strategy: "testid", value: `b${i}` }, tag: "button", geometry: { x: i * 50, y: 100, width: 40, height: 40, viewportCoveragePercent: 100 } });
    const baseline = snapshot([0, 1, 2].map(button));
    const current = snapshot([0, 1, 2, 3, 4, 5, 6, 7, 8].map(button));
    const verdict = judgeGuardrail(guardrail({ kind: "max_first_viewport_controls", n: 5 }), baseline, current, computeLocalDiff(baseline, current));
    expect(verdict.result).toBe("violated");
    expect(verdict.evidence[0]).toMatchObject({ before: "3", current: "9", delta: "+6" });
  });

  const h = (kind: "heading" | "section", label: string, order: number) => ({ kind, label, order });

  it("violates section order when existing sections swap", () => {
    const baseline = snapshot([], { contentHierarchy: [h("heading", "Library", 0), h("section", "Saved", 1)] });
    const current = snapshot([], { contentHierarchy: [h("section", "Saved", 0), h("heading", "Library", 1)] });
    const diff = computeLocalDiff(baseline, current);
    const verdict = judgeGuardrail(guardrail({ kind: "section_order", signature: "heading,section" }), baseline, current, diff);
    expect(verdict.result).toBe("violated");
    expect(diff.changes.some((c) => c.kind === "order")).toBe(true);
  });

  it("keeps section order when a new section is inserted", () => {
    // The diff still records the sequence change as a fact; the guardrail is about existing sections.
    const baseline = snapshot([], { contentHierarchy: [h("heading", "Library", 0), h("section", "Grid", 1)] });
    const current = snapshot([], {
      contentHierarchy: [h("heading", "Library", 0), h("heading", "Trending", 1), h("section", "Grid", 2)],
    });
    const diff = computeLocalDiff(baseline, current);
    const verdict = judgeGuardrail(guardrail({ kind: "section_order", signature: "heading,section" }), baseline, current, diff);
    expect(verdict.result).toBe("held");
    expect(diff.changes.some((c) => c.kind === "order")).toBe(true);
  });

  it("leaves a free-text guardrail unjudged (needs_manual_review)", () => {
    const s = snapshot([]);
    const verdict = judgeGuardrail(guardrail(undefined), s, s, computeLocalDiff(s, s));
    expect(verdict.result).toBe("needs_manual_review");
  });
});

describe("observeGuardrailCandidates + judge", () => {
  it("every observed candidate holds when the page has not changed", () => {
    const page = snapshot([save(200), ...Array.from({ length: 6 }, (_, i) => card(i, 260 + i * 10))], {
      contentHierarchy: [
        { kind: "landmark", label: "main", order: 0 },
        { kind: "heading", label: "Library", order: 1 },
      ],
    });
    const candidates = observeGuardrailCandidates(page, { maxCandidates: 5 });
    expect(candidates.length).toBeGreaterThan(0);
    for (const candidate of candidates) {
      expect(candidate.check).toBeDefined();
      expect(judgeGuardrail(candidate, page, page, computeLocalDiff(page, page)).result).toBe("held");
      expect(previewCheck(candidate.check!, page).holds).toBe(true);
    }
  });
});

describe("evaluateRoute", () => {
  const baseline = snapshot([save(200)]);

  it("never reports a violation without guardrails (D-01)", () => {
    const result = evaluateRoute({
      route,
      baselineRoute: route,
      guardrails: [],
      viewports: [{ viewport: "1440x900", baseline: { snapshot: baseline, accessibilityFindings: [] }, current: { snapshot: snapshot([save(1200)]), accessibilityFindings: [] } }],
    });
    expect(result.status).toBe("no_guardrails");
    expect(result.mustViolated).toBe(false);
  });

  it("does not judge a page that is probably still rendering (AC-CLI-04)", () => {
    const loading = snapshot([], { readiness: { documentReadyState: "complete", ariaBusy: false, skeletonCandidateCount: 6, majorNodeCount: 10 } });
    const result = evaluateRoute({
      route,
      baselineRoute: route,
      guardrails: [guardrail({ kind: "reachable_without_scroll", target: save(0).fingerprint })],
      viewports: [{ viewport: "1440x900", baseline: { snapshot: baseline, accessibilityFindings: [] }, current: { snapshot: loading, accessibilityFindings: [] } }],
    });
    expect(result.status).toBe("unmeasurable");
    expect(result.mustViolated).toBe(false);
    expect(result.viewports[0]?.verdicts).toHaveLength(0);
  });

  it("only must violations set mustViolated", () => {
    const result = evaluateRoute({
      route,
      baselineRoute: route,
      guardrails: [guardrail({ kind: "reachable_without_scroll", target: save(0).fingerprint }, "should")],
      viewports: [{ viewport: "1440x900", baseline: { snapshot: baseline, accessibilityFindings: [] }, current: { snapshot: snapshot([save(1200)]), accessibilityFindings: [] } }],
    });
    expect(result.status).toBe("violation");
    expect(result.mustViolated).toBe(false);
  });

  it("is deterministic (AC-CLI-05)", () => {
    const args = {
      route,
      baselineRoute: route,
      guardrails: [guardrail({ kind: "reachable_without_scroll", target: save(0).fingerprint })],
      viewports: [{ viewport: "1440x900", baseline: { snapshot: baseline, accessibilityFindings: [] }, current: { snapshot: snapshot([save(1200)]), accessibilityFindings: [] } }],
      checkedAt: "fixed",
    };
    const first = JSON.stringify(evaluateRoute(args));
    for (let i = 0; i < 10; i++) expect(JSON.stringify(evaluateRoute(args))).toBe(first);
  });

  it("reports removed elements even when every guardrail held (MJ-05)", () => {
    const extra = el({ fingerprint: { strategy: "testid", value: "nav-help" }, tag: "a" });
    const result = evaluateRoute({
      route,
      baselineRoute: route,
      guardrails: [guardrail({ kind: "reachable_without_scroll", target: save(0).fingerprint })],
      viewports: [{ viewport: "1440x900", baseline: { snapshot: snapshot([save(200), extra]), accessibilityFindings: [] }, current: { snapshot: snapshot([save(200)]), accessibilityFindings: [] } }],
    });
    expect(result.status).toBe("pass");
    expect(result.viewports[0]?.removedElements.map((r) => r.name)).toEqual(["nav-help"]);
  });
});
