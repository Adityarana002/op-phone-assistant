// node server/queue.test.js   Tests the job line in a separate office: own port, own folders, a pretend Claude. No tokens, and the live OP isn't touched.
"use strict";
const a = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), crypto = require("crypto"), { spawn } = require("child_process");
const T = fs.mkdtempSync(path.join(os.tmpdir(), "op-queue-")), DATA = path.join(T, "data"), PRIV = path.join(T, "private"), PORT = 18000 + Math.floor(Math.random() * 2000), PHONE = "test-phone";
for (const d of [DATA, PRIV]) fs.mkdirSync(d);
fs.writeFileSync(path.join(PRIV, "devices.json"), JSON.stringify([{ name: "Test", hash: crypto.createHash("sha256").update(PHONE).digest("hex"), at: 1 }]));
fs.writeFileSync(path.join(DATA, "ai.json"), JSON.stringify({ pick: "claude", light: false }));
// The pretend Claude finishes a job when a file named after the job's text appears, holding "ok", "fail", "stuck" or "limit".
const FAKE = path.join(T, "claude.js");
fs.writeFileSync(FAKE, `const fs = require("fs"), path = require("path"), T = ${JSON.stringify(T)};
if (process.argv[2] === "auth") { console.log(JSON.stringify({ loggedIn: !fs.existsSync(path.join(T, "signedout")) })); process.exit(); }
const say = o => console.log(JSON.stringify({ session_id: "s" + process.pid, ...o }));
require("readline").createInterface({ input: process.stdin }).on("line", l => {
  const text = JSON.parse(l).message?.content[0].text || "", name = (/job-(\\w+)/.exec(text) || [])[1]; if (!name) return;
  say({ type: "system", subtype: "init" });
  const f = path.join(T, "end-" + name), t = setInterval(() => { let how; try { how = fs.readFileSync(f, "utf8"); fs.unlinkSync(f); } catch { return; } if (!how) return; clearInterval(t);
    if (how === "limit") say({ type: "result", subtype: "error", is_error: true, result: "usage limit reached" });
    else if (how === "fail") say({ type: "result", subtype: "error", is_error: true, result: "broke" });
    else say({ type: "result", subtype: "success", result: how === "stuck" ? "STUCK: tried job-" + name : "SUMMARY: did " + name + "\\nDETAIL: all of it" }); }, 40);
}).on("close", () => process.exit());`);
const nap = ms => new Promise(r => setTimeout(r, ms));
const call = (where, body, key = PHONE) => new Promise((ok, no) => { const r = http.request({ host: "127.0.0.1", port: PORT, path: where, method: body ? "POST" : "GET", headers: { authorization: "Bearer " + key, "content-type": "application/json" } }, x => { let s = ""; x.on("data", d => s += d); x.on("end", () => { try { ok(JSON.parse(s)); } catch (e) { no(e); } }); }); r.on("error", no); r.end(body && JSON.stringify(body)); });
const state = () => call("/api/state"), job = async id => (await state()).jobs.find(j => j.id === id);
const until = async (what, f) => { for (let i = 0; i < 500; i++) { if (await f().catch(() => 0)) return; await nap(80); } throw new Error("Waited too long for: " + what + "\n" + JSON.stringify((await state().catch(() => ({}))).jobs?.map(j => [j.title, j.state, j.reply]))); };
const is = (id, s) => until(id + " to be " + s, async () => (await job(id)).state === s);
const end = (name, how = "ok") => fs.writeFileSync(path.join(T, "end-" + name), how);
const add = async name => (await call("/api/job", { text: "job-" + name })).id;
const tool = (name, args, thread = "main") => call("/internal/tool", { thread, name, args }, JSON.parse(fs.readFileSync(path.join(PRIV, "local.json"), "utf8")).key);
const start = (name, more) => tool("start_job", { title: name, text: "job-" + name, size: "normal", why: "test", ...more }).then(r => { a.ok(r.result, JSON.stringify(r)); return r.result; });
let office;
async function open() {
  const env = { ...process.env, OP_DATA: DATA, OP_PRIVATE: PRIV, OP_PORT: String(PORT), OP_CLAUDE: FAKE }; 
  office = spawn(process.execPath, [path.join(__dirname, "server.js")], { env, stdio: ["ignore", "ignore", "inherit", "ipc"], windowsHide: true });
  await until("the office to open", async () => (await state()).info);
}
const shut = () => new Promise(r => { office.once("exit", r); office.send("stop"); });
(async () => {
  await open(); await until("sign-in check", async () => (await state()).info.claude === "ready");
  // in order, after done, failed and stopped
  const A = await add("a"), B = await add("b"), C = await add("c"), D = await add("d");
  await nap(600);
  a.deepStrictEqual(await Promise.all([A, B, C, D].map(async x => (await job(x)).state)), ["working", "waiting", "waiting", "waiting"]);
  end("a"); await is(B, "working"); a.strictEqual((await job(A)).state, "done"); a.strictEqual((await job(C)).state, "waiting");
  end("b", "fail"); await is(C, "working"); a.strictEqual((await job(B)).state, "failed"); a.strictEqual((await job(D)).state, "waiting");
  await call("/api/stop", { id: C }); await is(D, "working"); a.strictEqual((await job(C)).state, "stopped");
  // OP is told it's queued; run as well; cancel; the limit of three
  const e = await start("e"), f = await start("f"), g = await start("g", { together: true });
  a.ok(e.waiting_in_line && !e.started); a.strictEqual(e.place, 1); a.strictEqual(f.place, 2); a.deepStrictEqual(e.running_now, ["job-d"]); a.ok(g.started);
  await call("/api/jobs/run", { id: f.waiting_in_line }); await is(f.waiting_in_line, "working");
  a.match((await call("/api/jobs/run", { id: e.waiting_in_line })).error, /stays in line/);
  a.match((await call("/api/jobs/run", { id: f.waiting_in_line })).error, /already running/);
  const h = await start("h", { together: true }); a.ok(h.waiting_in_line); a.match(h.note, /Three jobs/);
  a.match((await call("/api/jobs/remove", { ids: [e.waiting_in_line] })).error, /in line/);
  await call("/api/stop", { id: h.waiting_in_line }); a.strictEqual((await job(h.waiting_in_line)).state, "stopped");
  end("d"); await is(D, "done"); await nap(700); a.strictEqual((await job(e.waiting_in_line)).state, "waiting"); // two still running
  a.strictEqual((await tool("waiting_job", { id: e.waiting_in_line, action: "run_now" })).result.started, e.waiting_in_line);
  end("e"); end("f"); end("g"); await is(e.waiting_in_line, "done"); await is(f.waiting_in_line, "done"); await is(g.started, "done");
  // an old job carried on waits too, and cancelling gives its report back
  const I = await add("i"); a.strictEqual((await call("/api/continue", { id: A, text: "" })).state, "waiting");
  a.match((await call("/api/continue", { id: A, text: "" })).error, /already waiting/);
  await tool("waiting_job", { id: A, action: "cancel" }); { const j = await job(A); a.strictEqual(j.state, "done"); a.strictEqual(j.reply, "did a"); }
  // a job that needs an answer is marked, and the one behind it waits
  const J = await add("j"), asked = tool("ask_user", { question: "Which one?" }, I);
  await until("the question", async () => (await state()).approvals.some(x => x.thread === I));
  { const l = (await tool("list_jobs", {})).result; a.strictEqual(l.find(x => x.id === I).needs_user_answer, true); a.strictEqual(l.find(x => x.id === J).place_in_line, 1); }
  await call("/api/answer", { id: (await state()).approvals[0].id, allow: true, text: "this" }); a.strictEqual((await asked).result.answer, "this");
  // a stuck job moves up a size without losing its turn
  end("i", "stuck"); await until("the move up", async () => (await job(I)).size === "hard"); await nap(600);
  a.strictEqual((await job(I)).state, "working"); a.strictEqual((await job(J)).state, "waiting");
  // a restart: the line is kept and carries on, signed out holds it
  const K = await add("k"); await nap(300); fs.writeFileSync(path.join(T, "signedout"), "1");
  await shut(); { const l = JSON.parse(fs.readFileSync(path.join(DATA, "jobs.json"), "utf8")); a.deepStrictEqual([J, K].map(x => l.find(j => j.id === x).state), ["waiting", "waiting"]); }
  await open(); await until("the hold", async () => /signing in/.test((await state()).info.hold)); await nap(500);
  a.notStrictEqual((await job(I)).state, "working"); a.strictEqual((await job(J)).state, "waiting");
  fs.unlinkSync(path.join(T, "signedout")); await is(J, "working"); a.strictEqual((await job(K)).state, "waiting"); // it checks again every 30 seconds
  // a usage limit holds the line instead of failing everything in it
  end("j", "limit"); await is(J, "failed"); await until("the limit hold", async () => /limit/.test((await state()).info.hold)); await nap(500); a.strictEqual((await job(K)).state, "waiting");
  a.strictEqual((await call("/api/jobs/run", { id: K })).state, "working"); // "Run now" still tries
  // "stop everything" empties the line too
  const L = await add("l"); await call("/api/say", { text: "stop everything" }); await is(K, "stopped"); await nap(700); a.strictEqual((await job(L)).state, "stopped");
  console.log("queue: all good");
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { if (office?.exitCode === null) await Promise.race([shut(), nap(4000)]); if (office?.exitCode === null) office.kill(); await nap(300); try { fs.rmSync(T, { recursive: true, force: true }); } catch {} process.exit(); });
