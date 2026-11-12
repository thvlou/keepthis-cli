/**
 * keepthis-mcp — KeepThis as tools for a coding agent (PRD AG-02, AG-08).
 *
 * D-11: nothing here can change the approved baseline or the active
 * guardrails. `propose_guardrail_check` only writes to a pending queue that a
 * person reviews with `keepthis guardrails review`.
 *
 * D-13: the agent is the translator. It reads measurements here, explains
 * and fixes them in its own words, and may translate a free-text guardrail
 * into a check — but the verdict always comes from code.
 */

import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  countInFirstViewport,
  createContentItemPredicate,
  describeElement,
  documentY,
  guardrailCheckSchema,
  hierarchySignature,
  isInFirstViewport,
  isInteractive,
  previewCheck,
  type BaselineRecordV2,
} from "@keepthis/core";
import { resolveRoute } from "./capture";
import { checkAll } from "./commands/check";
import { describeCheck } from "./commands/guardrails";
import { agentResultText } from "./format";
import { newTimings, recordCheck } from "./metrics";
import { Store, requireProjectRoot, type Proposal } from "./store";

const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });
const routeInput = { route: z.string().optional().describe('Path such as "/" or "/discover". Omit for every route with a baseline.') };

async function records(route: string | undefined): Promise<{ store: Store; list: BaselineRecordV2[] }> {
  const store = new Store(requireProjectRoot());
  if (!route) return { store, list: await store.listBaselines() };
  const config = await store.readConfig();
  const record = await store.readBaseline(resolveRoute(config.devServer, route).routeKey);
  return { store, list: record ? [record] : [] };
}

async function safely(fn: () => Promise<ReturnType<typeof text>>) {
  try {
    return await fn();
  } catch (err) {
    return { ...text(`KeepThis error: ${err instanceof Error ? err.message : String(err)}`), isError: true };
  }
}

const server = new McpServer({ name: "keepthis", version: "0.1.0" });

server.registerTool(
  "list_guardrails",
  {
    title: "List approved UX guardrails",
    description:
      "Read the UX guardrails the user approved for this project's pages. Read these before changing a page so you know what must keep holding. Read-only.",
    inputSchema: routeInput,
    annotations: { readOnlyHint: true },
  },
  ({ route }) =>
    safely(async () => {
      const { list } = await records(route);
      if (list.length === 0) return text("No baselines yet. The user creates one with `keepthis baseline`.");
      const lines = list.flatMap((r) => [
        `${r.route.fullUrl} (baseline ${r.createdAt})`,
        ...r.guardrails.map(
          (g) =>
            `  [${g.enabled ? "on" : "off"}] ${g.priority.toUpperCase()} id=${g.id} "${g.statement}" — ${describeCheck(g.check)}${g.viewports ? ` @ ${g.viewports.join(",")}` : ""}`,
        ),
      ]);
      return text(lines.join("\n"));
    }),
);

server.registerTool(
  "check",
  {
    title: "Check the page against its approved baseline",
    description:
      "Render the page in a real browser at every approved viewport and judge each guardrail with code. Returns held/violated with before → current measurements. Use it after a UI change and before finishing.",
    inputSchema: routeInput,
    annotations: { readOnlyHint: true },
  },
  ({ route }) =>
    safely(async () => {
      const { store, list } = await records(route);
      if (list.length === 0) return text("No baseline to check against.");
      const started = performance.now();
      const timings = newTimings();
      const results = await checkAll(store, list, timings);
      await recordCheck(store, { trigger: "mcp", totalMs: Math.round(performance.now() - started), timings, results }).catch(() => undefined);
      return text(results.map(agentResultText).join("\n\n"));
    }),
);

server.registerTool(
  "get_last_result",
  {
    title: "Last check result",
    description: "The most recent check result for a route, without re-rendering the page. Read-only.",
    inputSchema: routeInput,
    annotations: { readOnlyHint: true },
  },
  ({ route }) =>
    safely(async () => {
      const { store, list } = await records(route);
      const results = (await Promise.all(list.map((r) => store.readLastCheck(r.route.routeKey)))).filter((r) => r !== null);
      return text(results.length ? results.map(agentResultText).join("\n\n") : "No check has run yet.");
    }),
);

