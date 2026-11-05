/**
 * `keepthis baseline [route]` (CLI-02) and `keepthis accept [route]` (CLI-06).
 * Both replace the approved contract, so both are people-only (D-11).
 */

import { randomUUID } from "node:crypto";
import { checkbox, confirm, input } from "@inquirer/prompts";
import { observeGuardrailCandidates, previewCheck, type BaselineRecordV2, type Guardrail } from "@keepthis/core";
import { captureAll, launchBrowser, parseViewport, resolveRoute, type CaptureOk } from "../capture";
import { KeepThisError, requireInteractive } from "../errors";
import { c } from "../format";
import { Store, requireProjectRoot } from "../store";

/** Captures every viewport or fails as a whole — nothing partial is ever saved. */
async function captureOrThrow(url: string, viewportLabels: string[], store: Store): Promise<{ captures: CaptureOk[]; routeKey: string }> {
  const config = await store.readConfig();
  const route = resolveRoute(config.devServer, url);
  const browser = await launchBrowser();
  try {
    process.stdout.write(c.dim(`Capturing ${route.fullUrl} at ${viewportLabels.join(", ")} …\n`));
    const outcomes = await captureAll(browser, route, viewportLabels.map(parseViewport));
    const failed = outcomes.find((o) => !o.ok);
    if (failed && !failed.ok) throw new KeepThisError(failed.code, `${failed.viewport.label}: ${failed.reason}`);
    return { captures: outcomes as CaptureOk[], routeKey: route.routeKey };
  } finally {
    await browser.close();
  }
}

function buildRecord(store: Store, captures: CaptureOk[], guardrails: Guardrail[]): { record: BaselineRecordV2; shots: Map<string, Uint8Array> } {
  const first = captures[0];
  if (!first) throw new KeepThisError("INVALID_INPUT", "No viewport captured.");
  const baselineId = randomUUID();
  const route = first.snapshot.route;
  const shots = new Map<string, Uint8Array>();
  const record: BaselineRecordV2 = {
    schemaVersion: 2,
    baselineId,
    route,
    createdAt: new Date().toISOString(),
    surface: "cli",
    captures: captures.map((cap) => {
      shots.set(cap.viewport.label, cap.screenshot);
      return {
        viewport: cap.viewport.label,
        screenshotPath: store.screenshotRelPath(route.routeKey, cap.viewport.label, baselineId),
        snapshot: cap.snapshot,
        accessibilityFindings: cap.accessibilityFindings,
      };
    }),
    guardrails,
  };
  return { record, shots };
}

/** D-08: candidates are observed by code; the primary viewport's top two start checked. */
function candidatesFor(captures: CaptureOk[]): Array<{ guardrail: Guardrail; checked: boolean }> {
  return captures.flatMap((cap, viewportIndex) =>
    observeGuardrailCandidates(cap.snapshot, { maxCandidates: 5 }).map((g, i) => ({
      guardrail: { ...g, id: `${cap.viewport.label}-observed-${i}`, viewports: [cap.viewport.label], enabled: true },
      checked: viewportIndex === 0 && i < 2,
    })),
  );
}

