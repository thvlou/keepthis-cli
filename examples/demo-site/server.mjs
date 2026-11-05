// Serves the KeepThis demo page (copied from the extension's demo/index.html)
// so the CLI can be tried end to end without any framework.
//
//   node examples/demo-site/server.mjs                 → baseline state
//   node examples/demo-site/server.mjs --state changed → section 17.1 regression
//
// The page picks its state from location.hash; the CLI always opens the plain
// route, so the server bakes the requested state into the HTML instead.
// The state can also be switched while running: POST /__state?value=changed
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = readFileSync(path.join(here, "index.html"), "utf8");

export function startDemoServer({ port = 4173, state = "default" } = {}) {
  let current = state;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/__state") {
      current = url.searchParams.get("value") ?? "default";
      res.writeHead(200, { "content-type": "text/plain" }).end(current);
      return;
    }
    if (url.pathname !== "/" && url.pathname !== "/index.html") {
      res.writeHead(404).end();
      return;
    }
    const page = current === "default" ? html : html.replace("var hash = location.hash;", `var hash = "#${current}";`);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(page);
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () =>
      resolve({ server, setState: (s) => (current = s), close: () => new Promise((r) => server.close(r)) }),
    ),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--state");
  const state = i > 0 ? process.argv[i + 1] : "default";
  const port = Number(process.env.PORT ?? 4173);
  await startDemoServer({ port, state });
  console.log(`KeepThis demo (${state}) → http://localhost:${port}/`);
}
