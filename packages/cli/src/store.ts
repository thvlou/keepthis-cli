/**
 * Everything KeepThis keeps on disk lives under `.keepthis/` (PRD 6.1).
 *
 *   config.json                    committed
 *   baselines/<slug>.json          committed — the approved UX contract
 *   baselines/<slug>@<vp>.<id>.jpg ignored  — screenshots (decision 14.1 #6)
 *   proposals/<slug>.json          ignored  — AI-translated checks awaiting approval
 *   state/                         ignored  — last results, hook counters
 *   reports/                       ignored
 *
 * Writes are temp-file + rename so a crash never leaves a half-written
 * baseline, and a replaced baseline's screenshots are only deleted after the
 * new record is safely on disk (NFR-06: never lose the existing baseline).
 */

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  parseBaselineRecord,
  type BaselineRecordV2,
  type CheckResult,
  type GuardrailCheck,
  type GuardrailPriority,
} from "@keepthis/core";
import { KeepThisError } from "./errors";

export const KEEPTHIS_DIR = ".keepthis";

export type Config = {
  schemaVersion: 1;
  /** e.g. "http://localhost:5173" */
  devServer: string;
  /** e.g. ["1440x900", "390x844"]; the first one is the primary viewport. */
  viewports: string[];
  /** Consecutive blocks for the same violation before the hook hands over to the user (AG-04). */
  retryCap: number;
};

export const DEFAULT_CONFIG: Config = {
  schemaVersion: 1,
  devServer: "http://localhost:5173",
  viewports: ["1440x900", "390x844"],
  retryCap: 2,
};

export type Proposal = {
  id: string;
  statement: string;
  check: GuardrailCheck;
  priority: GuardrailPriority;
  viewports?: string[];
  proposedAt: string;
  proposedBy: "agent";
};

export type HookSession = {
  sessionId: string | null;
  signature: string | null;
  count: number;
  /** Consecutive blocks in this session for any violation (older files lack it). */
  total?: number;
};

