/**
 * KeepThis CLI — Edit with AI. Keep the UX you intended.
 * A UX regression guard for AI-powered UI changes, for coding agents.
 */

import { Command } from "commander";
import { runAccept, runBaseline } from "./commands/baseline";
import { runCheck } from "./commands/check";
import { runDoctor } from "./commands/doctor";
import { addGuardrail, listGuardrails, removeGuardrail, reviewProposals, setPriority, toggleGuardrail } from "./commands/guardrails";
import { runInit } from "./commands/init";
import { runReport } from "./commands/report";
import { EXIT, KeepThisError } from "./errors";
import { c } from "./format";
import { wordmarkBlock } from "./wordmark";

const VERSION = "0.1.0";
/** Commands a person runs by hand get the wordmark; check, report and MCP stay quiet. */
const WORDMARK_COMMANDS = new Set(["init", "baseline", "accept", "doctor"]);

const program = new Command();

program
  .name("keepthis")
  .description("Edit with AI. Keep the UX you intended.\nA UX regression guard for AI-powered UI changes.")
  .version(VERSION)
  .addHelpText("beforeAll", () => wordmarkBlock(VERSION))
  .hook("preAction", (_root, action) => {
    if (WORDMARK_COMMANDS.has(action.name())) {
      const block = wordmarkBlock(VERSION);
      if (block) console.log(block);
    }
  });

program
  .command("init")
  .description("Set up .keepthis/ and connect Claude Code (Stop hook, MCP server, agent deny rules)")
  .option("--dev-server <url>", "local dev server, e.g. http://localhost:5173")
  .option("--viewports <list>", "comma-separated, first is primary, e.g. 1440x900,390x844")
  .option("--command <invoke>", "how hooks and MCP should call keepthis", "npx keepthis")
  .option("--no-claude", "skip Claude Code integration")
  .option("-y, --yes", "accept defaults and apply the Claude Code changes without asking")
  .action((opts) => runInit(opts));

program
  .command("baseline [route]")
  .description("Approve the current page as the baseline and pick guardrails (people only)")
  .action((route) => runBaseline(route));

program
  .command("check [route]")
  .description("Measure the page against its baseline. Exit 0 pass · 1 must violated · 2 not judged · 3 setup error")
  .option("--json", "structured result for agents and CI")
  .option("--hook", "Claude Code Stop hook mode (reads the hook payload from stdin)")
  .action(async (route, opts) => {
    process.exitCode = await runCheck(route, opts);
  });

program
  .command("accept [route]")
  .description("Approve the current page as the new baseline (people only)")
  .action((route) => runAccept(route));

const guardrails = program.command("guardrails").description("List and edit guardrails (edits are people only)");
guardrails
  .command("list [route]", { isDefault: true })
  .description("List guardrails and their code checks")
  .action((route) => listGuardrails(route));
guardrails.command("toggle <id> [route]").description("Turn a guardrail on or off").action((id, route) => toggleGuardrail(id, route));
guardrails
  .command("priority <id> <must|should> [route]")
  .description("Change priority — only must violations block the agent")
  .action((id, priority, route) => setPriority(id, priority, route));
guardrails
  .command("add <statement> [route]")
  .option("--should", "add as should instead of must")
  .description("Add a guardrail in your own words (judged once a check is approved)")
  .action((statement, route, opts) => addGuardrail(statement, { route, should: opts.should }));
guardrails.command("remove <id> [route]").description("Delete a guardrail").action((id, route) => removeGuardrail(id, route));
guardrails
  .command("review [route]")
  .description("Approve or reject checks the agent translated from your guardrails")
  .action((route) => reviewProposals(route));

program
  .command("report [route]")
  .description("Write an HTML report of the last check (KeepThis design system)")
  .option("--open", "open it in the browser")
  .action((route, opts) => runReport(route, opts).then(() => undefined));

program
  .command("doctor")
  .description("Check dev server, browser, baselines and Claude Code wiring")
  .action(async () => {
    process.exitCode = await runDoctor();
  });

program.parseAsync().catch((err: unknown) => {
  if (err instanceof KeepThisError) {
    console.error(`${c.red("✗")} ${err.message}`);
    process.exitCode = err.code === "CANCELLED" ? EXIT.pass : err.exitCode;
    return;
  }
  // @inquirer/prompts throws ExitPromptError on Ctrl+C.
  if (err instanceof Error && err.name === "ExitPromptError") {
    process.exitCode = EXIT.pass;
    return;
  }
  console.error(err);
  process.exitCode = EXIT.setup;
});
