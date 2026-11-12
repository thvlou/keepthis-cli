/**
 * Claude Code Stop hook (PRD AG-01, AG-04, AC-CLI-01, AC-CLI-03).
 *
 * Claude Code runs `keepthis check --hook` when the agent is about to end its
 * turn and passes a JSON payload on stdin. Printing
 * `{"decision":"block","reason":...}` keeps the agent working with `reason`
 * as its next instruction; anything else lets it stop.
 *
 * Only a "must" violation blocks. Unmeasurable pages, should-violations and
 * routes without guardrails never block — a false block costs the user an
 * unwanted edit, which is worse than a missed one the next check will catch.
 */

import type { CheckResult } from "@keepthis/core";
import { agentViolationMessage, oneLine } from "./format";
import type { HookSession } from "./store";

export type HookInput = { session_id?: string; transcript_path?: string; stop_hook_active?: boolean };

export type HookOutput =
  | { decision: "block"; reason: string; systemMessage?: string }
  | { systemMessage: string };

export function parseHookInput(raw: string): HookInput {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as HookInput) : {};
  } catch {
    return {};
  }
}

/** Identifies "the same violation" across consecutive stops. */
export function violationSignature(results: CheckResult[]): string | null {
  const parts = results.flatMap((r) =>
    r.viewports.flatMap((v) =>
      v.verdicts.filter((x) => x.result === "violated" && x.priority === "must").map((x) => `${r.routeKey}|${v.viewport}|${x.guardrailId}`),
    ),
  );
  return parts.length > 0 ? parts.sort().join(";") : null;
}

export function decideHook(
  results: CheckResult[],
  input: HookInput,
  session: HookSession,
  retryCap: number,
): { output: HookOutput; nextSession: HookSession } {
  const sessionId = input.session_id ?? null;
  const signature = violationSignature(results);

  if (!signature) {
    return {
      output: { systemMessage: oneLine(results) },
      nextSession: { sessionId, signature: null, count: 0, total: 0 },
    };
  }

  const sameAsBefore = session.sessionId === sessionId && session.signature === signature;
  const count = sameAsBefore ? session.count : 0;
  // Consecutive blocks in this session regardless of which guardrail: a fix
  // that trades one violation for another must not keep the agent looping.
  const total = session.sessionId === sessionId ? (session.total ?? session.count) : 0;

  if (count >= retryCap || total >= retryCap * 2) {
    // AG-04: the agent has tried and the same guardrail is still broken.
    // Stop forcing it; the user decides whether to fix by hand or accept.
    return {
      output: {
        systemMessage: `KeepThis: must guardrails are still violated after ${Math.max(count, total)} attempt(s). Handing over to you — run \`keepthis report\` to review, or \`keepthis accept\` if the change is intended.`,
      },
      nextSession: { sessionId, signature, count, total },
    };
  }

  return {
    output: {
      decision: "block",
      reason: agentViolationMessage(results),
      systemMessage: `${oneLine(results)} — asking the agent to fix (attempt ${count + 1}/${retryCap})`,
    },
    nextSession: { sessionId, signature, count: count + 1, total: total + 1 },
  };
}
