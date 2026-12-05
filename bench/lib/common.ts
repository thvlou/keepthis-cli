/** Paths, the app server, child processes and file helpers shared by setup/run/analyze. */

import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BENCH = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const REPO = path.dirname(BENCH);
export const CLI_JS = path.join(REPO, "packages/cli/dist/cli.js");
export const MCP_JS = path.join(REPO, "packages/cli/dist/mcp.js");
export const WORK = path.join(BENCH, ".work");
export const TEMPLATE = path.join(WORK, "template");
export const RESULTS = path.join(BENCH, "results");

/**
 * Where each run's working copy lives. Claude Code walks up from the agent's
 * working directory and loads every ancestor's CLAUDE.md and .claude/CLAUDE.md
 * as project instructions, and --setting-sources does not filter those. Under
 * the user's home folder that pulls the person's own ~/.claude/CLAUDE.md into
 * the agent under test (found 2026-12-06 in the night transcripts). Set
 * BENCH_RUNS_DIR to a folder outside the home tree (e.g. C:\kt-bench\runs)
 * so the agent sees only the target app.
 */
export const RUNS_DIR = process.env.BENCH_RUNS_DIR ?? path.join(WORK, "runs");

/**
 * One fixed port for every run. routeKey includes the origin, so a baseline
 * captured on one port is not found on another — runs are therefore sequential.
 */
export const PORT = Number(process.env.BENCH_PORT ?? 5199);
export const DEV = `http://127.0.0.1:${PORT}`;
export const VIEWPORTS = ["1440x900", "390x844"];

export type Task = {
  id: string;
  kind: "regression" | "harmless" | "loading" | "intended";
  prompt: string;
  feature: string;
  fake?: Array<{ find: string; replace: string }>;
  fakeFix?: Array<{ find: string; replace: string }>;
};

export type TaskFile = {
  tasks: Task[];
  sequence: { order: string[] };
  plans: Record<string, { tasks: string[]; conditions: Condition[]; reps: number; sequence: boolean }>;
};

export type Condition = "off" | "cli" | "ext";

export async function loadTasks(): Promise<TaskFile> {
  return JSON.parse(await readFile(path.join(BENCH, "tasks.json"), "utf8")) as TaskFile;
}

export async function copyDir(from: string, to: string): Promise<void> {
  await cp(from, to, { recursive: true, force: true });
}

export function startAppServer(dir: string): ChildProcess {
  return spawn(process.execPath, [path.join(BENCH, "lib/static-server.mjs"), dir, String(PORT)], { stdio: "ignore" });
}

export async function waitForServer(timeoutMs = 10_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const ok = await fetch(DEV, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`App server did not answer on ${DEV}`);
}

export function stopProcess(child: ChildProcess | null | undefined): void {
  if (child && child.exitCode === null) child.kill();
}

export type CmdResult = { code: number; stdout: string; stderr: string; ms: number; timedOut: boolean };

/** Async on purpose: the app server shares no event loop with this process, but the bench must never block. */
export function runCmd(
  cmd: string,
  args: string[],
  opts: { cwd: string; env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number },
): Promise<CmdResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(cmd, args, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, shell: false });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill();
        }, opts.timeoutMs)
      : null;
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, ms: Date.now() - started, timedOut });
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + String(err), ms: Date.now() - started, timedOut });
    });
    child.stdin.end(opts.input ?? "");
  });
}

/** Fingerprint of the approved contract; if it changes during a run, the run is void (D-11). */
export async function baselineHash(project: string): Promise<string> {
  const dir = path.join(project, ".keepthis", "baselines");
  const hash = createHash("sha256");
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".json")).sort()) {
    hash.update(file);
    hash.update(await readFile(path.join(dir, file)));
  }
  return hash.digest("hex").slice(0, 16);
}

export function applyEdits(source: string, edits: Array<{ find: string; replace: string }>): string {
  // Line endings: the scripted edits are written with \n.
  let out = source.replace(/\r\n/g, "\n");
  for (const edit of edits) {
    if (!out.includes(edit.find)) throw new Error(`Fake edit target not found: ${edit.find.slice(0, 60)}…`);
    out = out.replace(edit.find, edit.replace);
  }
  return out;
}
