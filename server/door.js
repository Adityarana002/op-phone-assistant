// OP's doorman: a small hidden program that stays on while the office (server.js) is closed, so the phone can start it.
// It opens, restarts and closes the office. While the office is closed it answers on the same address, 127.0.0.1 only,
// and the only thing it will do is start the office for a paired phone. Laptop commands (start.js) arrive on a local pipe.
"use strict";
const http = require("http"), net = require("net"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { spawn, execFile } = require("child_process");
const ROOT = path.resolve(__dirname, ".."), DATA = process.env.OP_DATA || path.join(ROOT, "data"), PRIV = process.env.OP_PRIVATE || path.join(ROOT, "private");
const PORT = Number(process.env.OP_PORT || 8710), PIPE = "\\\\.\\pipe\\op-door-" + PORT, RESTART = 42;
const log = (...a) => { try { fs.appendFileSync(path.join(DATA, "server.log"), new Date().toISOString() + " [doorman] " + a.join(" ") + "\n"); } catch {} };

let office = null, stopping = false, door = null, other = false, timer = 0, crashes = [];
const state = () => office ? (stopping ? "closing" : "open") : other ? "open" : "closed";

/* ---------- the office ---------- */
function open() {
  if (office || other) return;
  clearTimeout(timer);
  const go = () => {
    if (office) return;
    const p = office = spawn(process.execPath, [path.join(__dirname, "server.js")], { cwd: ROOT, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"] });
    stopping = false; log("Opening the office, process", p.pid);
    let gone = false;
    const left = code => {
      if (gone) return; gone = true; office = null;
      if (code === RESTART) return open();
      if (code === 0 || stopping) { stopping = false; log("The office is closed"); return stand(); }
      crashes = crashes.filter(t => t > Date.now() - 10 * 60e3).concat(Date.now());
      log("The office stopped by itself, code", code);
      if (crashes.length > 3) { log("It keeps stopping, so I'm leaving it closed"); crashes = []; return stand(); }
      timer = setTimeout(open, 1500);
    };
    p.on("exit", left); p.on("error", e => { log("Couldn't open the office:", e.message); left(1); });
  };
  if (!door) return go();
  const d = door; door = null; d.close(go); d.closeAllConnections();
}
function close() {
  if (!office) return clearTimeout(timer), stand();
  if (stopping) return;
  stopping = true; const p = office; try { p.send("stop"); } catch {}
  setTimeout(() => { if (office === p) execFile("taskkill", ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true }, () => {}); }, 6000);
}
function restart() { if (office && !stopping) office.send("restart"); else open(); }

/* ---------- while it's closed ---------- */
const same = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const PAGES = { "/closed.js": ["closed.js", "text/javascript; charset=utf-8"] }, HOME = ["closed.html", "text/html; charset=utf-8"];
const CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
function answer(req, res) {
  const url = new URL(req.url, "http://x"), json = (code, v) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(v)); };
  req.resume();
  if (req.method === "POST" && url.pathname === "/api/start") {
    let list; try { list = JSON.parse(fs.readFileSync(path.join(PRIV, "devices.json"), "utf8")); } catch { return json(503, { error: "I couldn't check this phone's pairing. Start OP on the laptop." }); }
    const k = (/^Bearer (\S+)$/.exec(req.headers.authorization || "") || [])[1], h = k && crypto.createHash("sha256").update(k).digest("hex");
    const d = h && list.find(d => same(d.hash, h));
    if (!d) return json(401, { error: "This phone isn't paired" });
    log("Start asked for by", d.name); json(200, { starting: true }); return void setTimeout(open, 150);
  }
  if (req.method !== "GET" || /^\/(api|internal)\//.test(url.pathname) || url.pathname === "/op.apk") return json(503, { closed: true, error: "OP is closed on the laptop." });
  if (path.extname(url.pathname) && !PAGES[url.pathname]) return json(404, { error: "Not found" });
  const [file, type] = PAGES[url.pathname] || HOME;
  res.writeHead(200, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": CSP });
  res.end(fs.readFileSync(path.join(__dirname, file)));
}
// Takes the address. If an office opened some other way has it, wait until that one has been gone for a few seconds.
function stand() {
  clearTimeout(timer); if (office || door) return;
  const s = http.createServer((q, r) => { try { answer(q, r); } catch { r.destroy(); } });
  s.once("error", e => { if (door === s) door = null; if (e.code === "EADDRINUSE") other = true; else log(e.message); timer = setTimeout(stand, 2000); });
  s.listen(PORT, "127.0.0.1", () => {
    if (office) return s.close();
    if (other) { other = false; s.close(); timer = setTimeout(stand, 6000); return; }
    door = s;
  });
}

/* ---------- commands from this laptop ---------- */
const pipe = net.createServer(c => {
  c.on("error", () => {}); c.setEncoding("utf8");
  c.once("data", d => {
    const w = d.trim(), was = state();
    if (w === "start") open(); else if (w === "stop") close(); else if (w === "restart") restart();
    c.end(JSON.stringify({ was, now: state(), other }) + "\n");
  });
});
pipe.on("error", e => { log(e.code === "EADDRINUSE" ? "A doorman is already here" : e.message); process.exit(1); });
pipe.listen(PIPE, () => { log("On duty, process", process.pid); if (process.argv[2] === "start") probe(open); else stand(); });
// Don't open a second office next to one that's already running.
function probe(free) {
  const s = http.createServer(); s.once("error", () => { other = true; timer = setTimeout(stand, 2000); });
  s.listen(PORT, "127.0.0.1", () => s.close(free));
}
process.on("uncaughtException", e => log("Doorman error:", e.stack || e));
