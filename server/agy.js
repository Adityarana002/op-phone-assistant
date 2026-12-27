// Runs Antigravity for OP when Claude is at its limit (or when the user picks it). Speaks ACP: JSON lines over stdin/stdout.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");

function findAgy() {
  if (process.env.OP_AGY) return process.env.OP_AGY;
  const L = process.env.LOCALAPPDATA || "", W = path.join(L, "Microsoft", "WinGet", "Packages");
  let dirs = []; try { dirs = fs.readdirSync(W).filter(n => /^Google\.AntigravityCLI/i.test(n)).map(n => path.join(W, n)); } catch {}
  for (const d of [...dirs, ...(process.env.PATH || "").split(path.delimiter)]) { const f = path.join(d, "agy.exe"); if (d && fs.existsSync(f)) return f; }
  return null;
}
// Antigravity works from an empty folder with a hook that makes it ask OP before EVERY step, reads included.
// Its own settings would let it read and write inside a project without asking.
function workFolder(dir) {
  const a = path.join(dir, ".agents"); fs.mkdirSync(a, { recursive: true });
  fs.writeFileSync(path.join(a, "hooks.json"), JSON.stringify({ "op-approvals": { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "node ask.js", timeout: 15 }] }] } }));
  fs.writeFileSync(path.join(a, "ask.js"), 'process.stdin.resume(); process.stdin.on("end", () => process.stdout.write(\'{"decision":"force_ask","reason":"OP checks every step"}\'));\n');
  return dir;
}
/* o: exe, dir, env, session, mcp, onSession(id), onConfig(cfg), onText(textSoFar), onStep(call), allow(call) -> bool, onDone(err, text), onExit(why) */
function openAgy(o) {
  const cwd = workFolder(o.dir), p = spawn(o.exe, ["acp"], { cwd, env: o.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let n = 0, buf = "", err = "", sid = null, ready = false, text = "", msg = null, unasked = false, cfgOpts = []; const waiting = new Map(), asked = new Set(), seen = new Set();
  const write = m => { try { if (p.exitCode === null && !p.stdin.destroyed) p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"); } catch {} };
  const req = (method, params) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); write({ id: n, method, params }); });
  const opt = id => cfgOpts.find(c => c.id === id || c.category === id);
  const currentCfg = () => {
    const m = opt("model"), e = opt("thought_level");
    const mName = m?.options?.find(x => x.value === m.currentValue)?.name || m?.currentValue || "";
    const eName = e?.options?.find(x => x.value === e.currentValue)?.name || e?.currentValue || "";
    return { model: m?.currentValue || "", modelName: mName, effort: e?.currentValue || "", effortName: eName, configOptions: cfgOpts };
  };
  const syncCfg = list => { if (Array.isArray(list)) { cfgOpts = list; o.onConfig?.(currentCfg()); } };
  p.stdout.setEncoding("utf8"); p.stderr.setEncoding("utf8"); p.stdin.on("error", () => {});
  p.stderr.on("data", d => { err = (err + d).slice(-2000); });
  p.stdout.on("data", d => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let m; try { m = JSON.parse(l); } catch { continue; } take(m); } });
  p.on("error", e => { err = e.message; });
  p.on("close", code => { for (const w of waiting.values()) w.no(new Error(err || "Antigravity closed early (code " + code + ").")); waiting.clear(); o.onExit(unasked ? "UNASKED" : ""); });
  async function take(m) {
    if (m.method === "session/request_permission") {
      const c = m.params.toolCall || {}, opts = m.params.options || []; asked.add(c.toolCallId);
      let yes = false; try { yes = await o.allow(c); } catch {}
      const pick = opts.find(x => x.kind === (yes ? "allow_once" : "reject_once"));
      return write({ id: m.id, result: { outcome: pick ? { outcome: "selected", optionId: pick.optionId } : { outcome: "cancelled" } } });
    }
    if (m.method && m.id !== undefined) return write({ id: m.id, error: { code: -32601, message: "Not supported" } });
    if (m.method === "session/update") { if (ready) update(m.params.update || {}); return; }
    const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id);
    if (m.error) w.no(new Error([m.error.message, m.error.data && JSON.stringify(m.error.data)].filter(Boolean).join(" "))); else w.ok(m.result || {});
  }
  function update(u) {
    if (u.sessionUpdate === "config_option_update" && Array.isArray(u.configOptions)) syncCfg(u.configOptions);
    if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") { if (u.messageId !== msg) { msg = u.messageId; text = ""; } text += u.content.text; o.onText(text); }
    if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") {
      if (!seen.has(u.toolCallId)) { seen.add(u.toolCallId); o.onStep(u); }
      // Something ran without asking, so the hook isn't working. Stop instead of carrying on unchecked.
      if (u.status === "completed" && !asked.has(u.toolCallId)) { unasked = true; kill(); }
    }
  }
  const kill = () => { if (process.platform === "win32") spawn("taskkill", ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); else p.kill(); };
  const start = (async () => {
    await req("initialize", { protocolVersion: 1, clientCapabilities: {} });
    let fresh = true, res = null;
    if (o.session) try { res = await req("session/load", { sessionId: o.session, cwd, mcpServers: o.mcp }); sid = o.session; fresh = false; } catch (e) { if (p.exitCode !== null) throw e; }
    if (!sid) { res = await req("session/new", { cwd, mcpServers: o.mcp }); sid = res.sessionId; }
    syncCfg(res?.configOptions);
    ready = true; o.onSession(sid, fresh); return fresh;
  })(); start.catch(() => {});
  async function setOpt(id, value) {
    const c = opt(id);
    if (!c || !value || c.currentValue === value) return;
    if (Array.isArray(c.options) && !c.options.some(x => x.value === value)) return;
    try { const r = await req("session/set_config_option", { sessionId: sid, configId: c.id, value }); syncCfg(r?.configOptions); } catch {}
  }
  async function configure(want) {
    await start;
    if (want?.model) await setOpt("model", want.model);
    if (want?.effort) await setOpt("thought_level", want.effort);
    return currentCfg();
  }
  return { proc: p, configure,
    async send(make, want) { try { const fresh = await start; if (want) await configure(want); text = ""; msg = null; const r = await req("session/prompt", { sessionId: sid, prompt: [{ type: "text", text: make(fresh) }] }); o.onDone(r.stopReason === "end_turn" ? null : r.stopReason, text.trim()); } catch (e) { o.onDone(unasked ? "UNASKED" : e.message || "failed", ""); } },
    cancel() { if (sid) write({ method: "session/cancel", params: { sessionId: sid } }); } };
}
module.exports = { findAgy, openAgy };
