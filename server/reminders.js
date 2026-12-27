// The laptop's side of reminders. It only keeps the list: the phone saves its own copy and makes them go off (android/.../Reminders.java).
// Each reminder is { text, at, repeat, done, v, saved }. v changes with every edit, and saved === v means the phone has confirmed this version.
"use strict";
const DAY = { daily: 1, weekdays: 1, weekly: 7 };
// The next time a repeating reminder is due. Same rules as Plan.next on the phone.
function next(at, repeat, now = Date.now()) {
  if (!DAY[repeat]) return at;
  const d = new Date(at), off = () => repeat === "weekdays" && (d.getDay() === 0 || d.getDay() === 6);
  while (d.getTime() <= now || off()) d.setDate(d.getDate() + DAY[repeat]);
  return d.getTime();
}
let lastV = 0;
const version = () => lastV = Math.max(Date.now(), lastV + 1);
// Tidies a reminder after any change to it.
function tidy(r) {
  if (!Number.isFinite(r.at) || r.at < 1e12 || r.at > Date.now() + 5 * 366 * 864e5) throw new Error("That reminder needs a date and time within five years");
  if (r.repeat && !r.done) r.at = next(r.at, r.repeat);
  r.v = version(); return r;
}
const live = all => Object.entries(all).filter(([, r]) => !r.done).map(([id, r]) => ({ id, text: r.text, at: r.at, repeat: r.repeat || "", v: r.v })).sort((a, b) => a.at - b.at);
// What the phone reports: news (done or snoozed there) and saved ({ id: v } now on the phone). Says whether anything changed.
function fromPhone(all, { news, saved }) {
  let hit = false; const get = id => Object.hasOwn(all, String(id)) ? all[id] : null;
  for (const n of Array.isArray(news) ? news : []) {
    const r = get(n?.id); if (!r || r.done || r.repeat || r.v !== n.v) continue; // edited here since, so the edit wins
    if (n.what === "done") { r.done = true; hit = true; } else if (n.what === "snooze" && Number.isFinite(n.at) && n.at > 1e12) { r.at = n.at; hit = true; }
  }
  for (const [id, v] of Object.entries(saved || {})) { const r = get(id); if (r && r.v === v && r.saved !== v) { r.saved = v; hit = true; } }
  return hit;
}
const words = (at, repeat) => {
  const d = new Date(at), time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }), day = d.toLocaleDateString("en-IN", { weekday: "long" });
  return repeat === "daily" ? "every day at " + time : repeat === "weekdays" ? "Monday to Friday at " + time : repeat === "weekly" ? "every " + day + " at " + time : d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }) + ", " + time;
};
// "2026-12-25T18:00" on the laptop's clock, or minutes from now.
function when(a, now = Date.now()) {
  if (a.in_minutes != null) { const m = Number(a.in_minutes); if (!(m > 0)) throw new Error("in_minutes must be more than 0"); return now + m * 60e3; }
  const m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)/.exec(String(a.when || "")); if (!m) throw new Error("Give when as YYYY-MM-DDTHH:MM, or in_minutes. " + clock(now));
  const [y, mo, d, h, mi] = m.slice(1).map(Number), t = new Date(y, mo - 1, d, h, mi);
  if (t.getMonth() !== mo - 1 || t.getDate() !== d || t.getHours() !== h || mi > 59) throw new Error("That date or time doesn't exist");
  if (t <= now && !DAY[a.repeat]) throw new Error("That time has already passed. " + clock(now));
  return t.getTime();
}
const clock = (now = Date.now()) => "It's now " + words(now) + ".";
module.exports = { next, tidy, live, fromPhone, words, when, clock, REPEAT: ["", ...Object.keys(DAY)] };
