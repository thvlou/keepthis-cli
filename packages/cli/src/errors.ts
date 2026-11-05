/** Exit codes (PRD CLI-03): 0 pass · 1 must violated · 2 unmeasurable · 3 setup/config error. */
export const EXIT = { pass: 0, mustViolated: 1, unmeasurable: 2, setup: 3 } as const;

export type ErrorCode =
  | "NOT_INITIALISED"
  | "NO_BASELINE"
  | "CORRUPT_FILE"
  | "CORRUPT_BASELINE"
  | "UNSUPPORTED_ROUTE"
  | "BROWSER_UNAVAILABLE"
  | "DEV_SERVER_UNREACHABLE"
  | "PAGE_NOT_READY"
  | "NOT_INTERACTIVE"
  | "CANCELLED"
  | "INVALID_INPUT";

export class KeepThisError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }

  get exitCode(): number {
    return this.code === "DEV_SERVER_UNREACHABLE" || this.code === "PAGE_NOT_READY" ? EXIT.unmeasurable : EXIT.setup;
  }
}

/**
 * D-11 defence in depth. The primary guard is the deny rules `keepthis init`
 * installs in Claude Code; this second check refuses to change the approved
 * baseline or guardrails from a non-interactive shell, which is what an
 * agent's Bash tool is.
 */
export function requireInteractive(action: string): void {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new KeepThisError(
      "NOT_INTERACTIVE",
      `\`keepthis ${action}\` changes the approved baseline and must be run by a person in an interactive terminal.`,
    );
  }
}
