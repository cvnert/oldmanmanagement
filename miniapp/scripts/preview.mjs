import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export function serve({
  port = 5190,
  upstream = process.env.MINIAPP_LOCAL_API || "http://127.0.0.1:3180",
} = {}) {
  const root = fileURLToPath(new URL("../dist/h5/", import.meta.url));
  const target = new URL(upstream);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) ||
    target.protocol !== "http:"
  )
    throw new Error("Preview proxy requires a local HTTP backend");
  const shell = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>安颐照护 · 小程序预览</title><style>*{box-sizing:border-box}body{margin:0;background:#e8efea;font:14px/1.7 system-ui,"Microsoft YaHei",sans-serif;color:#315b49;min-height:100vh;display:flex;justify-content:center;gap:65px;align-items:center;padding:20px}article{max-width:300px}h1{font-size:28px;line-height:1.5}p{color:#708578}small{color:#8a9c90}.phone{height:min(870px,94vh);width:402px;border-radius:38px;background:#fff;border:7px solid #fff;box-shadow:0 28px 80px #34594122;overflow:hidden}iframe{border:0;width:100%;height:100%}a{color:#008772}@media(max-width:760px){body{padding:0}article{display:none}.phone{border:0;border-radius:0;width:100%;height:100dvh}}</style><article><small>安颐照护 · 微信小程序开发版</small><h1>让社区照护<br>随时在手边</h1><p>在右侧选择工作人员或家属演示，体验长者档案、健康监测和预约服务。</p><p>演示内容为虚构数据。工作人员登录可连接本机 Go 服务。</p><a href="/app/">打开独立页面 ↗</a></article><div class="phone"><iframe title="小程序预览" src="/app/"></iframe></div></html>`;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    const self = "http://" + req.headers.host;
    if (
      req.method !== "GET" &&
      req.headers.origin &&
      req.headers.origin !== self
    ) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (pathname.startsWith("/api/")) {
      const headers = { ...req.headers, host: target.host };
      if (headers.origin) headers.origin = target.origin;
      const proxy = http.request(
        new URL(req.url, target),
        { method: req.method, headers },
        (response) => {
          res.writeHead(response.statusCode, response.headers);
          response.pipe(res);
        },
      );
      proxy.on("error", () => {
        if (!res.headersSent)
          res.writeHead(502, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: "本地服务未启动。请先启动 Go 演示服务，或选择演示模式。",
          }),
        );
      });
      req.pipe(proxy);
      return;
    }
    if (pathname === "/") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(shell);
      return;
    }
    const relative = pathname.startsWith("/app")
      ? "index.html"
      : decodeURIComponent(pathname.slice(1));
    const file = path.resolve(root, relative);
    if (
      !file.startsWith(path.resolve(root) + path.sep) ||
      !fs.existsSync(file) ||
      !fs.statSync(file).isFile()
    ) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const type =
      {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css",
        ".js": "application/javascript",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".svg": "image/svg+xml",
      }[path.extname(file)] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
  server.listen(port, "127.0.0.1", () =>
    console.log("Miniapp preview http://127.0.0.1:" + server.address().port),
  );
  return server;
}
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
)
  serve();
