/**
 * Builds the bench template: the RefLib app plus an approved baseline.
 *
 *   npm run bench:setup
 *
 * "Human intent" is set automatically and without choosing: every guardrail
 * candidate the code observes on the approved page, at every viewport, is
 * approved as MUST. Picking guardrails per task would inflate detection, so
 * the same contract is used for every run (measurement-plan 2.5).
 */

import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { observeGuardrailCandidates, type BaselineRecordV2, type Guardrail } from "../packages/core/src/index";
import { captureAll, launchBrowser, parseViewport, resolveRoute, type CaptureOk } from "../packages/cli/src/capture";
import { KEEPTHIS_GITIGNORE, Store } from "../packages/cli/src/store";
import { BENCH, DEV, TEMPLATE, VIEWPORTS, WORK, baselineHash, copyDir, startAppServer, stopProcess, waitForServer } from "./lib/common";

await rm(TEMPLATE, { recursive: true, force: true });
await mkdir(WORK, { recursive: true });
await copyDir(path.join(BENCH, "apps/reflib"), TEMPLATE);

const server = startAppServer(TEMPLATE);
try {
  await waitForServer();
  const store = new Store(TEMPLATE);
  await store.writeConfig({ schemaVersion: 1, devServer: DEV, viewports: VIEWPORTS, retryCap: 2 });
  await writeFile(store.p(".gitignore"), KEEPTHIS_GITIGNORE);

  const route = resolveRoute(DEV, "/");
  const browser = await launchBrowser();
  const outcomes = await captureAll(browser, route, VIEWPORTS.map(parseViewport));
  await browser.close();
  const failed = outcomes.find((o) => !o.ok);
  if (failed && !failed.ok) throw new Error(`Baseline capture failed at ${failed.viewport.label}: ${failed.reason}`);
  const captures = outcomes as CaptureOk[];

  const guardrails: Guardrail[] = captures.flatMap((cap) =>
    observeGuardrailCandidates(cap.snapshot, { maxCandidates: 5 }).map((g, i) => ({
      ...g,
      id: `${cap.viewport.label}-observed-${i}`,
      priority: "must" as const,
      enabled: true,
      viewports: [cap.viewport.label],
    })),
  );

  const baselineId = randomUUID();
  const record: BaselineRecordV2 = {
    schemaVersion: 2,
    baselineId,
    route,
    createdAt: new Date().toISOString(),
    surface: "cli",
    captures: captures.map((cap) => ({
      viewport: cap.viewport.label,
      screenshotPath: store.screenshotRelPath(route.routeKey, cap.viewport.label, baselineId),
      snapshot: cap.snapshot,
      accessibilityFindings: cap.accessibilityFindings,
    })),
    guardrails,
  };
  await store.writeBaseline(record, new Map(captures.map((cap) => [cap.viewport.label, cap.screenshot])));

  const summary = {
    createdAt: record.createdAt,
    app: "bench/apps/reflib",
    route: route.fullUrl,
    viewports: VIEWPORTS,
    baselineHash: await baselineHash(TEMPLATE),
    guardrails: guardrails.map((g) => ({ id: g.id, statement: g.statement, check: g.check })),
  };
  await writeFile(path.join(WORK, "template-summary.json"), JSON.stringify(summary, null, 2));
  console.log(`Template ready: ${TEMPLATE}`);
  console.log(`Baseline ${summary.baselineHash} · ${guardrails.length} guardrails (all MUST, auto-approved):`);
  for (const g of guardrails) console.log(`  ${g.id}  ${g.statement}`);
} finally {
  stopProcess(server);
}
