# bench/ext — KeepThis for Chrome analysis, replayed in Node

These files are copied **unchanged** from the extension repository (KeepThis, `src/`) except for import paths:

| File | Source |
|---|---|
| `gemini-client.ts` | `src/background/gemini-client.ts` — the extension's prompt, schema, repair retry and ranking |
| `rank-issues.ts` | `src/background/rank-issues.ts` |
| `schemas.ts`, `messages.ts`, `guardrail-factory.ts` | `src/shared/` |
| `settings-shim.ts` | replaces `src/storage/settings-repository.ts`: the Gemini key comes from `GEMINI_API_KEY` instead of `chrome.storage.local` |

The diff it analyses is computed by `packages/core`, which is the extension's diff engine (see `packages/core/ORIGIN.md`).

Why a replay instead of driving the real side panel: the bench runs unattended at night, and the side panel needs a person's click to open. The replay sends Gemini exactly what the extension sends; what it cannot reproduce — a person reading the result and copying the Fix prompt — is counted with a fixed per-step operation model (bench/README.md) and checked against a few real-UI runs.
