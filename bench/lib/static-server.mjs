// Serves one run workspace (the app the agent under test edits) on a fixed port.
// Files are read on every request so the agent's edits show up without a restart.
//   node static-server.mjs <dir> <port>
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const [dir, port] = [path.resolve(process.argv[2] ?? "."), Number(process.argv[3] ?? 5199)];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
  const file = path.resolve(dir, rel);
  if (!file.startsWith(dir) || rel.startsWith(".")) return res.writeHead(404).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`serving ${dir} on http://127.0.0.1:${port}/`));
