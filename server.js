// Cut Gift — local GIF crop tool server (no dependencies, Node 18+)
// Run: node server.js  → opens http://localhost:8787
const http = require("http");
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const PORT = Number(process.env.PORT) || 8787;
const PUBLIC = path.join(__dirname, "public");
// When packaged as an .exe (Node single executable), web files are embedded as assets.
const sea = (() => {
  try { const s = require("node:sea"); return s.isSea() ? s : null; } catch { return null; }
})();
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const MAX_BYTES = 200 * 1024 * 1024;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

function isGif(buf) {
  return buf.length > 6 && buf.slice(0, 3).toString("latin1") === "GIF";
}

async function get(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "image/gif,image/*;q=0.9,text/html;q=0.8,*/*;q=0.5" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`Máy chủ trả về lỗi ${res.status} cho ${url}`);
  const ab = await res.arrayBuffer();
  if (ab.byteLength > MAX_BYTES) throw new Error("File quá lớn (> 200MB)");
  return { buf: Buffer.from(ab), type: res.headers.get("content-type") || "", finalUrl: res.url };
}

// Turn known page/media links into direct .gif links
function rewriteKnown(url) {
  let u;
  try { u = new URL(url); } catch { return [url]; }
  const host = u.hostname.replace(/^www\./, "");
  const out = [];
  // Giphy: giphy.com/gifs/some-name-ID  or media*.giphy.com/media/ID/xxx.webp|mp4
  if (host.endsWith("giphy.com")) {
    let id = null;
    const m1 = u.pathname.match(/\/media\/(?:v1\.[^/]+\/)?([A-Za-z0-9]+)\//);
    const m2 = u.pathname.match(/\/(?:gifs|stickers|embed)\/(?:[^/]*-)?([A-Za-z0-9]+)\/?$/);
    if (m1) id = m1[1]; else if (m2) id = m2[1];
    if (id) out.push(`https://i.giphy.com/media/${id}/giphy.gif`, `https://media.giphy.com/media/${id}/giphy.gif`);
  }
  out.push(url);
  return out;
}

// Find a .gif URL inside an HTML page
function findGifInHtml(html, base) {
  const cands = [];
  const meta = /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:url|og:image:secure_url|twitter:image)["'][^>]*>/gi;
  let m;
  while ((m = meta.exec(html))) {
    const c = m[0].match(/content=["']([^"']+)["']/i);
    if (c) cands.push(c[1]);
  }
  const re = /https?:\\?\/\\?\/[^"'\s<>()]+?\.gif(?:\?[^"'\s<>()]*)?/gi;
  while ((m = re.exec(html))) cands.push(m[0].replace(/\\\//g, "/"));
  const abs = cands
    .map((c) => { try { return new URL(c.replace(/&amp;/g, "&"), base).href; } catch { return null; } })
    .filter(Boolean);
  // prefer real .gif
  abs.sort((a, b) => (/\.gif(\?|$)/i.test(b) ? 1 : 0) - (/\.gif(\?|$)/i.test(a) ? 1 : 0));
  return [...new Set(abs)];
}

async function resolveGif(url) {
  const tried = [];
  for (const u of rewriteKnown(url)) {
    tried.push(u);
    let r;
    try { r = await get(u); } catch (e) { continue; }
    if (isGif(r.buf)) return r;
    if (/text\/html/i.test(r.type) || r.buf.slice(0, 200).toString("utf8").trim().startsWith("<")) {
      const html = r.buf.toString("utf8");
      for (const c of findGifInHtml(html, r.finalUrl).slice(0, 8)) {
        for (const cu of rewriteKnown(c)) {
          if (tried.includes(cu)) continue;
          tried.push(cu);
          try {
            const r2 = await get(cu);
            if (isGif(r2.buf)) return r2;
          } catch {}
        }
      }
    }
  }
  throw new Error("Không tìm thấy ảnh GIF ở link này. Hãy dùng link trực tiếp tới file .gif (chuột phải vào ảnh → Copy image address).");
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  if (u.pathname === "/api/fetch") {
    const target = u.searchParams.get("url") || "";
    if (!/^https?:\/\//i.test(target)) {
      res.writeHead(400, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "Link không hợp lệ (cần bắt đầu bằng http/https)" }));
    }
    try {
      const r = await resolveGif(target);
      let name = "image";
      try { name = decodeURIComponent(path.basename(new URL(r.finalUrl).pathname)).replace(/\.[a-z0-9]+$/i, "") || "image"; } catch {}
      res.writeHead(200, {
        "Content-Type": "image/gif",
        "Cache-Control": "no-store",
        "X-File-Name": encodeURIComponent(name),
        "X-Source-Url": encodeURIComponent(r.finalUrl),
      });
      return res.end(r.buf);
    } catch (e) {
      res.writeHead(422, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ error: e.message }));
    }
  }
  let p = u.pathname === "/" ? "/index.html" : u.pathname;
  if (sea) {
    const name = decodeURIComponent(p).replace(/^\/+/, "");
    try {
      const data = Buffer.from(sea.getAsset(name));
      res.writeHead(200, { "Content-Type": MIME[path.extname(name)] || "application/octet-stream" });
      return res.end(data);
    } catch { res.writeHead(404); return res.end("Not found"); }
  }
  const file = path.normalize(path.join(PUBLIC, decodeURIComponent(p)));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    // Cut Gift is already running: just open the page again.
    console.log("Cut Gift đã đang chạy, mở lại trang…");
    if (!process.env.NO_OPEN) exec(process.platform === "win32" ? `start "" http://localhost:${PORT}` : `open http://localhost:${PORT}`);
    setTimeout(() => process.exit(0), 1500);
  } else { console.error(e); }
});

server.listen(PORT, "127.0.0.1", () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Cut Gift đang chạy: ${url}  (Ctrl+C để tắt)`);
  if (!process.env.NO_OPEN) exec(process.platform === "win32" ? `start "" ${url}` : `open ${url}`);
});
