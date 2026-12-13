const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, "public");
const SITE = "Fenton Baking Company";
const MAIL = {
  key: (process.env.BREVO_API_KEY || "").trim(),
  alias: "jarvis+websites@onsmalltalk.com",
  to: "cupcakesfenton@gmail.com",
};
const MAIL_READY = MAIL.key.length > 10 && MAIL.to.includes("@");
const BREVO_API = "https://api.brevo.com/v3/smtp/email";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

// 1x1 transparent GIF used for the open-tracking pixel.
const PIXEL = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);
const NOINDEX = { "x-robots-tag": "noindex, nofollow" };

function send(res, code, type, body, extra) {
  const headers = Object.assign({ "content-type": type }, NOINDEX, extra || {});
  res.writeHead(code, headers);
  res.end(body);
}

function serveStatic(p, res) {
  let file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) return send(res, 403, "text/plain", "forbidden");
  if (p === "/" || p === "") file = path.join(ROOT, "index.html");
  let st;
  try {
    st = fs.statSync(file);
  } catch (e) {
    // extension-less route -> try <route>.html, then 404
    if (!path.extname(file)) {
      try {
        st = fs.statSync(file + ".html");
        file = file + ".html";
      } catch (e2) {
        return send(res, 404, "text/html; charset=utf-8", notFoundPage());
      }
    } else {
      return send(res, 404, "text/html; charset=utf-8", notFoundPage());
    }
  }
  if (st.isDirectory()) file = path.join(file, "index.html");
  try {
    st = fs.statSync(file);
  } catch (e) {
    return send(res, 404, "text/html; charset=utf-8", notFoundPage());
  }
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";
  res.writeHead(200, Object.assign({ "content-type": type }, NOINDEX));
  fs.createReadStream(file).pipe(res);
}

function notFoundPage() {
  try {
    return fs.readFileSync(path.join(ROOT, "404.html"), "utf8");
  } catch (e) {
    return "<!doctype html><title>404</title><h1>Not found</h1>";
  }
}

function readBody(req, cb) {
  let data = "";
  req.on("data", (c) => {
    data += c;
    if (data.length > 100000) req.destroy();
  });
  req.on("end", () => cb(data));
}

http
  .createServer((req, res) => {
    res.setHeader("x-robots-tag", "noindex, nofollow");
    let p = decodeURIComponent(req.url.split("?")[0]).replace(/\/$/, "");
    if (p === "") p = "/";
    if (p === "/open" && (req.method === "GET" || req.method === "HEAD")) {
      const q = new URLSearchParams(req.url.split("?")[1] || "");
      console.log(
        "OPEN " +
          SITE +
          " " +
          JSON.stringify({
            t: (q.get("t") || "").slice(0, 120),
            ua: (req.headers["user-agent"] || "").slice(0, 60),
            ts: new Date().toISOString(),
          })
      );
      res.writeHead(
        200,
        Object.assign(
          { "content-type": "image/gif", "cache-control": "no-store, no-cache, must-revalidate" },
          NOINDEX
        )
      );
      return res.end(PIXEL);
    }
    if (p === "/pixel.gif" && (req.method === "GET" || req.method === "HEAD")) {
      res.writeHead(
        200,
        Object.assign({ "content-type": "image/gif", "cache-control": "no-store" }, NOINDEX)
      );
      return res.end(PIXEL);
    }
    if (req.url.indexOf("utm_") !== -1) {
      const q = new URLSearchParams(req.url.split("?")[1] || "");
      console.log(
        "CLICK " +
          SITE +
          " " +
          JSON.stringify({
            c: (q.get("utm_content") || "").slice(0, 120),
            path: p.slice(0, 100),
            ua: (req.headers["user-agent"] || "").slice(0, 60),
            ts: new Date().toISOString(),
          })
      );
    }
    if (p === "/healthz") {
      res.writeHead(200, Object.assign({ "content-type": "text/plain" }, NOINDEX));
      return res.end("ok");
    }
    if (req.method === "POST" && p === "/contact") {
      if ((req.headers["content-type"] || "").split(";")[0] !== "application/x-www-form-urlencoded") {
        res.writeHead(415, Object.assign({ "content-type": "text/plain" }, NOINDEX));
        return res.end("expected a plain form post");
      }
      return readBody(req, (raw) => {
        const F = Object.fromEntries(new URLSearchParams(raw));
        const name = (F.name || "").slice(0, 120),
          phone = (F.phone || "").slice(0, 60),
          email = (F.email || "").slice(0, 120),
          message = (F.message || "").slice(0, 4000);
        if (!name.trim() || !message.trim()) {
          res.writeHead(400, Object.assign({ "content-type": "text/plain" }, NOINDEX));
          return res.end("name and message are required");
        }
        console.log(
          "CONTACT " +
            SITE +
            " " +
            JSON.stringify({ name, phone, email, message, t: new Date().toISOString() })
        );
        if (!MAIL_READY) {
          res.writeHead(503, Object.assign({ "content-type": "text/plain" }, NOINDEX));
          return res.end("form mailbox not configured yet");
        }
        const payload = {
          sender: { name: SITE, email: MAIL.alias },
          to: [{ email: MAIL.to }],
          subject: `[${SITE}] website contact from ${name}`,
          textContent: `Name: ${name}\nPhone: ${phone || "-"}\nEmail: ${
            email || "-"
          }\n\n${message}\n\n— sent via the Fenton Baking Company site, ${new Date().toISOString()}`,
        };
        if (/^[^@\s]+@[^@\s]+$/.test(email)) payload.replyTo = { email };
        fetch(BREVO_API, {
          method: "POST",
          headers: { "api-key": MAIL.key, "content-type": "application/json" },
          body: JSON.stringify(payload),
        })
          .then((r) => {
            if (!r.ok)
              return r.text().then((t) => {
                throw new Error(`relay HTTP ${r.status}: ${t.slice(0, 200)}`);
              });
            return r.json();
          })
          .then((j) => {
            console.log("MAILSENT " + SITE + " " + (j && j.messageId ? j.messageId : "accepted"));
            res.writeHead(303, Object.assign({ location: "/thanks" }, NOINDEX));
            res.end();
          })
          .catch((err) => {
            console.log("MAILERR " + SITE + " " + err.message);
            res.writeHead(
              502,
              Object.assign({ "content-type": "text/html; charset=utf-8" }, NOINDEX)
            );
            res.end(
              '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Couldn\'t send just now</title><meta name="robots" content="noindex"></head><body><h1>Couldn\'t send just now</h1><p>Your note couldn\'t go out just now — please try again in a moment, or reach out again a little later.</p></body></html>'
            );
          });
      });
    }
    if (req.method === "GET" || req.method === "HEAD") return serveStatic(p, res);
    res.writeHead(405, Object.assign({ "content-type": "text/plain" }, NOINDEX));
    res.end("method not allowed");
  })
  .listen(PORT, () => console.log(SITE + " site on :" + PORT));