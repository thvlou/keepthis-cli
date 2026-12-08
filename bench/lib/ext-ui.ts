/**
 * The real KeepThis for Chrome, driven through its own side panel UI.
 *
 * The bench's EXT condition normally replays the extension's Gemini code in
 * Node (ext-check.ts). This driver instead loads the built extension (dist/)
 * into Playwright's bundled Chromium (branded Chrome 137+ refuses
 * --load-extension) and clicks the real buttons, so the operation count and
 * the check time come from the shipped UI rather than an estimate.
 *
 * Two things the real side panel needs that a script has to arrange:
 * - Chrome only opens a side panel on a user gesture, so the panel page
 *   (sidepanel.html) runs in its own popup window. Same React app, same
 *   messages to the same service worker.
 * - The service worker acts on `tabs.query({ active, currentWindow })`, i.e.
 *   the last focused window. Before every action the target window is
 *   focused, exactly as when a person clicks the side panel next to the page.
 *
 * Every UI action goes through `op()`, which is what the op count is.
 */

import { chromium, type BrowserContext, type Page, type Worker } from "playwright";

export const EXT_DIST = process.env.BENCH_EXT_DIST ?? "C:/kt-bench/ext-src/dist";

export type UiOp = { kind: string; at: string; counted: boolean; note?: string };

export type UiSession = {
  ctx: BrowserContext;
  sw: Worker;
  target: Page;
  panel: Page;
  targetWindowId: number;
  panelUrl: string;
  ops: UiOp[];
};

/** Record one person-level action. `counted: false` = what the script needs but a person would not do (window focus). */
export function op(s: UiSession, kind: string, counted = true, note?: string): void {
  s.ops.push({ kind, at: new Date().toISOString(), counted, ...(note ? { note } : {}) });
}

async function focusTarget(s: UiSession): Promise<void> {
  await s.sw.evaluate((id: number) => (globalThis as any).chrome.windows.update(id, { focused: true }), s.targetWindowId);
}

