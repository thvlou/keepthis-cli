/**
 * Playwright capture — the CLI's replacement for the extension's
 * chrome.scripting + captureVisibleTab pipeline.
 *
 * extractSnapshot and runAccessibilityCheck are the extension's own injected
 * functions, unchanged: they were written to be stringified and re-run in the
 * page (no closures), which is exactly what page.evaluate() does.
 */

import { createRequire } from "node:module";
import { chromium, type Browser } from "playwright";
import {
  buildRouteInfo,
  extractSnapshot,
  isSupportedRoute,
  runAccessibilityCheck,
  type AccessibilityFinding,
  type PageSnapshot,
  type RouteInfo,
} from "@keepthis/core";
import { KeepThisError } from "./errors";

const require = createRequire(import.meta.url);

export type Viewport = { label: string; width: number; height: number };

export type CaptureOk = {
  ok: true;
  viewport: Viewport;
  snapshot: PageSnapshot;
  screenshot: Uint8Array;
  accessibilityFindings: AccessibilityFinding[];
};
export type CaptureFailed = { ok: false; viewport: Viewport; reason: string; code: "DEV_SERVER_UNREACHABLE" | "PAGE_NOT_READY" };
export type CaptureOutcome = CaptureOk | CaptureFailed;

export function parseViewport(label: string): Viewport {
  const match = /^(\d+)x(\d+)$/.exec(label.trim());
  if (!match) throw new KeepThisError("INVALID_INPUT", `Invalid viewport "${label}". Use WIDTHxHEIGHT, e.g. 1440x900.`);
  return { label: `${match[1]}x${match[2]}`, width: Number(match[1]), height: Number(match[2]) };
}

/** `route` may be a path ("/discover") or a full URL. NFR-03: localhost only. */
export function resolveRoute(devServer: string, route = "/"): RouteInfo {
  const url = /^https?:\/\//.test(route) ? route : new URL(route, devServer.endsWith("/") ? devServer : `${devServer}/`).toString();
  if (!isSupportedRoute(url)) {
    throw new KeepThisError("UNSUPPORTED_ROUTE", `KeepThis only measures http://localhost and http://127.0.0.1 pages (got ${url}).`);
  }
  return buildRouteInfo(url);
}

/**
 * Prefers Playwright's bundled Chromium, then falls back to an installed
 * Chrome or Edge — most people who use KeepThis for Chrome already have one,
 * and it saves a ~150MB download.
 */
export async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch();
  } catch (bundledError) {
    for (const channel of ["chrome", "msedge"]) {
      try {
        return await chromium.launch({ channel });
      } catch {
        // try the next one
      }
    }
    throw new KeepThisError(
      "BROWSER_UNAVAILABLE",
      `No browser available (${(bundledError as Error).message.split("\n")[0]}). Install Chrome, or run \`npx playwright install chromium\`.`,
    );
  }
}

/**
 * Runs one of the extension's self-contained functions inside the page.
 *
 * page.evaluate(fn) re-runs fn.toString() in the browser, so anything a
 * bundler wrapped around the function body travels with it. esbuild's
 * keepNames (on by default under tsx) inserts `__name(...)` calls that do not
 * exist in the page — the same class of failure the extension hit when a
 * module-level constant leaked into an injected function. Defining a
 * pass-through `__name` makes the injection independent of how the CLI was
 * built or run.
 */
function inPage<A, R>(fn: (arg: A) => R, arg?: A): string {
  return `(() => { const __name = (target) => target; return (${fn.toString()})(${arg === undefined ? "" : JSON.stringify(arg)}); })()`;
}

function isNotReady(snapshot: PageSnapshot): string | null {
  if (snapshot.readiness.documentReadyState !== "complete") return "The page has not finished loading (readyState).";
  if (snapshot.readiness.ariaBusy) return "The page reports it is still loading (aria-busy).";
  return null;
}

const SETTLE_RETRY_MS = 1500;

export async function capturePage(browser: Browser, route: RouteInfo, viewport: Viewport): Promise<CaptureOutcome> {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    try {
      await page.goto(route.fullUrl, { waitUntil: "load", timeout: 20_000 });
    } catch (err) {
      return {
        ok: false,
        viewport,
        code: "DEV_SERVER_UNREACHABLE",
        reason: `Could not open ${route.fullUrl} (${(err as Error).message.split("\n")[0]}). Is the dev server running?`,
      };
    }
    // HMR and data fetching: give the page a moment to go quiet, but never hang on it.
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
    await page.evaluate(() => document.fonts?.ready.then(() => undefined)).catch(() => undefined);

    let snapshot = (await page.evaluate(inPage(extractSnapshot, route))) as PageSnapshot;
    if (isNotReady(snapshot)) {
      await page.waitForTimeout(SETTLE_RETRY_MS);
      snapshot = (await page.evaluate(inPage(extractSnapshot, route))) as PageSnapshot;
    }
    const notReady = isNotReady(snapshot);
    if (notReady) return { ok: false, viewport, code: "PAGE_NOT_READY", reason: notReady };

    const screenshot = await page.screenshot({ type: "jpeg", quality: 80 });

    let accessibilityFindings: AccessibilityFinding[] = [];
    try {
      await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
      accessibilityFindings = (await page.evaluate(inPage(runAccessibilityCheck))) as AccessibilityFinding[];
    } catch {
      // A11Y-05: accessibility is reported, never required.
    }

    return { ok: true, viewport, snapshot, screenshot, accessibilityFindings };
  } finally {
    await context.close();
  }
}

export async function captureAll(browser: Browser, route: RouteInfo, viewports: Viewport[]): Promise<CaptureOutcome[]> {
  const outcomes: CaptureOutcome[] = [];
  for (const viewport of viewports) outcomes.push(await capturePage(browser, route, viewport));
  return outcomes;
}
