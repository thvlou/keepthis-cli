/**
 * `keepthis guardrails …` (CLI-07) and the review step for AI-translated
 * checks (MJ-11, D-13). Listing is read-only; every change is people-only.
 */

import { randomUUID } from "node:crypto";
import { select } from "@inquirer/prompts";
import { previewCheck, type BaselineRecordV2, type GuardrailCheck, type GuardrailPriority } from "@keepthis/core";
import { resolveRoute } from "../capture";
import { KeepThisError, requireInteractive } from "../errors";
import { c } from "../format";
import { Store, requireProjectRoot } from "../store";

async function load(routeArg: string | undefined): Promise<{ store: Store; record: BaselineRecordV2 }> {
  const store = new Store(requireProjectRoot());
  const config = await store.readConfig();
  const route = resolveRoute(config.devServer, routeArg ?? "/");
  const record = await store.readBaseline(route.routeKey);
  if (!record) throw new KeepThisError("NO_BASELINE", `No baseline for ${route.routeKey}.`);
  return { store, record };
}

export function describeCheck(check: GuardrailCheck | undefined): string {
  if (!check) return "no code check (manual review)";
  switch (check.kind) {
    case "reachable_without_scroll":
    case "section_present":
      return `${check.kind} · ${JSON.stringify(check.target)}`;
    case "min_visible_content":
      return `first-screen content ≥ ${check.n}`;
    case "max_first_viewport_controls":
      return `first-screen controls ≤ ${check.n}`;
    case "section_order":
      return `section order = ${check.signature}`;
  }
}

export async function listGuardrails(routeArg: string | undefined): Promise<void> {
  const { store, record } = await load(routeArg);
  console.log(c.bold(`GUARDRAILS  ${record.route.routeKey}`));
  for (const g of record.guardrails) {
    const state = g.enabled ? c.green("ON ") : c.dim("OFF");
    console.log(`  ${state} ${g.priority.toUpperCase().padEnd(6)} ${g.statement}`);
    console.log(c.dim(`      id ${g.id} · ${g.viewports?.join(",") ?? "all viewports"} · ${describeCheck(g.check)}`));
  }
  const pending = await store.readProposals(record.route.routeKey);
  if (pending.length > 0) console.log(c.yellow(`\n  ${pending.length} AI-translated check(s) waiting — run \`keepthis guardrails review\``));
}

async function mutate(routeArg: string | undefined, action: string, fn: (record: BaselineRecordV2) => void): Promise<void> {
  requireInteractive(`guardrails ${action}`);
  const { store, record } = await load(routeArg);
  fn(record);
  await store.writeGuardrails(record);
  console.log(`${c.green("✓")} Guardrails updated.`);
}

function find(record: BaselineRecordV2, id: string) {
  const g = record.guardrails.find((x) => x.id === id);
  if (!g) throw new KeepThisError("INVALID_INPUT", `No guardrail with id ${id}. See \`keepthis guardrails\`.`);
  return g;
}

export const toggleGuardrail = (id: string, route?: string) =>
  mutate(route, "toggle", (r) => {
    const g = find(r, id);
    g.enabled = !g.enabled;
  });

export const setPriority = (id: string, priority: string, route?: string) => {
  if (priority !== "must" && priority !== "should") throw new KeepThisError("INVALID_INPUT", "Priority must be must or should.");
  return mutate(route, "priority", (r) => {
    find(r, id).priority = priority as GuardrailPriority;
  });
};

export const addGuardrail = (statement: string, opts: { route?: string; should?: boolean }) =>
  mutate(opts.route, "add", (r) => {
    r.guardrails.push({
      id: `user-${randomUUID().slice(0, 8)}`,
      statement,
      priority: opts.should ? "should" : "must",
      evidenceTypes: [],
      scope: "route",
      enabled: true,
      source: "user_written",
    });
  });

export const removeGuardrail = (id: string, route?: string) =>
  mutate(route, "remove", (r) => {
    find(r, id);
    r.guardrails = r.guardrails.filter((g) => g.id !== id);
  });

/**
 * MJ-11: an AI-translated check only starts judging after a person has seen
 * what it measures on the approved page right now and agreed.
 */
export async function reviewProposals(routeArg: string | undefined): Promise<void> {
  requireInteractive("guardrails review");
  const { store, record } = await load(routeArg);
  const pending = await store.readProposals(record.route.routeKey);
  if (pending.length === 0) {
    console.log("No pending proposals.");
    return;
  }
  const remaining = [];
  for (const proposal of pending) {
    console.log(`\n${c.bold("PROPOSED CHECK")}  ${proposal.statement}`);
    console.log(c.dim(`  translated by the agent as: ${describeCheck(proposal.check)}`));
    for (const cap of record.captures) {
      if (proposal.viewports && !proposal.viewports.includes(cap.viewport)) continue;
      const preview = previewCheck(proposal.check, cap.snapshot);
      console.log(`  ${cap.viewport}  on the approved baseline: ${preview.measured} → ${preview.holds ? c.green("holds") : c.red("would fail")}`);
    }
    const decision = await select<GuardrailPriority | "reject" | "later">({
      message: "이 검사 조건이 의도와 맞나요?",
      choices: [
        { name: "Approve as MUST", value: "must" },
        { name: "Approve as SHOULD", value: "should" },
        { name: "Reject", value: "reject" },
        { name: "Decide later", value: "later" },
      ],
    });
    if (decision === "later") {
      remaining.push(proposal);
      continue;
    }
    if (decision === "reject") continue;
    // A statement the user already wrote gains a check; otherwise it becomes a new guardrail.
    const existing = record.guardrails.find((g) => g.statement === proposal.statement && !g.check);
    if (existing) {
      existing.check = proposal.check;
      existing.priority = decision;
      if (proposal.viewports) existing.viewports = proposal.viewports;
    } else {
      record.guardrails.push({
        id: `ai-${proposal.id}`,
        statement: proposal.statement,
        priority: decision,
        evidenceTypes: [],
        scope: "route",
        enabled: true,
        source: "ai_suggested",
        check: proposal.check,
        viewports: proposal.viewports,
      });
    }
  }
  await store.writeGuardrails(record);
  await store.writeProposals(record.route.routeKey, remaining);
  console.log(`${c.green("✓")} Review saved.`);
}
