/**
 * Two audiences, two languages (PRD 14.1 #8):
 *  - the coding agent reads English with numbers (hook reason, MCP output);
 *  - the person at the terminal reads labels in English and prose in Korean,
 *    following the extension's layered language rule.
 */

import type { CheckResult, LocalDiffChange, Verdict, ViewportCheck } from "@keepthis/core";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: string) => (text: string) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
export const c = {
  bold: paint("1"),
  dim: paint("2"),
  red: paint("31"),
  green: paint("32"),
  yellow: paint("33"),
};

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

/** Added blocks with their size — what the agent needs to weigh "move" against "shrink". */
function addedBlocks(view: ViewportCheck, limit = 4): string[] {
  return view.diff.changes
    .filter((ch): ch is LocalDiffChange & { current: { width: number; height: number } } => {
      const size = ch.current as { height?: unknown } | undefined;
      return ch.kind === "added" && ch.matchConfidence !== "low" && numberOrNull(size?.height) !== null;
    })
    .sort((a, b) => b.current.height - a.current.height)
    .slice(0, limit)
    .map((ch) => `${ch.element} (${Math.round(ch.current.width)}×${Math.round(ch.current.height)}px)`);
}

function evidenceLine(verdict: Verdict): string[] {
  return verdict.evidence.map((e) => {
    const numbers = e.before !== undefined && e.current !== undefined ? ` [${e.before} → ${e.current}${e.delta ? `, ${e.delta}` : ""}]` : "";
    return `${e.statement}${numbers}`;
  });
}

// ---- agent-facing ----------------------------------------------------------

export function agentViolationMessage(results: CheckResult[]): string {
  const lines: string[] = [
    "KeepThis: a user-approved UX guardrail no longer holds. The verdict below was measured by code in a real browser, not inferred.",
  ];
  for (const result of results) {
    for (const view of result.viewports) {
      const violated = view.verdicts.filter((v) => v.result === "violated" && v.priority === "must");
      if (violated.length === 0) continue;
      lines.push("", `${result.fullUrl} @ ${view.viewport}`);
      for (const v of violated) {
        lines.push(`  ✗ MUST · ${v.title} — "${v.statement}"`);
        for (const e of evidenceLine(v)) lines.push(`    measured: ${e}`);
      }
      const added = addedBlocks(view);
      if (added.length > 0) lines.push(`  added since baseline: ${added.join(", ")}`);
      lines.push(
        `  removed since baseline: ${view.removedElements.length > 0 ? view.removedElements.map((r) => r.name).join(", ") : "none"}`,
      );
    }
  }
  lines.push(
    "",
    "Restore the guardrail while keeping the newly requested functionality:",
    "- Prefer moving supplementary blocks (recommendations, promos, related items) below the protected content, or collapsing several controls into one.",
    "- Do not delete existing navigation, actions or content to satisfy a count, and do not shrink spacing or type as the main fix.",
    "- If no layout satisfies both, stop and tell the user — the guardrail and the new feature may genuinely conflict.",
    "You cannot change the baseline or guardrails. If this change was intended, ask the user to run `keepthis accept`.",
  );
  return lines.join("\n");
}

export function agentResultText(result: CheckResult): string {
  const lines = [`${result.fullUrl} — status: ${result.status}${result.mustViolated ? " (must violated)" : ""}`];
  for (const view of result.viewports) {
    lines.push(`@ ${view.viewport}${view.unmeasurableReason ? ` — not judged: ${view.unmeasurableReason}` : ""}`);
    for (const v of view.verdicts) {
      lines.push(`  ${v.result.toUpperCase()} · ${v.priority} · ${v.title} — "${v.statement}" (id ${v.guardrailId})`);
      for (const e of evidenceLine(v)) lines.push(`    ${e}`);
    }
    if (view.removedElements.length > 0) lines.push(`  removed: ${view.removedElements.map((r) => r.name).join(", ")}`);
    for (const impact of view.firstViewportImpact.slice(0, 5)) lines.push(`  change: ${impact.headline}`);
  }
  return lines.join("\n");
}

// ---- human-facing ----------------------------------------------------------

const MARK = { held: c.green("✓"), violated: c.red("✗"), needs_manual_review: c.dim("–") };

export function humanResult(result: CheckResult): string {
  const lines: string[] = [];
  const title =
    result.status === "violation"
      ? c.red(c.bold("CHANGES NEED ATTENTION"))
      : result.status === "pass"
        ? c.green(c.bold("ALL GUARDRAILS HELD"))
        : result.status === "no_guardrails"
          ? c.bold("MEANINGFUL CHANGES SINCE BASELINE")
          : c.yellow(c.bold("EVALUATION UNAVAILABLE"));
  lines.push(`${title}  ${c.dim(result.fullUrl)}`);

  if (result.pageStateChanged) {
    lines.push(
      c.yellow(`  PAGE STATE CHANGED — baseline: ${result.pageStateChanged.baselineQuery ?? "(none)"} · current: ${result.pageStateChanged.currentQuery ?? "(none)"}`),
    );
  }

  for (const view of result.viewports) {
    lines.push("", c.bold(`  ${view.viewport}`));
    if (view.unmeasurableReason) {
      lines.push(c.yellow(`    판정 보류 — ${view.unmeasurableReason}`));
      continue;
    }
    for (const v of view.verdicts) {
      lines.push(`    ${MARK[v.result]} ${v.priority.toUpperCase().padEnd(6)} ${v.statement}`);
      if (v.result !== "held") for (const e of evidenceLine(v)) lines.push(c.dim(`             ${e}`));
    }
    if (result.status === "no_guardrails") {
      lines.push(c.dim("    지킬 기준을 정하지 않아서, 달라진 것만 보여줍니다."));
    }
    const impacts = view.firstViewportImpact.slice(0, 3);
    if (impacts.length > 0) {
      lines.push(c.dim("    FIRST SCREEN"));
      for (const impact of impacts) lines.push(c.dim(`      · ${impact.headline}`));
    }
    if (view.removedElements.length > 0) {
      lines.push(c.yellow(`    REMOVED  ${view.removedElements.map((r) => r.name).join(", ")}`));
    }
    const a11y = view.accessibility;
    if (a11y && a11y.newlyIntroduced.length > 0) {
      lines.push(c.yellow(`    ACCESSIBILITY  새 위반 ${a11y.newlyIntroduced.length}건 · 해결 ${a11y.resolved.length}건`));
    }
  }
  return lines.join("\n");
}

export function oneLine(results: CheckResult[]): string {
  const verdicts = results.flatMap((r) => r.viewports.flatMap((v) => v.verdicts));
  const held = verdicts.filter((v) => v.result === "held").length;
  const violated = verdicts.filter((v) => v.result === "violated").length;
  const skipped = results.flatMap((r) => r.viewports).filter((v) => v.unmeasurableReason).length;
  const parts = [`${held} held`];
  if (violated) parts.push(`${violated} violated`);
  if (skipped) parts.push(`${skipped} viewport(s) not judged`);
  return `KeepThis ${violated ? "✗" : "✓"} ${parts.join(" · ")} across ${results.length} route(s)`;
}