export async function runBaseline(routeArg: string | undefined): Promise<void> {
  requireInteractive("baseline");
  const store = new Store(requireProjectRoot());
  const config = await store.readConfig();
  const route = resolveRoute(config.devServer, routeArg ?? "/");

  const existing = await store.readBaseline(route.routeKey);
  if (existing) {
    const replace = await confirm({
      message: `${route.routeKey}에는 이미 Baseline이 있습니다. 지금 화면으로 교체할까요? (Guardrail도 새로 고릅니다)`,
      default: false,
    });
    if (!replace) throw new KeepThisError("CANCELLED", "기존 Baseline을 그대로 두었습니다.");
  }

  const { captures } = await captureOrThrow(route.fullUrl, config.viewports, store);

  console.log(`\n${c.bold("BASELINE CAPTURED")}  지금 이 화면에서 실제로 관찰된 사실입니다. 지켜야 할 것만 남기세요.`);
  const candidates = candidatesFor(captures);
  const chosen =
    candidates.length === 0
      ? []
      : await checkbox({
          message: "Guardrails",
          pageSize: 14,
          choices: candidates.map((cand) => ({
            name: `[${cand.guardrail.viewports?.[0]}] ${cand.guardrail.statement}`,
            value: cand.guardrail,
            checked: cand.checked,
          })),
        });

  const own: Guardrail[] = [];
  for (;;) {
    const statement = (await input({ message: "직접 추가할 Guardrail (Enter로 건너뛰기)", default: "" })).trim();
    if (!statement) break;
    own.push({
      id: `user-${randomUUID().slice(0, 8)}`,
      statement,
      priority: "must",
      evidenceTypes: [],
      scope: "route",
      enabled: true,
      source: "user_written",
    });
    console.log(
      c.dim("  이 문장은 아직 코드가 검사할 수 없어 '수동 확인'으로 표시됩니다. 에이전트가 검사 조건을 제안하면 `keepthis guardrails review`로 승인하세요."),
    );
  }

  const { record, shots } = buildRecord(store, captures, [...chosen, ...own]);
  await store.writeBaseline(record, shots);
  await store.writeHookSession({ sessionId: null, signature: null, count: 0 });
  console.log(
    `\n${c.green("✓")} Baseline saved · ${record.guardrails.length} guardrail(s) · ${record.captures.map((x) => x.viewport).join(", ")}`,
  );
  console.log(c.dim("  이제 에이전트가 작업을 마칠 때마다 이 기준으로 자동 확인합니다."));
}

export async function runAccept(routeArg: string | undefined): Promise<void> {
  requireInteractive("accept");
  const store = new Store(requireProjectRoot());
  const config = await store.readConfig();
  const route = resolveRoute(config.devServer, routeArg ?? "/");
  const existing = await store.readBaseline(route.routeKey);
  if (!existing) throw new KeepThisError("NO_BASELINE", `No baseline for ${route.routeKey}. Run \`keepthis baseline\` first.`);

  // D-02 / FR-17: say plainly that the whole page becomes the new baseline.
  const ok = await confirm({
    message:
      "현재 페이지 전체가 새 Baseline이 됩니다. 선택한 이슈뿐 아니라 지금 화면의 다른 변화도 모두 포함됩니다. Guardrail은 그대로 유지됩니다. 계속할까요?",
    default: false,
  });
  if (!ok) throw new KeepThisError("CANCELLED", "취소했습니다. 기존 Baseline은 그대로입니다.");

  const { captures } = await captureOrThrow(route.fullUrl, existing.captures.map((x) => x.viewport), store);

  // A code check keeps the threshold it was approved with. If the accepted
  // page no longer meets it, every later check would fail immediately — so
  // the person decides, guardrail by guardrail, instead of the tool.
  const failing = existing.guardrails.filter((g) => {
    if (!g.enabled || !g.check) return false;
    return captures.some(
      (cap) => (!g.viewports || g.viewports.includes(cap.viewport.label)) && !previewCheck(g.check!, cap.snapshot).holds,
    );
  });
  let guardrails = existing.guardrails;
  if (failing.length > 0) {
    console.log(c.yellow(`\n새 화면에서는 지켜지지 않는 Guardrail이 ${failing.length}개 있습니다.`));
    const keep = await checkbox({
      message: "계속 켜 둘 Guardrail (해제하면 꺼짐 — 삭제되지는 않습니다)",
      choices: failing.map((g) => ({ name: g.statement, value: g.id, checked: false })),
    });
    guardrails = existing.guardrails.map((g) => (failing.includes(g) && !keep.includes(g.id) ? { ...g, enabled: false } : g));
  }

  const { record, shots } = buildRecord(store, captures, guardrails);
  await store.writeBaseline(record, shots);
  await store.writeHookSession({ sessionId: null, signature: null, count: 0 });
  console.log(`${c.green("✓")} New baseline approved for ${route.routeKey} (${record.baselineId.slice(0, 8)})`);
}
