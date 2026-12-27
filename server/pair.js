// Asks the running office for a fresh pairing code.
const http = require("http"), fs = require("fs"), path = require("path");
let c; try { c = JSON.parse(fs.readFileSync(path.join(process.env.OP_PRIVATE || path.join(__dirname, "..", "private"), "local.json"), "utf8")); } catch { console.log("Start OP first."); process.exit(1); }
const r = http.request({ host: "127.0.0.1", port: c.port, path: "/internal/pair", method: "POST", headers: { authorization: "Bearer " + c.key } }, res => { let s = ""; res.on("data", d => s += d); res.on("end", () => console.log(res.statusCode === 200 ? "\n  Pairing code: " + JSON.parse(s).code + "  (works once, for 10 minutes)\n" : "That didn't work. Restart OP and try again.")); });
r.on("error", () => console.log("Start OP first.")); r.end();
