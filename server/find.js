"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
// The newest Claude on this laptop: a normal install first, then the copy inside the Claude desktop app.
function findClaude() {
  if (process.env.OP_CLAUDE) return process.env.OP_CLAUDE;
  const L = process.env.LOCALAPPDATA || "", found = [];
  const ls = d => { try { return fs.readdirSync(d).map(n => path.join(d, n)); } catch { return []; } };
  const own = path.join(os.homedir(), ".local", "bin", "claude.exe");
  if (fs.existsSync(own)) return own;
  const roots = [...ls(path.join(L, "Claude-Data")), ...ls(path.join(L, "Packages")).filter(p => /claude/i.test(p)).flatMap(p => [path.join(p, "LocalCache", "Local", "Claude"), path.join(p, "LocalCache", "Roaming", "Claude"), ...ls(path.join(p, "LocalCache", "Local", "Claude-Data"))])];
  for (const r of roots) for (const v of ls(path.join(r, "claude-code"))) for (const p of [v, ...ls(v)]) { const exe = path.join(p, "claude.exe"); try { found.push([fs.statSync(exe).mtimeMs, exe]); } catch {} }
  found.sort((a, b) => b[0] - a[0]);
  return found[0]?.[1] || null;
}
module.exports = { findClaude };
