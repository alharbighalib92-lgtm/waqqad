// Static server for an exported Expo web build, with single-page fallback: node e2e/serve.mjs <dir> <port>
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.argv[2]);
const port = Number(process.argv[3]);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".ttf": "font/ttf", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };

http
  .createServer((req, res) => {
    let p = path.join(dir, decodeURIComponent((req.url ?? "/").split("?")[0]));
    if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(dir, "index.html");
    res.writeHead(200, { "content-type": types[path.extname(p)] ?? "application/octet-stream" });
    fs.createReadStream(p).pipe(res);
  })
  .listen(port, () => console.log(`serving ${dir} on ${port}`));
