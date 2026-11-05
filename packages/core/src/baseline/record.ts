/**
 * BaselineRecord v2 (PRD 6.2) and the extension v1 → v2 migration.
 *
 * Every load goes through parseBaselineRecord. The extension MVP read stored
 * baselines without validation and crashed on a record written before a field
 * existed (`undefined.strategy`, PROJECT-LOG 10.2); this is the one place a
 * record from disk becomes a typed value.
 */

import { z } from "zod";
import type { AccessibilityFinding, BaselineRecord, Guardrail, PageSnapshot, RouteInfo } from "../shared/types";

export type BaselineCapture = {
  /** "1440x900" */
  viewport: string;
  /** Relative to the .keepthis directory. */
  screenshotPath: string;
  snapshot: PageSnapshot;
  accessibilityFindings: AccessibilityFinding[];
};

export type BaselineRecordV2 = {
  schemaVersion: 2;
  baselineId: string;
  route: RouteInfo;
  createdAt: string;
  surface: "chrome" | "cli";
  captures: BaselineCapture[];
  guardrails: Guardrail[];
};

const fingerprintSchema = z.discriminatedUnion("strategy", [
  z.object({ strategy: z.literal("testid"), value: z.string() }),
  z.object({ strategy: z.literal("stable-id"), value: z.string() }),
  z.object({ strategy: z.literal("role-name"), role: z.string(), accessibleName: z.string() }),
  z.object({ strategy: z.literal("structural"), path: z.string(), textHash: z.string() }),
]);

export const guardrailCheckSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("reachable_without_scroll"), target: fingerprintSchema }),
  z.object({ kind: z.literal("section_present"), target: fingerprintSchema }),
  z.object({ kind: z.literal("min_visible_content"), n: z.number().int().min(0) }),
  z.object({ kind: z.literal("max_first_viewport_controls"), n: z.number().int().min(0) }),
  z.object({ kind: z.literal("section_order"), signature: z.string() }),
]);

const guardrailSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  priority: z.enum(["must", "should"]),
  evidenceTypes: z.array(z.enum(["position", "visibility", "count", "flow", "visual"])),
  scope: z.literal("route"),
  enabled: z.boolean(),
  source: z.enum(["ai_suggested", "user_written"]),
  check: guardrailCheckSchema.optional(),
  viewports: z.array(z.string()).optional(),
});

const routeSchema = z.object({
  routeKey: z.string(),
  fullUrl: z.string(),
  query: z.string().nullable(),
  hash: z.string().nullable(),
});

/*
 * Snapshots are validated structurally, not field by field: they are produced
 * by our own extractor, and the failure worth catching is a record from an
 * older shape, not a malicious one. Elements written before `cssPosition`
 * existed are still valid — element-predicates.ts treats it as optional.
 */
const elementSchema = z.looseObject({
  fingerprint: fingerprintSchema,
  tag: z.string(),
  geometry: z.looseObject({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  visibility: z.looseObject({ display: z.string(), visibility: z.string(), opacity: z.number() }),
});

const snapshotSchema = z.looseObject({
  schemaVersion: z.literal(1),
  route: routeSchema,
  viewport: z.looseObject({ width: z.number(), height: z.number(), scrollY: z.number() }),
  readiness: z.looseObject({ majorNodeCount: z.number() }),
  elements: z.array(elementSchema),
  contentHierarchy: z.array(z.looseObject({ kind: z.string(), label: z.string(), order: z.number() })),
});

const findingSchema = z.looseObject({ ruleId: z.string(), elementFingerprint: fingerprintSchema });

const v2Schema = z.object({
  schemaVersion: z.literal(2),
  baselineId: z.string(),
  route: routeSchema,
  createdAt: z.string(),
  surface: z.enum(["chrome", "cli"]),
  captures: z
    .array(
      z.object({
        viewport: z.string().regex(/^\d+x\d+$/),
        screenshotPath: z.string(),
        snapshot: snapshotSchema,
        accessibilityFindings: z.array(findingSchema),
      }),
    )
    .min(1),
  guardrails: z.array(guardrailSchema),
});

const v1Schema = z.looseObject({
  schemaVersion: z.literal(1),
  baselineId: z.string(),
  route: routeSchema,
  createdAt: z.string(),
  screenshot: z.looseObject({ dataUrl: z.string() }),
  snapshot: snapshotSchema,
  guardrails: z.array(guardrailSchema),
  accessibilityFindings: z.array(findingSchema).optional(),
});

export type ParseResult =
  | { ok: true; record: BaselineRecordV2; migratedFromV1?: { screenshotDataUrl: string } }
  | { ok: false; error: string };

export function viewportLabel(snapshot: PageSnapshot): string {
  return `${snapshot.viewport.width}x${snapshot.viewport.height}`;
}

/**
 * Accepts a v2 record, or an extension v1 record (PRD AC-CLI-07). v1 carries
 * its screenshot inline; the caller writes it to disk at `screenshotPath`.
 */
export function parseBaselineRecord(raw: unknown, screenshotPathForV1?: (viewport: string) => string): ParseResult {
  const v2 = v2Schema.safeParse(raw);
  if (v2.success) return { ok: true, record: v2.data as unknown as BaselineRecordV2 };

  const v1 = v1Schema.safeParse(raw);
  if (v1.success) {
    const legacy = v1.data as unknown as BaselineRecord;
    const viewport = viewportLabel(legacy.snapshot);
    return {
      ok: true,
      migratedFromV1: { screenshotDataUrl: legacy.screenshot.dataUrl },
      record: {
        schemaVersion: 2,
        baselineId: legacy.baselineId,
        route: legacy.route,
        createdAt: legacy.createdAt,
        surface: "chrome",
        captures: [
          {
            viewport,
            screenshotPath: screenshotPathForV1?.(viewport) ?? `baselines/imported@${viewport}.jpg`,
            snapshot: legacy.snapshot,
            accessibilityFindings: legacy.accessibilityFindings ?? [],
          },
        ],
        guardrails: legacy.guardrails,
      },
    };
  }

  const issue = v2.error.issues[0];
  return {
    ok: false,
    error: issue ? `${issue.path.join(".") || "(root)"}: ${issue.message}` : "Unrecognised baseline record.",
  };
}
