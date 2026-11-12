/**
 * `keepthis check [route] [--json] [--hook]` (CLI-03..05).
 *
 * The hook path must never crash the agent's session: any setup failure is
 * reported as a systemMessage and the agent is allowed to stop.
 */

import type { BaselineRecordV2, CheckResult } from "@keepthis/core";
import { launchBrowser, resolveRoute } from "../capture";
import { EXIT, KeepThisError } from "../errors";
import { humanResult } from "../format";
import { decideHook, parseHookInput, type HookOutput } from "../hook";
import { newTimings, recordCheck, type Timings } from "../metrics";
import { checkRoute } from "../run-check";
import { Store, findProjectRoot } from "../store";

export type CheckOptions = { json?: boolean; hook?: boolean };

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export async function selectBaselines(store: Store, routeArg: string | undefined): Promise<BaselineRecordV2[]> {
  if (!routeArg) return store.listBaselines();
  const config = await store.readConfig();
  const route = resolveRoute(config.devServer, routeArg);
  const record = await store.readBaseline(route.routeKey);
  if (!record) throw new KeepThisError("NO_BASELINE", `No baseline for ${route.routeKey}. Run \`keepthis baseline ${routeArg}\` first.`);
  return [record];
}

export async function checkAll(store: Store, records: BaselineRecordV2[], timings?: Timings): Promise<CheckResult[]> {
  if (records.length === 0) return [];
  const launched = performance.now();
  const browser = await launchBrowser();
  if (timings) timings.launchMs = Math.round(performance.now() - launched);
  try {
    const results: CheckResult[] = [];
    for (const record of records) results.push(await checkRoute(store, record, browser, timings));
    return results;
  } finally {
    await browser.close();
  }
}

export function exitCodeFor(results: CheckResult[]): number {
  if (results.some((r) => r.mustViolated)) return EXIT.mustViolated;
  if (results.some((r) => r.status === "unmeasurable")) return EXIT.unmeasurable;
  return EXIT.pass;
}

async function runHook(): Promise<number> {
  const input = parseHookInput(await readStdin());
  const root = findProjectRoot();
  // Not a KeepThis project, or nothing approved yet: stay out of the way.
  if (!root) return EXIT.pass;
  const store = new Store(root);
  const started = performance.now();
  const timings = newTimings();
  const meta = { sessionId: input.session_id ?? null, transcriptPath: input.transcript_path ?? null };
  try {
    const config = await store.readConfig();
    const records = await store.listBaselines();
    if (records.length === 0) return EXIT.pass;
    const results = await checkAll(store, records, timings);
    const session = await store.readHookSession();
    const { output, nextSession } = decideHook(results, input, session, config.retryCap);
    await store.writeHookSession(nextSession);
    process.stdout.write(JSON.stringify(output));
    await recordCheck(store, {
      trigger: "hook",
      totalMs: Math.round(performance.now() - started),
      timings,
      results,
      decision: hookDecision(output),
      attempt: nextSession.count,
      ...meta,
    }).catch(() => undefined);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stdout.write(JSON.stringify({ systemMessage: `KeepThis could not check this turn: ${message}` }));
    await recordCheck(store, { trigger: "hook", totalMs: Math.round(performance.now() - started), timings, results: [], decision: "error", error: message, ...meta }).catch(
      () => undefined,
    );
  }
  // The decision travels in the JSON above; exit 0 so Claude Code reads it.
  return EXIT.pass;
}

function hookDecision(output: HookOutput): "block" | "pass" | "handover" {
  if ("decision" in output) return "block";
  return output.systemMessage.includes("Handing over") ? "handover" : "pass";
}

export async function runCheck(routeArg: string | undefined, opts: CheckOptions): Promise<number> {
  if (opts.hook) return runHook();

  const root = findProjectRoot();
  if (!root) throw new KeepThisError("NOT_INITIALISED", "No .keepthis/ found. Run `keepthis init` first.");
  const store = new Store(root);
  const records = await selectBaselines(store, routeArg);
  if (records.length === 0) {
    if (opts.json) process.stdout.write("[]\n");
    else console.log("No baselines yet. Run `keepthis baseline /` once the page looks right.");
    return EXIT.pass;
  }
  const started = performance.now();
  const timings = newTimings();
  const results = await checkAll(store, records, timings);
  await recordCheck(store, { trigger: "cli", totalMs: Math.round(performance.now() - started), timings, results }).catch(() => undefined);
  if (opts.json) process.stdout.write(JSON.stringify(results, null, 2) + "\n");
  else {
    console.log(results.map(humanResult).join("\n\n"));
    console.log(`\nReport: keepthis report${routeArg ? ` ${routeArg}` : ""}`);
  }
  return exitCodeFor(results);
}
