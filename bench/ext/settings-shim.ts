/**
 * Bench replacement for the extension's settings-repository.ts.
 *
 * The extension reads the user's Gemini key from chrome.storage.local (BYOK).
 * The bench reads it from the environment of the person running the night
 * job. It is never written to a file, a log or a result.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";

export async function getApiKey(): Promise<string | null> {
  return process.env.GEMINI_API_KEY || null;
}

export async function getModel(): Promise<string | null> {
  return process.env.GEMINI_MODEL || null;
}