export async function openSession(url: string, userDir: string, geminiKey: string | undefined): Promise<UiSession> {
  const ctx = await chromium.launchPersistentContext(userDir, {
    headless: false,
    viewport: { width: 1440, height: 900 },
    args: [`--disable-extensions-except=${EXT_DIST}`, `--load-extension=${EXT_DIST}`, "--window-position=0,0"],
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  const extId = new URL(sw.url()).host;
  // The key goes straight from the harness environment into the extension's
  // own storage slot (settings-repository.ts). It is never printed or saved.
  if (geminiKey) await sw.evaluate((k: string) => (globalThis as any).chrome.storage.local.set({ "settings:geminiApiKey": k }), geminiKey);

  const target = ctx.pages()[0] ?? (await ctx.newPage());
  await target.goto(url, { waitUntil: "load" });
  const wins = (await sw.evaluate(async () => {
    const tabs = await (globalThis as any).chrome.tabs.query({});
    return tabs.map((t: any) => ({ windowId: t.windowId, url: t.url }));
  })) as Array<{ windowId: number; url: string }>;
  const targetWindowId = wins.find((w) => w.url?.startsWith(url.replace(/\/$/, "")))!.windowId;

  const panelUrl = `chrome-extension://${extId}/sidepanel.html`;
  const pagePromise = ctx.waitForEvent("page");
  await sw.evaluate((u: string) => (globalThis as any).chrome.windows.create({ url: u, type: "popup", width: 460, height: 900 }), panelUrl);
  const panel = await pagePromise;
  await panel.waitForLoadState("load");
  const s: UiSession = { ctx, sw, target, panel, targetWindowId, panelUrl, ops: [] };
  await reopenPanel(s, false);
  return s;
}

/** Closing and reopening the side panel = reloading its page (React state is in memory only). */
export async function reopenPanel(s: UiSession, counted = true): Promise<void> {
  await focusTarget(s);
  await s.panel.reload({ waitUntil: "load" });
  if (counted) {
    op(s, "close side panel");
    op(s, "open side panel");
  }
  await s.panel.getByText("127.0.0.1:5199").first().waitFor({ timeout: 15_000 });
}

export async function reloadTarget(s: UiSession): Promise<void> {
  await s.target.reload({ waitUntil: "load" });
  op(s, "reload page");
}

async function click(s: UiSession, name: string | RegExp, kind: string, counted = true): Promise<void> {
  await focusTarget(s);
  await s.panel.getByRole("button", { name }).first().click();
  op(s, kind, counted);
}

/** Set as Baseline → keep every observed guardrail checked (bench rule: auto-approve all) → Done. */
export async function setBaseline(s: UiSession): Promise<{ guardrails: number; statements: string[] }> {
  await click(s, "Set as Baseline", "click Set as Baseline");
  await s.panel.getByRole("button", { name: "Done" }).waitFor({ timeout: 60_000 });
  const boxes = s.panel.locator('input[type="checkbox"]');
  const n = await boxes.count();
  for (let i = 0; i < n; i++) {
    if (!(await boxes.nth(i).isChecked())) {
      await focusTarget(s);
      await boxes.nth(i).check();
      op(s, "check guardrail");
    }
  }
  const statements = await s.panel.locator('input[type="checkbox"]').evaluateAll((els) =>
    els.map((el) => (el.closest("li,div")?.querySelector("textarea,input[type=text]") as HTMLInputElement | null)?.value ?? ""),
  );
  await click(s, "Done", "click Done");
  await s.panel.getByRole("button", { name: "Check Changes" }).waitFor({ timeout: 15_000 });
  return { guardrails: n, statements };
}

export type UiCheck = {
  ok: boolean;
  error?: string;
  /** Click to result screen, as a person waits for it. Capture and Gemini are not separable from the UI. */
  checkMs: number;
  status: "ok" | "insufficient_evidence" | "no_conflicts" | "error";
  verdict: string;
  issueCount: number;
  /** Filled only when the person goes on to fix (Fix + Copy for each issue). */
  issues: Array<{ title: string; fixPrompt: string }>;
};

/** Click Check Changes (or Retry on the error screen) and read the result screen. */
export async function checkChanges(s: UiSession, via: "Check Changes" | "Retry" = "Check Changes"): Promise<UiCheck> {
  const started = Date.now();
  await click(s, via, via === "Retry" ? "click Retry" : "click Check Changes");
  const done = s.panel.getByText(/KEEPTHIS \/ (RESULT|BLOCKED)/).or(s.panel.getByRole("button", { name: "Retry" }));
  await done.first().waitFor({ timeout: 240_000 });
  const checkMs = Date.now() - started;
  const text = await s.panel.locator("main").innerText();
  const base = { checkMs, issues: [] as UiCheck["issues"] };
  if (/KEEPTHIS \/ BLOCKED/.test(text)) return { ...base, ok: true, status: "insufficient_evidence", verdict: "BLOCKED", issueCount: 0 };
  if (!/KEEPTHIS \/ RESULT/.test(text)) {
    return { ...base, ok: false, status: "error", verdict: "error", error: text.replace(/\s+/g, " ").slice(0, 300), issueCount: 0 };
  }
  const verdict = (text.match(/(\d+ CONFLICTS?|NO CONFLICTS|INCONCLUSIVE|\d+ CHANGES)/) ?? ["?"])[0];
  const issueCount = await s.panel.getByRole("button", { name: "[ FIX ]", exact: true }).count();
  return { ...base, ok: true, status: verdict === "INCONCLUSIVE" ? "insufficient_evidence" : issueCount > 0 ? "ok" : "no_conflicts", verdict, issueCount };
}

/** Open Fix and click Copy on every issue card; the prompt is read from the drawer's textarea (what Copy copies). */
export async function copyFixes(s: UiSession): Promise<UiCheck["issues"]> {
  const out: UiCheck["issues"] = [];
  const fixButtons = s.panel.getByRole("button", { name: "[ FIX ]", exact: true });
  const n = await fixButtons.count();
  for (let i = 0; i < n; i++) {
    const card = fixButtons.nth(i).locator("xpath=ancestor::article[1] | ancestor::li[1]").first();
    const title = ((await card.innerText({ timeout: 2000 }).catch(() => "")).split("\n").find((l) => l.trim().length > 12) ?? "").trim();
    await focusTarget(s);
    await fixButtons.nth(i).click();
    op(s, "open Fix");
    const area = s.panel.locator("textarea").last();
    await area.waitFor();
    const fixPrompt = await area.inputValue();
    await focusTarget(s);
    await s.panel.getByRole("button", { name: /COPY/ }).last().click();
    op(s, "click Copy");
    out.push({ title, fixPrompt });
  }
  return out;
}

/** Switching to the terminal, pasting + sending, switching back: done by the harness (claude -p --resume), counted as 3 like the replay model. */
export function handoff(s: UiSession): void {
  op(s, "switch to terminal", true, "harness sends the copied prompt via claude -p --resume");
  op(s, "paste + send", true);
  op(s, "switch back to browser", true);
}

export function countedOps(s: UiSession): number {
  return s.ops.filter((o) => o.counted).length;
}
