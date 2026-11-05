import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { denyRules, planClaudeSetup } from "./claude-setup";
import { routeSlug } from "./store";

describe("denyRules (D-11)", () => {
  it("protects .keepthis/ and every people-only subcommand", () => {
    const rules = denyRules("npx keepthis");
    expect(rules).toContain("Edit(.keepthis/**)");
    expect(rules).toContain("Write(.keepthis/**)");
    for (const sub of ["accept", "baseline", "guardrails", "ignore", "init"]) {
      expect(rules).toContain(`Bash(keepthis ${sub}:*)`);
      expect(rules).toContain(`Bash(npx keepthis ${sub}:*)`);
    }
    // check and report stay available to the agent.
    expect(rules.some((r) => r.includes(" check"))).toBe(false);
  });
});

describe("planClaudeSetup", () => {
  it("merges into existing settings without duplicating or dropping anything", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "kt-setup-"));
    await mkdir(path.join(root, ".claude"));
    await writeFile(
      path.join(root, ".claude/settings.json"),
      JSON.stringify({ model: "x", permissions: { allow: ["Bash(npm test)"], deny: ["Edit(.keepthis/**)"] } }),
    );
    const plan = await planClaudeSetup(root, "npx keepthis");
    expect(plan.settings.model).toBe("x");
    expect(plan.settings.permissions?.allow).toEqual(["Bash(npm test)"]);
    expect(plan.settings.permissions?.deny?.filter((r) => r === "Edit(.keepthis/**)")).toHaveLength(1);
    expect(plan.addedHook).toBe(true);
    expect(plan.settings.hooks?.Stop?.[0]?.hooks[0]?.command).toBe("npx keepthis check --hook");
    expect(plan.addedMcp).toBe(true);
  });

  it("derives the MCP command from a direct node invocation", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "kt-setup-"));
    const plan = await planClaudeSetup(root, "node /x/dist/cli.js");
    expect(plan.mcp.mcpServers.keepthis).toEqual({ command: "node", args: ["/x/dist/mcp.js"] });
  });
});

describe("routeSlug", () => {
  it("makes a stable file name from a routeKey", () => {
    expect(routeSlug("http://localhost:5173")).toBe("localhost-5173");
    expect(routeSlug("http://localhost:5173/discover")).toBe("localhost-5173-discover");
    expect(routeSlug("http://localhost:5173/#/settings")).toBe("localhost-5173-settings");
  });
});
