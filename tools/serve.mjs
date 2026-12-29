// Tiny static server for the PC demo:  bun run tools/serve.mjs
import path from "node:path";

const root = path.resolve("web");
const port = 5173;

Bun.serve({
  hostname: "127.0.0.1",
  port,
  fetch(req) {
    const url = new URL(req.url);
    let p = decodeURIComponent(url.pathname);
    if (p === "/") p = "/index.html";
    const file = path.join(root, p);
    if (!file.startsWith(root)) return new Response("no", { status: 403 });
    const f = Bun.file(file);
    return new Response(f);
  },
});
console.log("demo running at http://127.0.0.1:" + port);
