import { describe, expect, it } from "vitest";
import type { CheckResult, Verdict } from "@keepthis/core";
import { decideHook, parseHookInput, violationSignature } from "./hook";

function verdict(result: Verdict["result"], priority: Verdict["priority"] = "must", id = "g1"): Verdict {
  return {
    guardrailId: id,
    statement: "첫 화면에 주요 콘텐츠가 9개 이상 보인다",
    priority,
    result,
    title: "Approved content pushed off the first screen",
    evidence: [{ evidenceId: "diff-1", statement: "Approved content items still in the first screen: 3 (required at least 9)", before: "9", current: "3", delta: "-6" }],
  };
}

function result(verdicts: Verdict[], status: CheckResult["status"] = "violation"): CheckResult {
  return {
    routeKey: "http://127.0.0.1:4173",
    fullUrl: "http://127.0.0.1:4173/",
    checkedAt: "t",
    status,
    mustViolated: verdicts.some((v) => v.result === "violated" && v.priority === "must"),
    viewports: [
      {
        viewport: "1440x900",
        comparable: true,
        verdicts,
        removedElements: [],
        removedUnnamedCount: 0,
        firstViewportImpact: [],
        diff: { routeKey: "r", viewport: { baseline: { width: 1440, height: 900 }, current: { width: 1440, height: 900 }, comparable: true }, changes: [] },
        accessibility: null,
      },
    ],
  };
}

const fresh = { sessionId: null, signature: null, count: 0, total: 0 };

describe("decideHook", () => {
  it("lets the agent stop when every guardrail held", () => {
    const { output, nextSession } = decideHook([result([verdict("held")], "pass")], { session_id: "s" }, fresh, 2);
    expect("decision" in output).toBe(false);
    expect(output.systemMessage).toContain("✓");
    expect(nextSession.count).toBe(0);
  });

  it("blocks on a must violation with measured numbers in the reason", () => {
    const { output, nextSession } = decideHook([result([verdict("violated")])], { session_id: "s" }, fresh, 2);
    expect("decision" in output && output.decision).toBe("block");
    expect("reason" in output && output.reason).toContain("9 → 3");
    expect("reason" in output && output.reason).toContain("Do not delete existing navigation");
    expect(nextSession.count).toBe(1);
  });

  it("never blocks on a should violation", () => {
    const { output } = decideHook([result([verdict("violated", "should")])], { session_id: "s" }, fresh, 2);
    expect("decision" in output).toBe(false);
  });

  it("hands over to the user after the retry cap (AC-CLI-03)", () => {
    const results = [result([verdict("violated")])];
    const sig = violationSignature(results);
    const { output } = decideHook(results, { session_id: "s" }, { sessionId: "s", signature: sig, count: 2 }, 2);
    expect("decision" in output).toBe(false);
    expect(output.systemMessage).toContain("Handing over");
  });

  it("hands over when violations keep changing (overall cap = 2 × retryCap)", () => {
    const results = [result([verdict("violated", "must", "g3")])];
    const { output } = decideHook(results, { session_id: "s" }, { sessionId: "s", signature: "other", count: 1, total: 4 }, 2);
    expect("decision" in output).toBe(false);
  });

  it("starts counting again for a different violation or session", () => {
    const results = [result([verdict("violated", "must", "g2")])];
    const { output } = decideHook(results, { session_id: "s" }, { sessionId: "s", signature: "other", count: 2 }, 2);
    expect("decision" in output && output.decision).toBe("block");
  });

  it("does not block when nothing could be judged", () => {
    const { output } = decideHook([result([], "unmeasurable")], { session_id: "s" }, fresh, 2);
    expect("decision" in output).toBe(false);
  });

  it("tolerates a missing or malformed payload", () => {
    expect(parseHookInput("")).toEqual({});
    expect(parseHookInput("not json")).toEqual({});
    expect(parseHookInput('{"session_id":"x","stop_hook_active":true}')).toEqual({ session_id: "x", stop_hook_active: true });
  });
});
