// node server/start.js [start|restart|stop|status]   Opens OP from this laptop, or from Claude on the phone. Waits and says how it went.
"use strict";
const net = require("net"), http = require("http"), path = require("path"), { execFileSync } = require("child_process");
const PORT = Number(process.env.OP_PORT || 8710), PIPE = "\\\\.\\pipe\\op-door-" + PORT, want = process.argv[2] || "start";
if (!["start", "restart", "stop", "status"].includes(want)) { console.log("Use start, restart, stop or status."); process.exit(1); }
const nap = ms => new Promise(r => setTimeout(r, ms));
const tell = w => new Promise(ok => { const c = net.connect(PIPE, () => c.write(w)); let s = ""; c.setEncoding("utf8"); c.on("data", d => s += d); c.on("end", () => { try { ok(JSON.parse(s)); } catch { ok(null); } }); c.on("error", () => ok(null)); });
// Only the office answers /api/state with 401. The doorman says 503.
const officeUp = () => new Promise(ok => { const r = http.get({ host: "127.0.0.1", port: PORT, path: "/api/state", timeout: 2000 }, x => { x.resume(); ok(x.statusCode === 401); }); r.on("error", () => ok(false)); r.on("timeout", () => r.destroy()); });
// Started through Windows itself, so it doesn't close along with the window or app that ran this.
function callDoorman() {
  const line = `"${process.execPath}" "${path.join(__dirname, "door.js")}" start`, q = s => "'" + s.replace(/'/g, "''") + "'";
  const ps = `$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${q(line)}; CurrentDirectory = ${q(path.resolve(__dirname, ".."))}; ProcessStartupInformation = $s }; exit $r.ReturnValue`;
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, stdio: "pipe" });
}
(async () => {
  let r = await tell(want);
  if (want === "status") { const up = await officeUp(); console.log(up ? "OP is running." : r ? "OP is closed. The phone can start it." : "OP is closed, and the phone can't start it until you run this once."); return; }
  if (want === "stop") { if (r?.other) return console.log("OP was opened in its own window. Close that window."); for (let i = 0; i < 40 && await officeUp(); i++) await nap(250); const up = await officeUp(); console.log(up ? "OP is still running." : "OP is closed." + (r ? " The phone can start it again." : "")); process.exitCode = up ? 1 : 0; return; }
  if (want === "restart" && r?.other) { console.log("OP was opened in its own window, so I can't restart it from here. Use Restart OP in the app, or close that window and start it again."); process.exitCode = 1; return; }
  if (!r) callDoorman();
  if (want === "restart" && r) await nap(1500);
  for (let i = 0; i < 80; i++) { if (await officeUp()) return console.log(r?.was === "open" && want === "start" ? "OP was already running." : "OP is running."); await nap(250); }
  console.log("OP didn't start. The reason should be at the end of data\\server.log."); process.exitCode = 1;
})().catch(e => { console.log("OP didn't start: " + e.message); process.exitCode = 1; });