/** Walks up from `start` to the nearest directory containing `.keepthis/`. */
export function findProjectRoot(start = process.cwd()): string | null {
  let dir = path.resolve(start);
  for (;;) {
    if (existsSync(path.join(dir, KEEPTHIS_DIR, "config.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function requireProjectRoot(start?: string): string {
  const root = findProjectRoot(start);
  if (!root) {
    throw new KeepThisError("NOT_INITIALISED", "No .keepthis/ found here or in any parent directory. Run `keepthis init` first.");
  }
  return root;
}

export function routeSlug(routeKey: string): string {
  const slug = routeKey
    .replace(/^https?:\/\//, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "root";
}

export class Store {
  readonly dir: string;

  constructor(readonly root: string) {
    this.dir = path.join(root, KEEPTHIS_DIR);
  }

  p(...parts: string[]): string {
    return path.join(this.dir, ...parts);
  }

  async writeAtomic(file: string, data: string | Uint8Array): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, file);
  }

  async readJson<T>(file: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(file, "utf8")) as T;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new KeepThisError("CORRUPT_FILE", `Could not read ${path.relative(this.root, file)}: ${(err as Error).message}`);
    }
  }

  // ---- config -------------------------------------------------------------

  async readConfig(): Promise<Config> {
    const config = await this.readJson<Config>(this.p("config.json"));
    if (!config) throw new KeepThisError("NOT_INITIALISED", "Missing .keepthis/config.json. Run `keepthis init`.");
    return { ...DEFAULT_CONFIG, ...config };
  }

  async writeConfig(config: Config): Promise<void> {
    await this.writeAtomic(this.p("config.json"), JSON.stringify(config, null, 2) + "\n");
  }

  // ---- baselines ----------------------------------------------------------

  baselineFile(routeKey: string): string {
    return this.p("baselines", `${routeSlug(routeKey)}.json`);
  }

  screenshotRelPath(routeKey: string, viewport: string, baselineId: string): string {
    return path.posix.join("baselines", `${routeSlug(routeKey)}@${viewport}.${baselineId.slice(0, 8)}.jpg`);
  }

  async readBaseline(routeKey: string): Promise<BaselineRecordV2 | null> {
    const raw = await this.readJson<unknown>(this.baselineFile(routeKey));
    if (raw === null) return null;
    return this.parseOrThrow(raw, routeKey);
  }

  private async parseOrThrow(raw: unknown, routeKey: string): Promise<BaselineRecordV2> {
    const parsed = parseBaselineRecord(raw, (viewport) => this.screenshotRelPath(routeKey, viewport, "imported"));
    if (!parsed.ok) {
      throw new KeepThisError("CORRUPT_BASELINE", `Baseline for ${routeKey} is not a valid KeepThis record (${parsed.error}).`);
    }
    if (parsed.migratedFromV1) {
      const capture = parsed.record.captures[0];
      if (capture) {
        const data = parsed.migratedFromV1.screenshotDataUrl.replace(/^data:[^,]*,/, "");
        await this.writeAtomic(this.p(capture.screenshotPath), Buffer.from(data, "base64"));
      }
    }
    return parsed.record;
  }

  async listBaselines(): Promise<BaselineRecordV2[]> {
    let files: string[];
    try {
      files = (await readdir(this.p("baselines"))).filter((f) => f.endsWith(".json"));
    } catch {
      return [];
    }
    const records: BaselineRecordV2[] = [];
    for (const file of files.sort()) {
      const raw = await this.readJson<unknown>(this.p("baselines", file));
      const parsed = parseBaselineRecord(raw);
      if (parsed.ok) records.push(parsed.record);
    }
    return records;
  }

  /**
   * Replaces a route's baseline. Screenshots for the new record are written
   * first under new names, then the record, and only then are the previous
   * record's screenshots removed — at every point a complete baseline exists.
   */
  async writeBaseline(record: BaselineRecordV2, screenshots: Map<string, Uint8Array>): Promise<void> {
    const previous = await this.readBaseline(record.route.routeKey).catch(() => null);
    for (const capture of record.captures) {
      const bytes = screenshots.get(capture.viewport);
      if (bytes) await this.writeAtomic(this.p(capture.screenshotPath), bytes);
    }
    await this.writeAtomic(this.baselineFile(record.route.routeKey), JSON.stringify(record, null, 2) + "\n");
    if (previous) {
      const keep = new Set(record.captures.map((c) => c.screenshotPath));
      for (const old of previous.captures) {
        if (!keep.has(old.screenshotPath)) await rm(this.p(old.screenshotPath), { force: true });
      }
    }
  }

  /** Guardrail edits keep the captures untouched. */
  async writeGuardrails(record: BaselineRecordV2): Promise<void> {
    await this.writeAtomic(this.baselineFile(record.route.routeKey), JSON.stringify(record, null, 2) + "\n");
  }

  // ---- results ------------------------------------------------------------

  lastCheckFile(routeKey: string): string {
    return this.p("state", "last-check", `${routeSlug(routeKey)}.json`);
  }

  currentScreenshotRelPath(routeKey: string, viewport: string): string {
    return path.posix.join("state", "last-check", `${routeSlug(routeKey)}@${viewport}.jpg`);
  }

  async writeLastCheck(result: CheckResult): Promise<void> {
    await this.writeAtomic(this.lastCheckFile(result.routeKey), JSON.stringify(result, null, 2) + "\n");
  }

  async readLastCheck(routeKey: string): Promise<CheckResult | null> {
    return this.readJson<CheckResult>(this.lastCheckFile(routeKey));
  }

  // ---- hook session -------------------------------------------------------

  async readHookSession(): Promise<HookSession> {
    return (await this.readJson<HookSession>(this.p("state", "hook-session.json"))) ?? { sessionId: null, signature: null, count: 0 };
  }

  async writeHookSession(session: HookSession): Promise<void> {
    await this.writeAtomic(this.p("state", "hook-session.json"), JSON.stringify(session, null, 2) + "\n");
  }

  // ---- proposals ----------------------------------------------------------

  proposalFile(routeKey: string): string {
    return this.p("proposals", `${routeSlug(routeKey)}.json`);
  }

  async readProposals(routeKey: string): Promise<Proposal[]> {
    return (await this.readJson<Proposal[]>(this.proposalFile(routeKey))) ?? [];
  }

  async writeProposals(routeKey: string, proposals: Proposal[]): Promise<void> {
    if (proposals.length === 0) {
      await rm(this.proposalFile(routeKey), { force: true });
      return;
    }
    await this.writeAtomic(this.proposalFile(routeKey), JSON.stringify(proposals, null, 2) + "\n");
  }
}

export const KEEPTHIS_GITIGNORE = `# KeepThis: commit config.json and baselines/*.json (the approved UX contract).
# Screenshots, results and pending proposals stay local.
*.jpg
*.tmp
state/
reports/
proposals/
`;
