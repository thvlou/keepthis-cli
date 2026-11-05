import { describe, expect, it } from "vitest";
import { parseBaselineRecord } from "./record";

const route = { routeKey: "http://localhost:4173", fullUrl: "http://localhost:4173/", query: null, hash: null };
const snapshot = {
  schemaVersion: 1,
  route,
  capturedAt: "2026-11-05T00:00:00.000Z",
  viewport: { width: 1440, height: 900, devicePixelRatio: 1, scrollX: 0, scrollY: 0 },
  readiness: { documentReadyState: "complete", ariaBusy: false, skeletonCandidateCount: 0, majorNodeCount: 40 },
  elements: [
    {
      fingerprint: { strategy: "testid", value: "grid" },
      tag: "div",
      role: null,
      accessibleName: null,
      geometry: { x: 0, y: 214, width: 1200, height: 600, viewportCoveragePercent: 100 },
      visibility: { display: "block", visibility: "visible", opacity: 1, intersectsViewport: true },
      landmark: "main",
      headingLevel: null,
      // no cssPosition: written before the field existed
    },
  ],
  contentHierarchy: [],
  interactionSummary: { buttonCount: 0, linkCount: 0, inputCount: 0, ctaCandidateCount: 0, navItemCount: 0 },
};
const guardrail = {
  id: "observed-0",
  statement: "첫 화면에 주요 콘텐츠가 8개 이상 보인다",
  priority: "must",
  evidenceTypes: ["count"],
  scope: "route",
  enabled: true,
  source: "user_written",
};

describe("parseBaselineRecord", () => {
  it("accepts a v2 record", () => {
    const result = parseBaselineRecord({
      schemaVersion: 2,
      baselineId: "b1",
      route,
      createdAt: "2026-11-05",
      surface: "cli",
      captures: [{ viewport: "1440x900", screenshotPath: "baselines/x@1440x900.jpg", snapshot, accessibilityFindings: [] }],
      guardrails: [{ ...guardrail, check: { kind: "min_visible_content", n: 8 } }],
    });
    expect(result.ok).toBe(true);
  });

  it("migrates an extension v1 record (AC-CLI-07)", () => {
    const result = parseBaselineRecord(
      {
        schemaVersion: 1,
        baselineId: "b1",
        route,
        createdAt: "2026-08-24",
        screenshot: { mimeType: "image/jpeg", dataUrl: "data:image/jpeg;base64,AAAA", width: 1440, height: 900 },
        snapshot,
        guardrails: [guardrail],
        accessibilityFindings: [],
      },
      (viewport) => `baselines/home@${viewport}.jpg`,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.record.schemaVersion).toBe(2);
    expect(result.record.surface).toBe("chrome");
    expect(result.record.captures[0]?.viewport).toBe("1440x900");
    expect(result.record.captures[0]?.screenshotPath).toBe("baselines/home@1440x900.jpg");
    expect(result.migratedFromV1?.screenshotDataUrl).toContain("base64");
    // Extension guardrails carry no check → judged as needs_manual_review.
    expect(result.record.guardrails[0]?.check).toBeUndefined();
  });

  it("rejects a malformed record with a readable error instead of crashing later", () => {
    const result = parseBaselineRecord({ schemaVersion: 2, captures: [] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.length).toBeGreaterThan(0);
  });
});