server.registerTool(
  "get_page_structure",
  {
    title: "Approved page structure",
    description:
      "Elements and measurements of the approved baseline, with the fingerprint each element is matched by. Use it to translate a free-text guardrail into a check for propose_guardrail_check. Read-only.",
    inputSchema: { route: z.string().default("/").describe('Path such as "/"') },
    annotations: { readOnlyHint: true },
  },
  ({ route }) =>
    safely(async () => {
      const { list } = await records(route);
      const record = list[0];
      if (!record) return text("No baseline for this route.");
      const lines: string[] = [];
      for (const cap of record.captures) {
        const s = cap.snapshot;
        const vp = { height: s.viewport.height, scrollY: s.viewport.scrollY };
        lines.push(
          `@ ${cap.viewport}: first-screen content items ${countInFirstViewport(s.elements, vp, createContentItemPredicate(s.elements))}, first-screen controls ${countInFirstViewport(s.elements, vp, isInteractive)}, section order "${hierarchySignature(s.contentHierarchy)}"`,
        );
        const notable = s.elements
          .filter((el) => el.fingerprint.strategy !== "structural" && (el.headingLevel !== null || isInteractive(el) || el.fingerprint.strategy === "testid"))
          .slice(0, 80);
        for (const el of notable) {
          lines.push(
            `  ${describeElement(el)} · ${el.tag}${el.headingLevel ? ` h${el.headingLevel}` : ""} · top ${Math.round(documentY(el, vp))}px${isInFirstViewport(el, vp) ? " · first screen" : ""} · fingerprint ${JSON.stringify(el.fingerprint)}`,
          );
        }
      }
      return text(lines.join("\n"));
    }),
);

server.registerTool(
  "propose_guardrail_check",
  {
    title: "Propose a code check for a guardrail",
    description:
      "Translate a guardrail written in words into a check code can evaluate. This does NOT activate it: the proposal waits until the user approves it with `keepthis guardrails review`. Kinds: reachable_without_scroll{target}, section_present{target}, min_visible_content{n}, max_first_viewport_controls{n}, section_order{signature}. Targets are fingerprints from get_page_structure.",
    inputSchema: {
      route: z.string().default("/"),
      statement: z.string().min(1).describe("The guardrail in the user's words. Reuse the exact statement if it already exists."),
      check: z.record(z.string(), z.unknown()).describe("The check object, e.g. {\"kind\":\"min_visible_content\",\"n\":6}"),
      viewports: z.array(z.string()).optional(),
    },
  },
  ({ route, statement, check, viewports }) =>
    safely(async () => {
      const parsed = guardrailCheckSchema.safeParse(check);
      if (!parsed.success) return { ...text(`Invalid check: ${parsed.error.issues.map((i) => i.message).join("; ")}`), isError: true };
      const { store, list } = await records(route);
      const record = list[0];
      if (!record) return { ...text("No baseline for this route."), isError: true };

      const previews = record.captures
        .filter((cap) => !viewports || viewports.includes(cap.viewport))
        .map((cap) => ({ viewport: cap.viewport, ...previewCheck(parsed.data, cap.snapshot) }));
      if ("target" in parsed.data && previews.every((p) => p.measured.endsWith("not found"))) {
        return { ...text("Rejected: the target element does not exist on the approved baseline. Use a fingerprint from get_page_structure."), isError: true };
      }

      const proposal: Proposal = {
        id: randomUUID().slice(0, 8),
        statement,
        check: parsed.data,
        priority: "must",
        ...(viewports ? { viewports } : {}),
        proposedAt: new Date().toISOString(),
        proposedBy: "agent",
      };
      const pending = await store.readProposals(record.route.routeKey);
      await store.writeProposals(record.route.routeKey, [...pending, proposal]);
      return text(
        [
          "Proposal saved and waiting for the user. It does not judge anything until they approve it.",
          ...previews.map((p) => `  ${p.viewport}: on the approved baseline → ${p.measured} (${p.holds ? "holds" : "would fail"})`),
          "Ask the user to run `keepthis guardrails review`.",
        ].join("\n"),
      );
    }),
);

await server.connect(new StdioServerTransport());
