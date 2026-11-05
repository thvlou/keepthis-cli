import { defineConfig } from "tsup";

export default defineConfig({
  entry: { cli: "src/cli.ts", mcp: "src/mcp.ts" },
  format: ["esm"],
  target: "node20",
  platform: "node",
  // @keepthis/core ships TypeScript source; bundle it into the CLI so the
  // published package has no workspace dependency.
  noExternal: ["@keepthis/core"],
  // Functions passed to page.evaluate() are stringified and re-run inside the
  // browser. keepNames would wrap them in an esbuild `__name()` helper that
  // does not exist there, so it must stay off.
  keepNames: false,
  splitting: false,
  clean: true,
  banner: { js: "#!/usr/bin/env node" },
});
