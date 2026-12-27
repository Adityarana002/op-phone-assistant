/* Shown by the doorman when the phone opens OP while the office is closed. */
"use strict";
const N = window.Native, msg = document.getElementById("msg"), go = document.getElementById("go");
let key = ""; try { key = (N ? N.load("key") : localStorage.getItem("op-key")) || ""; } catch {}
N?.ready();
const up = async () => { try { return (await fetch("/api/state", { headers: { authorization: "Bearer " + key } })).status !== 503; } catch { return false; } };
const nap = ms => new Promise(r => setTimeout(r, ms));
if (!key) { go.hidden = true; msg.textContent = "This phone isn't paired yet, so it can't start OP. Open Start OP on the laptop."; }
go.onclick = async () => {
  go.disabled = true; msg.textContent = "Starting OP. This takes a few seconds.";
  try {
    const r = await fetch("/api/start", { method: "POST", headers: { authorization: "Bearer " + key } });
    if (r.status === 401) throw new Error("This phone isn't paired any more. Open Start OP on the laptop, then pair it again.");
    if (!r.ok && r.status !== 404) throw new Error((await r.json()).error);
    for (let i = 0; i < 40; i++) { await nap(500); if (await up()) return location.replace("/"); }
    throw new Error("OP didn't start. Try again, or ask Claude to start OP.");
  } catch (e) { msg.textContent = e.message === "Failed to fetch" ? "I lost the laptop. Check it's on and Tailscale is connected." : e.message; go.disabled = false; }
};
/* If OP gets started another way, go straight in. */
(async () => { for (;;) { await nap(4000); if (!document.hidden && !go.disabled && await up()) return location.replace("/"); } })();
