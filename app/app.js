"use strict";
/* The phone app. "Native" is the Android shell (android/): voice in, voice out, storage. In a browser it's missing and typing still works. */
const $ = id => document.getElementById(id);
const N = window.Native || null;
const el = (tag, props, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) k === "text" ? n.textContent = v : k.startsWith("on") ? n[k] = v : v === false || v == null ? 0 : n.setAttribute(k, v);
  n.append(...kids.flat().filter(Boolean)); return n;
};
const store = { get(k) { try { return (N ? N.load(k) : localStorage.getItem("op-" + k)) || ""; } catch { return ""; } }, set(k, v) { try { N ? N.save(k, v) : localStorage.setItem("op-" + k, v); } catch {} } };
const rs = n => "₹" + Number(n || 0).toLocaleString("en-IN");
const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };
const STAGES = ["Idea", "Built", "Live", "Paid"], WORK = { waiting: "Waiting on you", doing: "In progress", done: "Done" };
const PLACES = { workshop: "Going on", inbox: "New", parked: "Parked", out: "Dropped" };
const JOB = { working: "Working", waiting: "Waiting", done: "Done", failed: "Didn't work", stopped: "Stopped" };

const wide = matchMedia("(min-width:900px)");
let D = { board: { items: {}, quests: {}, lessons: {}, reminders: {}, meta: {} }, chat: [], jobs: [], approvals: [], info: {} };
let key = store.get("key"), online = false, busy = false, mode = "off", tab = "talk", place = "workshop", agent = "OP", live = "", step = "", active = null, page = "", seen = "", chatOpen = false, trail = [], flash = 0, showAllJobs = false, agentsData = null, agentsFetching = false;
const open = new Set(), openJobs = new Set(), openJobCards = new Set(), openTodos = new Set(), openAgentTrain = new Set(), agentKind = new Map();
const clampRate = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.max(0.7, Math.min(1.6, n)) : 0.9; };
const voice = { on: store.get("voice") !== "off", rate: clampRate(store.get("rate")), lang: store.get("lang") || "en-IN", name: store.get("voiceName") || "" };
function pickPhoneVoice(preferHindi) {
  if (voice.name) return voice.name;
  let all = []; try { all = JSON.parse(N?.voices?.() || "[]"); } catch {}
  if (!all.length) return "";
  const want = preferHindi ? "hi" : "en";
  const score = ([name, lang, net]) => {
    const n = String(name).toLowerCase(), l = String(lang).toLowerCase();
    let s = l.startsWith(want) ? 100 : 0;
    if (/female|-(?:ena|enc|ene|ahp|hia|hic|hie)-/.test(n)) s += 40;
    else if (/\bmale\b|-(?:end|enb|hid|hib)-/.test(n)) s -= 40;
    if (online && net) s += 10;
    return s;
  };
  return [...all].sort((a, b) => score(b) - score(a))[0][0] || "";
}

/* ---- talking to the laptop ---- */
async function api(path, body) {
  let r;
  try { r = await fetch("/api/" + path, { method: body === undefined ? "GET" : "POST", headers: { authorization: "Bearer " + key, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new Error("I can't reach the laptop. Check it's on and OP is running."); }
  if (r.status === 401) { unpaired(); throw new Error("This phone needs pairing again."); }
  if (path === "screen" && r.ok) return r.blob();
  const v = await r.json(); if (!r.ok) throw new Error(v.error || "That didn't work"); return v;
}
const act = async (path, body) => { try { return await api(path, body); } catch (e) { toast(e.message); return null; } };
let conn = 0, abort = null, closed = false, starting = 0;
async function connect() {
  const me = ++conn; abort?.abort();
  while (me === conn && key) {
    abort = new AbortController();
    let quiet = 0; const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => abort.abort(), 45000); };
    try {
      alive();
      const r = await fetch("/api/events", { headers: { authorization: "Bearer " + key }, signal: abort.signal });
      if (r.status === 401) { clearTimeout(quiet); return unpaired(); }
      if (r.status === 503) { if (me === conn && !closed) { closed = true; render(); } throw 0; }
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = "";
      for (;;) { const { value, done } = await rd.read(); if (done) break; alive(); buf += value; let i; while ((i = buf.indexOf("\n\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); if (l.startsWith("data: ")) onEvent(JSON.parse(l.slice(6))); } }
    } catch {}
    clearTimeout(quiet);
    if (me !== conn) return;
    if (online) { online = false; rest(); render(); }
    await new Promise(r => setTimeout(r, 2500));
  }
}
function onEvent({ type, data }) {
  if (type === "all") {
    const was = page; busy = data.busy; active = data.info?.active || null; delete data.busy; D = data; page ||= D.info.app;
    if (!busy) live = step = "";
    online = true; closed = false; starting = 0; if (was && was !== D.info.app) return reload();
    seen ||= D.chat.at(-1)?.id || "-"; mode = busy ? "thinking" : "idle"; rest(); render(); works(); syncReminders();
  } else if (type === "live") { live = data.text; sayLive(); paintSays(); }
  else if (type === "step") { step = data.text; if (step && trail.at(-1) !== step) trail.push(step); paintSays(); }
  else if (type === "active") { active = data || null; if (D.info) D.info.active = active; paintHud(); }
  else if (type === "busy") { busy = true; live = step = said = lastLive = spoken = spokenChunk = ""; shush = false; trail = []; setMode("thinking"); }
  else if (type === "idle") { busy = false; active = null; live = step = ""; if (mode === "thinking" && !phonePending) rest(); if (trail.length && !shush && D.chat.length && !D.chat.at(-1)?.bad) tick(); paintSays(); if (convo) setTimeout(nextTurn, 350); }
  else if (type === "reload") reload();
  else {
    const old = new Set(D.approvals.map(a => a.id)); if (type === "jobs" && data.some(j => j.state === "done" && D.jobs.some(o => o.id === j.id && o.state === "working"))) tick(); D[type] = data; render(); if (type === "board") syncReminders();
    if (type === "approvals") { const fresh = data.find(a => !old.has(a.id)); if (fresh) { N?.buzz(); if (voice.on && fresh.kind === "ask") { const q = fresh.title; talks && canTalk() ? sayMore(q) : speak(q); } } }
    if (type === "chat") {
      if (mode === "idle") rest();
      const m = D.chat.at(-1);
      if (m && m.id !== seen) {
        seen = m.id; bottom();
        if (m.role === "op") {
          if (!m.from) live = "";
          if (voice.on && !document.hidden) sayReply(m);
          else if (!m.from) said = lastLive = "";
          paintSays();
        }
      }
    }
  }
}
/* A finished job shows as a tick for a moment. */
function tick() { flash = Date.now() + 2400; setTimeout(paintSays, 2450); }
let told = false;
function works() { if (told) return; told = true; N?.ready(); if (!location.pathname.startsWith("/good/")) api("ok", { app: page }).catch(() => {}); }
const DRAFTS = ["say", "qIn", "iIn", "rIn", "rAt"];
function reload() { try { sessionStorage.setItem("draft", JSON.stringify({ tab, agent, chatOpen, f: DRAFTS.map(i => $(i)?.value || "") })); sessionStorage.setItem("fresh", "1"); } catch {} location.replace("/"); }
document.addEventListener("visibilitychange", () => { if (document.hidden) { micOn = false; clearHeard(); return; } if (key) { if (!online) connect(); wake(); syncMic(); updateJobTimes(); } });

/* ---- voice ---- */
/* While always listening, the mic closes for a moment after each silence. Show that as listening, so the button and face stay steady. */
const held = () => mode === "idle" && !!N && convo && online && !busy && !talks && !typing() && !(micFails && !micOn);
const look = () => held() ? "listening" : mode;
const MIC_SVG = '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>', STOP_SVG = '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/>';
function setMode(m) {
  mode = m; m = look(); paintSays();
  const b = $("mic"), stops = m === "speaking" || m === "thinking", canDone = m === "listening" && !!heard;
  b.classList.toggle("live", canDone);
  if (stops || canDone) {
    const label = stops ? "Stop" : "Done";
    if (b.lastChild.textContent !== label) b.lastChild.textContent = label;
    b.setAttribute("aria-label", label);
  }
  paintKeys(); wake();
}
/* Send shows when #say is focused or has text; otherwise #micMute shows. #mic only shows for Stop (speaking/thinking) or Done (heard text). */
function paintKeys() {
  const m = look(), sayEl = $("say"), t = !!sayEl.value.trim();
  const showSend = t;
  const stops = m === "speaking" || m === "thinking", canDone = m === "listening" && !!heard;
  $("send").hidden = !showSend;
  $("micMute").hidden = showSend;
  $("mic").hidden = !(stops || canDone);
}
/* What OP's body shows. Needing the user comes first, then the user's own voice. */
const running = () => D.jobs.filter(j => j.state === "working");
function mood() {
  const m = look(); if (!online) return "off"; if (D.approvals.length) return "ask"; if (heard) return "listen"; if (m === "speaking") return "talk"; if (m === "thinking") return trail.length ? "work" : "plan";
  return Date.now() < flash ? "done" : running().length ? "work" : m === "listening" ? "listen" : "ready";
}
function rest() { syncMic(); const talkingNow = online && mode === "speaking" && phonePending > 0; setMode(!online ? "off" : talkingNow ? "speaking" : busy ? "thinking" : micOn && convo && !onHold ? "listening" : "idle"); }
/* ---- live HUD inside the Talk display: next/active model & effort, mic status, app version ---- */
const E_SHORT = { low: "Low", medium: "Med", high: "High", xhigh: "Extra" };
const normEffort = e => { const s = String(e || "").toLowerCase(); return s === "low" || s === "medium" || s === "high" || s === "xhigh" ? s : s === "med" ? "medium" : s === "extra" || s === "max" ? "xhigh" : ""; };
const M_NAME = { claude: { fast: "Claude Sonnet", strong: "Claude Opus" }, antigravity: { fast: "Gemini Helium", strong: "Gemini Helium" } };
const modelName = (who, tier) => { const m = D.info.models || M_NAME; return m[who]?.[tier] || M_NAME.claude[tier]; };
function nextRoutePreview(text) {
  const ai = D.info.ai, limited = outNow();
  const who = ai?.pick && ai.pick !== "auto" ? ai.pick : limited && D.info.agy === "ready" ? "antigravity" : (D.info.plan?.ai || "claude");
  const pinned = ai?.mode && ai.mode !== "auto" ? ai.mode : "";
  if (pinned) {
    const tier = pinned === "low" || pinned === "medium" ? "fast" : "strong";
    return { ai: who, modelName: modelName(who, tier), effort: pinned, effortLabel: E_SHORT[pinned] || pinned, pickBy: "you" };
  }
  // The chat always starts on the everyday model. The laptop decides about the rest once it has read the message (server/router.js).
  if (D.info.plan?.modelName) return { ai: who, modelName: D.info.plan.modelName, effort: D.info.plan.effort || "low", effortLabel: E_SHORT[D.info.plan.effort] || D.info.plan.effortLabel || "Low", pickBy: D.info.plan.pickBy || "auto" };
  return { ai: who, modelName: modelName(who, "fast"), effort: "low", effortLabel: "Low", pickBy: "auto" };
}
function paintHud() {
  const hm = $("hModel"), mc = $("hMic"), hv = $("hVer"); if (!hm || !mc || !hv) return;
  const hmName = hm.querySelector("b") || hm.lastChild, hmEff = hm.querySelector(".eff");
  const st = look(), draft = $("say")?.value || "";
  if (!online) {
    hm.className = "pill"; delete hm.dataset.effort;
    hmName.textContent = "Offline"; if (hmEff) hmEff.textContent = "";
    hm.title = "Laptop offline";
  } else if (st === "thinking" || busy) {
    const r = active || D.info.active || nextRoutePreview(draft);
    const eff = normEffort(r.effort) || normEffort(r.effortLabel);
    const shortE = E_SHORT[eff] || r.effortLabel || "";
    const tag = r.pickBy === "you" ? "pinned" : r.pickBy === "OP" ? "OP" : "";
    const effText = [shortE, tag].filter(Boolean).join(" · ");
    hm.className = "pill run";
    if (eff) hm.dataset.effort = eff; else delete hm.dataset.effort;
    if (hmEff) { hmName.textContent = r.modelName || "Working"; hmEff.textContent = effText; }
    else { hmName.textContent = (r.modelName || "Working") + (effText ? " · " + effText : ""); }
    hm.title = "Active now: " + (r.label || r.modelName || "") + (r.why ? " (" + r.why + ")" : "");
  } else {
    const r = nextRoutePreview(draft);
    const eff = normEffort(r.effort) || normEffort(r.effortLabel);
    const shortE = E_SHORT[eff] || r.effortLabel || "";
    hm.className = "pill";
    if (eff) hm.dataset.effort = eff; else delete hm.dataset.effort;
    if (hmEff) { hmName.textContent = r.modelName; hmEff.textContent = shortE; }
    else { hmName.textContent = r.modelName + (shortE ? " · " + shortE : ""); }
    hm.title = r.pickBy === "you" ? "Pinned in Setup" : "OP will use this unless it picks a different model";
  }
  if (!N) {
    mc.className = "pill"; mc.lastChild.textContent = "No mic";
  } else if (heard) {
    mc.className = "pill hot"; mc.lastChild.textContent = "Mic hearing";
  } else if (micOn && !onHold && convo) {
    mc.className = "pill ok"; mc.lastChild.textContent = "Mic open";
  } else if (st === "listening") {
    mc.className = "pill hot"; mc.lastChild.textContent = "Mic open";
  } else if (micWait) {
    mc.className = "pill run"; mc.lastChild.textContent = "Mic opening";
  } else if (onHold || (convo && typing())) {
    mc.className = "pill warn"; mc.lastChild.textContent = "Mic held";
  } else if (!convo) {
    mc.className = "pill"; mc.lastChild.textContent = micNote === "muted" ? "Mic muted" : "Mic paused";
  } else {
    mc.className = "pill"; mc.lastChild.textContent = "Mic off";
  }
  const mcSvg = mc.querySelector("svg");
  if (mcSvg) {
    const mcLive = !!N && (heard || (micOn && !onHold && convo) || st === "listening" || micWait);
    if (mc.dataset.live !== String(mcLive)) {
      mc.dataset.live = String(mcLive);
      mcSvg.innerHTML = mcLive ? MIC_ON_SVG : MIC_OFF_SVG;
    }
  }
  paintMicMute();
  const ver = N?.version?.() ? "v" + vname(N.version()) : D.info.appVer ? "v" + D.info.appVer : "web";
  const upd = newer();
  hv.className = "pill" + (upd ? " hot" : "");
  hv.lastChild.textContent = upd ? ver + " · update" : ver;
  hv.title = (N ? "App " + ver : "Browser (" + ver + ")") + (page ? ", screens " + page : "");
}
function paintSays() {
  const mode = look(), feel = mood(), jobsOn = running(); paintHud(); window.Body?.set(feel); if (heard) window.Body?.hear();
  const say1 = $("state"); if (say1.textContent) say1.textContent = "";
  const last = D.chat.at(-1), reply = last && last.role !== "me" ? last.text : "";
  const clipSay = s => { s = String(s || "").trim(); return s.length > 220 ? s.slice(0, 220).trimEnd() + "…" : s; };
  const pendingTalk = phonePending > 0;
  const talkingText = clipSay(spokenChunk || spoken || (busy ? live : ""));
  const idleText = clipSay(reply);
  const hideFinal = chatOpen || wide.matches;
  let says = "";
  if (mode === "speaking" && talkingText && (!hideFinal || busy)) says = talkingText;
  else if (mode === "listening") says = heard.slice(-160);
  else if (mode === "thinking") {
    if (live) says = live.slice(-160);
    else if (pendingTalk && talkingText && (!hideFinal || busy)) says = talkingText;
  } else if (mode === "idle" && !hideFinal && idleText && !(N && voice.on)) says = idleText;
  $("says").textContent = says;
  /* Small points: what OP is doing now, then any jobs running in the background. */
  const now = mode === "thinking" ? trail.slice(0, -1).slice(-3) : [], jobs = jobsOn.slice(0, 2).map(j => j.title + (j.routeLabel ? " (" + j.routeLabel + ")" : "") + ": " + (j.step || "working"));
  const mv = N && mode !== "thinking" && micNote && /^(err|didn't|fallback|busy)/i.test(micNote) ? [el("span", { class: "now", text: micLine() })] : [];
  $("points").replaceChildren(...now.map((t, i) => el("span", { text: t })), ...jobs.map(t => el("span", { class: "now", text: t })), ...mv);
  /* The same steps on the Laptop page. */
  $("now").hidden = true;
}
const UTTER_GRACE_MS = 1500;
let heard = "", heardBase = "", heardCur = "", sendTimer = 0, inUtter = false, flushOnEnd = false;
const normSeg = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const joinSegs = (a, b) => a && b ? a + " " + b : a || b;
function clearHeard() {
  clearTimeout(sendTimer); sendTimer = 0;
  heard = heardBase = heardCur = "";
  inUtter = flushOnEnd = false;
}
function mergeHeard(raw) {
  const s = String(raw || "").trim();
  if (!s) return heard;
  if (!heardBase && !heardCur) { heardCur = s; return heard = s; }
  const ns = normSeg(s), nb = normSeg(heardBase), nc = normSeg(heardCur), nf = normSeg(heard);
  /* Recognizer returned the full combined text (already covers the accumulated base or total). */
  if (nb && (ns === nb || ns.startsWith(nb + " ") || (nf && (ns === nf || ns.startsWith(nf + " "))))) {
    heardBase = ""; heardCur = s; return heard = s;
  }
  /* Normal growth (or minor in-segment correction) within the current segment. */
  if (!nc || ns === nc || ns.startsWith(nc + " ") || nc.startsWith(ns + " ")) {
    heardCur = s; return heard = joinSegs(heardBase, heardCur);
  }
  const cw = nc.split(" "), sw = ns.split(" ");
  let lcp = 0; while (lcp < cw.length && lcp < sw.length && cw[lcp] === sw[lcp]) lcp++;
  if (lcp >= 2) {
    heardCur = s; return heard = joinSegs(heardBase, heardCur);
  }
  /* Recognizer reset its buffer after a pause: preserve the earlier segment and append the new one. */
  heardBase = joinSegs(heardBase, heardCur);
  heardCur = s;
  return heard = joinSegs(heardBase, heardCur);
}
function flushHeard() {
  clearTimeout(sendTimer); sendTimer = 0;
  const finalT = heard.trim(), wait = later;
  clearHeard(); later = "";
  if (!convo || onHold) { if (mode === "listening") rest(); return; }
  if (finalT && lastSpoken && Date.now() - lastSpokenAt < 2500 && isTailEcho(finalT, lastSpoken)) {
    micNote = "echo"; if (mode === "listening") rest(); return;
  }
  micNote = finalT ? "sent " + finalT.length + "c" : "empty";
  if (mode === "listening") rest();
  if (finalT) { const q = openAsk(); q ? giveAnswer(finalT, asking(q)) : say(finalT); }
  else if (wait) speak(wait);
}
/* Mic starts OFF by default on every open/reload. Tapping the mic button turns listening on (and tapping again turns it off). */
let hands = false, convo = false, asked = 0, fails = 0, later = "", talks = 0, turn = false;
/* A box can keep its focus long after the keyboard is gone, so only recent typing counts. */
let typedAt = 0;
for (const e of ["focusin", "input"]) document.addEventListener(e, () => { typedAt = Date.now(); });
const typing = () => $("setup").open || (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && Date.now() - typedAt < 12000);
/* Saying OP's name (or common mishearings like "office"), a stop word, or a new sentence cuts OP off. Needs shell 1.3 or newer. */
const WAKE_RE = /(?<!\p{L})(?:o\.?\s?p|opp?ie?|opi|oh?\s+pee?|aap(?:i|ee)|office|copy|ओ\.?\s?पी|आपी)(?!\p{L})\.?/giu;
const CORE_CMD_RE = /(?<!\p{L})(?:o\.?\s?p|opp?ie?|opi|oh?\s+pee?|stop|ruk(?:o|na)?|wait|suno|bas|chup|hold\s+on|listen|pause|ओ\.?\s?पी|रुक(?:ो|ना)?|सुनो|बस|चुप|स्टॉप)(?!\p{L})\.?/giu;
const ANY_CMD_RE = /(?<!\p{L})(?:o\.?\s?p|opp?ie?|opi|oh?\s+pee?|aap(?:i|ee)|office|copy|stop|ruk(?:o|na)?|wait|suno|sun|bas|chup|hold\s+on|listen|pause|ओ\.?\s?पी|आपी|रुक(?:ो|ना)?|सुनो|बस|चुप|स्टॉप)(?!\p{L})\.?/giu;
const LEAD_WAKE_RE = /^(?:[\s,.!?।]*(?:hey|yo|ok|okay|suno|sun|bhai|bro)?[\s,.!?।]*(?:o\.?\s?p|opp?ie?|opi|oh?\s+pee?|aap(?:i|ee)|ओ\.?\s?पी|आपी)(?!\p{L})\.?[\s,.!?।]*)+/iu;
const PURE_WAKE_RE = /^(?:[\s,.!?।]+|(?:o\.?\s?p|opp?ie?|opi|oh?\s+pee?|aap(?:i|ee)|office|copy|stop|ruk(?:o|na)?|wait|suno|sun|bas|chup|hold\s+on|listen|pause|hey|ok|okay|yo|bro|bhai|ओ\.?\s?पी|आपी|रुक(?:ो|ना)?|सुनो|बस|चुप|स्टॉप)(?!\p{L})\.?)+$/iu;
const FILLER = new Set(["a", "an", "uh", "um", "hmm", "hm", "err", "er", "ah", "oh", "the"]);
const tokInfo = s => { const out = []; for (const m of String(s || "").normalize("NFKC").matchAll(/[\p{L}\p{M}\p{N}]+/gu)) out.push({ w: m[0].toLowerCase(), i: m.index, e: m.index + m[0].length }); return out; };
function echoRef(ref) {
  const words = tokInfo(ref).map(x => x.w), set = new Set(words), bi = new Set();
  for (let i = 0; i + 1 < words.length; i++) bi.add(words[i] + " " + words[i + 1]);
  return { set, bi };
}
function stripEchoPrefix(t, ref) {
  const raw = String(t || "").trim(); if (!raw || !ref) return raw;
  const ts = tokInfo(raw), { set, bi } = echoRef(ref); if (ts.length < 2 || !set.size) return raw;
  /* Strip a leading run only when it matches 2+ consecutive words in order (or 3+ words with matching bigrams), so a single common word like "main" is kept. */
  let cut = 0, run = 0;
  for (let i = 0; i < ts.length; i++) {
    const inSet = set.has(ts[i].w), prevBi = i > 0 && bi.has(ts[i - 1].w + " " + ts[i].w), nextBi = i + 1 < ts.length && bi.has(ts[i].w + " " + ts[i + 1].w);
    if (inSet && (prevBi || nextBi || (run >= 2 && i + 1 < ts.length && set.has(ts[i + 1].w)))) { run++; cut = i + 1; }
    else break;
  }
  return cut >= 2 ? raw.slice(ts[cut - 1].e).replace(/^[\s,.!?।]+/, "") : raw;
}
function cleanBarge(t, ref) {
  let s = stripEchoPrefix(t, ref);
  if (!s || PURE_WAKE_RE.test(s)) return "";
  s = s.replace(LEAD_WAKE_RE, "").trim();
  return PURE_WAKE_RE.test(s) ? "" : s;
}
function isTailEcho(t, ref) {
  const raw = String(t || "").trim(); if (!raw || !ref) return false;
  const ts = tokInfo(raw); if (!ts.length) return true;
  const { set } = echoRef(ref), content = ts.filter(x => !FILLER.has(x.w));
  if (!content.length) return true;
  const novel = content.filter(x => !set.has(x.w));
  return novel.length === 0 || (content.length >= 2 && novel.length / content.length < 0.45);
}
function shouldBarge(t, ref) {
  const raw = String(t || "").trim(); if (!raw) return false;
  if (!ref) {
    if (ANY_CMD_RE.test(raw)) { ANY_CMD_RE.lastIndex = 0; return true; }
    ANY_CMD_RE.lastIndex = 0;
    return tokInfo(raw).filter(x => !FILLER.has(x.w)).length >= 2;
  }
  const tail = stripEchoPrefix(raw, ref);
  if (!tail) return false;
  const { set, bi } = echoRef(ref);
  const ts = tokInfo(tail), content = ts.filter(x => !FILLER.has(x.w));
  /* Check explicit interrupt commands. Core commands (op, stop, ruk, wait, suno, bas, chup, etc.) cut in even if OP mentioned the word once, unless surrounded by OP's echo phrase. */
  const hasAny = [...tail.matchAll(ANY_CMD_RE)];
  for (const m of hasAny) {
    const mw = tokInfo(m[0]).map(x => x.w), core = CORE_CMD_RE.test(m[0]); CORE_CMD_RE.lastIndex = 0;
    const isNew = mw.some(w => !set.has(w));
    if (isNew) return true;
    if (core) {
      if (content.length <= 2) return true;
      const idx = ts.findIndex(x => x.i >= m.index && x.i < m.index + m[0].length);
      const flanked = idx >= 0 && ((idx > 0 && bi.has(ts[idx - 1].w + " " + ts[idx].w)) || (idx + mw.length < ts.length && bi.has(ts[idx + mw.length - 1].w + " " + ts[idx + mw.length].w)));
      if (!flanked) return true;
    }
  }
  /* Ignore single non-command words (backchannels/glitches) while OP speaks. */
  if (content.length < 2) return false;
  const novel = content.filter(x => !set.has(x.w));
  if (novel.length >= 2 && novel.length / content.length >= 0.6) return true;
  /* Catch a user speaking 3+ consecutive new words at the end of an echoed sentence. */
  let endRun = 0; for (let i = content.length - 1; i >= 0 && !set.has(content[i].w); i--) endRun++;
  return endRun >= 3;
}
let guarding = false, guardAt = 0, barged = false, spoken = "", lastSpoken = "", lastSpokenAt = 0, bargeRef = "", stopping = null;
const activeRef = () => mode === "speaking" ? spoken : (lastSpoken && Date.now() - lastSpokenAt < 2500 ? lastSpoken : "");
const names = t => [...t.matchAll(WAKE_RE)];
/* Some phone mics ding each time they open. With those, never reopen the mic over and over. */
const quietMic = () => !!N?.silentMic?.();
let silent = 0;
/* Shell 1.6 and newer: one mic stays open while the app is on screen, so nothing opens, closes or dings between turns.
   "utter" is what the user is saying so far, "utterend" is all of it. If the phone can't do this ("micno"), the older way below is used. */
let micOn = false, noPipe = false, micAsked = 0, micFails = 0, onHold = false, over = null, lastVoice = 0;
let micNote = "", micWait = 0, micWarned = false;
const steady = () => !noPipe && !!N?.canOpenMic?.();
const setMicNote = s => { if (s !== micNote) { micNote = s; paintSays(); } };
function micLine() {
  const kind = steady() ? "open" : noPipe ? "old(no-pipe)" : "old";
  const st = !convo ? "paused" : typing() ? "typing" : onHold ? "held" : micOn ? "on" : micWait ? "opening" : mode === "listening" ? "listening" : "off";
  const ver = N?.version?.();
  return "Mic: " + kind + ", " + st + (ver ? " (v" + vname(ver) + ")" : "") + (micNote ? " · " + micNote : "");
}
function syncMic() {
  if (!steady()) return;
  if (!convo || !key || document.hidden) { micWait = 0; clearHeard(); if (micOn) { micOn = false; over = null; N.closeMic(); } if (!convo && (!micNote || micNote === "ready" || micNote === "opening")) micNote = "paused"; return; }
  const hold = !online || typing();
  if (!micOn) { if (online && !hold && Date.now() - micAsked > 3000) { micAsked = micWait = Date.now(); if (!micWarned) micNote = "opening"; N.openMic(voice.lang); } else if (hold) setMicNote(!online ? "offline" : "typing"); return; }
  if (hold !== onHold) { onHold = hold; over = null; if (hold) clearHeard(); N.holdMic(hold); setMicNote(hold ? (!online ? "offline" : "typing") : "ready"); }
}
function pause() { convo = false; turn = false; guarding = false; barged = false; bargeRef = ""; over = null; later = ""; clearHeard(); micWait = 0; micNote = "paused"; rest(); }
/* While OP's question is on screen, what the user says is the answer to it. OP's own voice reading the question out doesn't count. Speech never presses Allow. */
const openAsk = () => D.approvals[0]?.kind === "ask" ? D.approvals[0] : null;
const asking = q => ({ id: q.id, at: Date.now(), talking: mode === "speaking", ref: spoken || q.title });
const STOP_RE = /(?<!\p{L})(?:stop|ruk(?:o|na)?|bas|chup|रुक(?:ो|ना)?|बस|चुप|स्टॉप)(?!\p{L})/iu;
function askWords(t, o) {
  const raw = String(t || "").trim(); if (!raw) return "";
  if (o.talking ? !shouldBarge(raw, o.ref) && (mode === "speaking" || isTailEcho(raw, o.ref)) : o.at - lastSpokenAt < 800 && isTailEcho(raw, lastSpoken)) return "";
  const s = o.talking ? stripEchoPrefix(raw, o.ref) : raw;
  return PURE_WAKE_RE.test(s) ? s : s.replace(LEAD_WAKE_RE, "").trim();
}
function hearAnswer(t, o) {
  const s = askWords(t, o); if (!s) return;
  if (mode === "speaking") { if (spoken) { lastSpoken = spoken; lastSpokenAt = Date.now(); } hushAll(); }
  heard = s; setMode("listening");
}
function giveAnswer(t, o) {
  const s = askWords(t, o), q = D.approvals.find(a => a.id === o.id), flat = x => tokInfo(x).map(w => w.w).join(" ");
  clearHeard(); later = ""; micNote = s ? "answered" : "empty"; rest(); if (!s) return;
  if (!q) return toast("That question isn't open any more.");
  const option = q.options?.find(x => flat(x) === flat(s));
  if (!option && PURE_WAKE_RE.test(s) && !/^(?:ok|okay)\W*$/i.test(s)) {
    if (STOP_RE.test(s)) q.thread === "main" ? act("stop", {}) : toast("To stop that job, open Laptop.");
    return;
  }
  toast("Your answer: " + (option || s)); act("answer", { id: q.id, allow: true, text: option || s });
}
function utter(t) {
  if (!convo || onHold) return;
  const q = openAsk(); over ??= q ? asking(q) : mode === "speaking" || mode === "thinking"; lastVoice = Date.now();
  if (over.id) return hearAnswer(t, over);
  if (over) return overheard(t);
  if (lastSpoken && Date.now() - lastSpokenAt < 2500 && isTailEcho(t, lastSpoken)) return;
  clearTimeout(sendTimer); sendTimer = 0; inUtter = true;
  mergeHeard(t); micNote = "heard " + heard.length + "c"; setMode("listening");
}
function utterend(t) {
  if (t) utter(t);
  const was = over; over = null;
  if (!convo || onHold) { clearHeard(); return; }
  if (was?.id) { clearHeard(); return giveAnswer(t, was); }
  if (was) { if (barged) { clearTimeout(sendTimer); sendTimer = 0; cutIn(); } return; }
  inUtter = false;
  heardBase = joinSegs(heardBase, heardCur); heardCur = "";
  if (!heard.trim() || flushOnEnd) return flushHeard();
  clearTimeout(sendTimer);
  micNote = "heard " + heard.length + "c"; setMode("listening");
  sendTimer = setTimeout(flushHeard, UTTER_GRACE_MS);
}
/* Focus lands on the new field just after these fire. */
for (const e of ["focusin", "focusout"]) addEventListener(e, () => setTimeout(() => { if (steady() && (mode === "idle" || mode === "listening")) rest(); }));
function guard() { if (!micOn && N?.guard && quietMic() && convo && online && (mode === "speaking" || mode === "thinking") && !guarding && !D.approvals.length && !document.hidden && !typing() && Date.now() > guardAt) { guarding = true; N.guard(voice.lang); } }
/* The mic also hears OP's own voice, so echo phrases matching what OP is saying don't interrupt. */
function overheard(t) {
  if (!convo) return;
  if (!barged) {
    const ref = activeRef();
    if ((mode !== "speaking" && mode !== "thinking") || !shouldBarge(t, ref)) return;
    bargeRef = ref; barged = convo = shush = true; talks = 0; later = ""; clearHeard();
    if (spoken) { lastSpoken = spoken; lastSpokenAt = Date.now(); }
    N.buzz(); hushAll(); stopping = busy ? act("stop", {}) : null;
  }
  heard = cleanBarge(t, bargeRef); setMode("listening");
}
async function overdone(t) {
  if (!guarding) return; if (t && convo) overheard(t); guarding = false; if (barged && convo) cutIn(); else if (!convo) { barged = false; bargeRef = ""; }
}
async function cutIn() {
  const next = heard.trim(); clearHeard(); await stopping; stopping = null; barged = false; bargeRef = ""; rest();
  if (!convo) return;
  if (next) say(next); else hear();
}
function hear() { if (!convo || !N || !online || document.hidden || typing()) return; guarding = barged = false; bargeRef = ""; turn = false; clearHeard(); lastVoice = Date.now(); if (steady()) return rest(); asked = Date.now(); setMicNote("listen"); N.listen(voice.lang); }
function nextTurn() { if (barged || !convo) return; if (steady()) { if (mode === "idle" || mode === "listening") rest(); return; } if (N && convo && online && !busy && !talks && mode === "idle" && !document.hidden && !typing() && Date.now() - asked > 20000) hear(); }
setInterval(() => {
  if (steady() && convo && online && !micOn && !typing() && micWait && !micWarned && Date.now() - micWait > 4500) {
    micWarned = true; setMicNote("didn't open"); toast("The mic didn't open. Tap the mic button to try again.");
  }
  if (convo || hands || steady()) { if (convo) { nextTurn(); guard(); } if (mode === "idle") setMode("idle"); }
}, 1500);
/* Phone built-in TTS via the Android shell (N.speak / N.speakMore). */
let ttsGen = 0, phonePending = 0, spokenChunk = "";
function hushAll() { ttsGen++; talks = 0; phonePending = 0; spoken = spokenChunk = ""; N?.hush(); }
function ttsQuiet() {
  talks = Math.max(0, talks - 1);
  if (talks) return;
  if (spoken) { lastSpoken = spoken; lastSpokenAt = Date.now(); }
  spoken = spokenChunk = "";
  if (mode === "speaking") rest();
  if (convo) { turn = true; setTimeout(nextTurn, 350); } else turn = false;
}
function speak(t) {
  const text = String(t || "").trim();
  if (!N || !text || barged) return;
  if (mode === "listening" && !(micOn && !heard)) { if (convo || hands || micOn) { later = text; if (!heard) N?.stopListening(); } return; }
  shush = false;
  hushAll();
  const g = ttsGen, s = text.slice(0, 3500);
  talks = 1; turn = false; spoken = spokenChunk = s;
  const pv = pickPhoneVoice(/[\u0900-\u097F]/.test(s));
  if (pv) N.useVoice?.(pv);
  phonePending = 1;
  setTimeout(() => { if (ttsGen === g && mode !== "speaking" && !phonePending) talks = 0; }, 8000);
  N.speak(s, voice.rate, voice.lang);
  paintSays();
}
/* Newer shells can line up sentences, so OP starts talking on the first one instead of waiting for the whole reply. */
let said = "", lastLive = "", shush = false;
const canTalk = () => !!N?.speakMore && voice.on && !document.hidden && !shush && !barged && !heard;
function sayMore(t) {
  const text = String(t || "").trim();
  if (!N?.speakMore || !text || !/[\p{L}\p{N}]/u.test(text)) return;
  const s = text.slice(0, 3500);
  talks++; turn = false; spoken += (spoken ? " " : "") + s; spokenChunk = s;
  if (phonePending > 0) {
    phonePending++;
    N.speakMore(s, voice.rate);
  } else {
    const pv = pickPhoneVoice(/[\u0900-\u097F]/.test(s));
    if (pv) N.useVoice?.(pv);
    phonePending = 1;
    N.speak(s, voice.rate, voice.lang);
  }
  paintSays();
}
function sayLive() {
  if (lastLive && !live.startsWith(lastLive)) {
    said = "";
    if (talks || phonePending) {
      if (spoken) { lastSpoken = spoken; lastSpokenAt = Date.now(); }
      hushAll();
      if (mode === "speaking") setMode(busy ? "thinking" : "idle");
    }
  }
  lastLive = live;
  if (!canTalk()) return;
  const rest = live.slice(said.length); let end = 0;
  for (const m of rest.matchAll(/[.!?।]+["')]*\s+/g)) if (m.index + m[0].length > 11 && !/(?:^|\s)(?:Rs|No|Mr|Mrs|Ms|Dr|vs|\d+)\.\s*$/i.test(rest.slice(0, m.index + m[0].length))) end = m.index + m[0].length;
  if (!end) return;
  if (!talks) spoken = ""; said += rest.slice(0, end); sayMore(rest.slice(0, end).trim());
}
function afterPrefix(text, prefix) {
  const p = String(prefix || "").trim(); if (!p) return null;
  if (text.startsWith(p)) return text.slice(p.length).trim();
  const norm = s => s.replace(/\s+/g, " ").trim();
  const np = norm(p);
  let i = 0, j = 0;
  while (i < text.length && j < np.length) {
    if (/\s/.test(np[j])) {
      if (!/\s/.test(text[i])) return null;
      while (i < text.length && /\s/.test(text[i])) i++;
      j++;
    } else if (text[i] === np[j]) { i++; j++; }
    else return null;
  }
  return j === np.length ? text.slice(i).trim() : null;
}
function sayReply(m) {
  const was = said; said = lastLive = "";
  if (m.from) return speak(m.text);
  if (shush) return;
  const text = String(m.text || "").trim();
  if (!text) return;
  const tail = was ? afterPrefix(text, was) : null;
  if (tail !== null && canTalk()) { if (tail) { if (!talks) spoken = ""; sayMore(tail); } }
  else speak(text);
}
function talkKey() {
  if (mode === "listening" && heard) {
    setMicNote("finishing");
    if (!inUtter && sendTimer) return flushHeard();
    flushOnEnd = true;
    return micOn ? N.finishMic() : N.stopListening();
  }
  if (mode === "speaking") {
    clearHeard();
    shush = true;
    if (!convo) { turn = false; later = ""; }
    if (spoken) { lastSpoken = spoken; lastSpokenAt = Date.now(); }
    hushAll();
    if (micOn && convo) N.freshMic();
    over = null; rest(); return;
  }
  if (mode === "thinking") {
    clearHeard();
    shush = true;
    if (!convo) { turn = false; later = ""; }
    hushAll();
    return act("stop", {});
  }
}
window.onNative = (what, text) => {
  if (what === "reminders") { render(); syncReminders(); return; }
  if (what === "micon") { micOn = true; onHold = false; over = null; micFails = micWait = 0; micWarned = false; micNote = "ready"; lastVoice = Date.now(); if (mode === "idle") rest(); else { syncMic(); paintSays(); } }
  if (what === "micoff") {
    micOn = false; over = null; micWait = 0; micNote = text || (convo ? "closed" : "paused");
    if (barged && convo) cutIn(); else { clearHeard(); barged = false; bargeRef = ""; }
    if (text === "busy") { if (++micFails === 4) toast("Something else is using the mic. Tap Mute to turn it off, or wait and I'll keep trying."); }
    else if (text && !micWarned) { micWarned = true; toast(text); }
    rest();
  }
  if (what === "micno") { noPipe = true; micOn = false; over = null; clearHeard(); micWait = 0; micWarned = false; micNote = "fallback"; if (mode === "listening") rest(); nextTurn(); }
  if (what === "micerr") { setMicNote("err: " + String(text || "").slice(0, 40)); toast(text); }
  if (what === "utter") utter(text);
  if (what === "utterend") utterend(text);
  if (what === "listening" || what === "heard" || what === "noheard") asked = 0;
  if (what === "listening" && !convo) return N.stopListening();
  if (what === "listening") { micNote = "listening"; setMode("listening"); }
  if (what === "partial") { if (!convo) return N.stopListening(); clearTimeout(sendTimer); sendTimer = 0; inUtter = true; lastVoice = Date.now(); mergeHeard(text); micNote = "heard " + heard.length + "c"; setMode("listening"); }
  if (what === "heard") {
    if (!convo) { clearHeard(); rest(); return; }
    fails = silent = 0; inUtter = false;
    const q = openAsk();
    if (q) { clearHeard(); later = ""; micNote = text.trim() ? "sent " + text.trim().length + "c" : "empty"; rest(); if (text.trim()) giveAnswer(text, asking(q)); return; }
    if (text.trim()) mergeHeard(text);
    heardBase = joinSegs(heardBase, heardCur); heardCur = "";
    if (!heard.trim() || flushOnEnd) return flushHeard();
    clearTimeout(sendTimer);
    micNote = "heard " + heard.length + "c"; setMode("listening");
    sendTimer = setTimeout(flushHeard, UTTER_GRACE_MS);
  }
  if (what === "noheard") {
    const silence = /didn't catch|^Stopped listening/.test(text);
    if (silence && sendTimer) return;
    fails = silence ? 0 : fails + 1; if (silence) silent++; clearHeard(); micNote = !convo && silence ? "paused" : silence ? "silence" : String(text || "noheard").slice(0, 40); rest();
    if (!silence && text) {
      micNote = "err: " + String(text || "").slice(0, 36);
      if (fails === 1 || /microphone|no speech service/.test(text)) toast(text);
      if (convo) asked = Date.now() - 19400 + Math.min(fails, 5) * 1500;
    } else if (convo) asked = Date.now() - 19400;
    if (later) { const t = later; later = ""; speak(t); }
    if (mode === "idle") rest();
  }
  if (what === "noupdate") toast(text);
  if (what === "overheard" && guarding && convo) overheard(text);
  if (what === "overdone") overdone(text);
  if (what === "overquiet") { guardAt = Date.now() + (text ? 5000 : 0); overdone(""); }
  if (what === "speaking" && !barged) { setMode("speaking"); guard(); }
  if (what === "quiet") {
    if (phonePending <= 0) return;
    phonePending = Math.max(0, phonePending - 1);
    ttsQuiet();
  }
};
const MIC_ON_SVG = '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>';
const MIC_OFF_SVG = '<path d="M9 9v2a3 3 0 005.12 2.12M15 9.34V6a3 3 0 00-5.94-.6M5 11a7 7 0 0011.95 4.95M19 11a7 7 0 01-.55 2.75M12 18v3M3 3l18 18"/>';
function paintMicMute() {
  const b = $("micMute"); if (!b) return;
  const muted = !convo && !micOn && mode !== "listening";
  if (b.dataset.muted === String(muted)) return;
  b.dataset.muted = String(muted);
  b.setAttribute("aria-pressed", String(muted));
  b.setAttribute("aria-label", muted ? "Mic is off. Tap to turn mic on." : "Mute microphone");
  const svg = b.querySelector("svg"), sp = b.querySelector("span");
  if (svg) svg.innerHTML = muted ? MIC_OFF_SVG : MIC_ON_SVG;
  if (sp) sp.textContent = muted ? "Mic off" : "Mute";
}
function toggleMic() {
  if (convo || micOn || mode === "listening") {
    const wait = later;
    convo = false; turn = false; guarding = false; barged = false; bargeRef = "";
    over = null; later = ""; clearHeard(); micWait = 0; micWarned = false; micNote = "muted";
    if (N) {
      try { N.closeMic?.(); } catch {}
      try { N.stopListening?.(); } catch {}
    }
    micOn = false; onHold = false;
    rest();
    if (wait && !busy && mode !== "speaking" && !phonePending) speak(wait);
    return;
  }
  if (!online) return toast("I can't reach the laptop yet.");
  if (!N) return toast("Talking works in the phone app.");
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { typedAt = 0; document.activeElement.blur(); }
  convo = true; fails = silent = micFails = micAsked = micWait = 0; micWarned = false; micNote = "starting";
  if (mode === "speaking" || busy || phonePending > 0) { syncMic(); paintSays(); }
  else if (steady()) rest(); else { hear(); rest(); }
}
$("micMute").onclick = toggleMic;
$("mic").onclick = talkKey;
$("stage").onclick = () => { if (!convo && ["idle", "off"].includes(look())) toggleMic(); };

/* ---- OP's body lives in body.js ---- */
function wake() { window.Body?.go(); }
const DOT_COUNT = 20;
function bar() {
  const m = D.board.meta.money, box = $("mBar"); if (!box) return;
  const pct = Math.min(1, Math.max(0, (m?.bank || 0) / (m?.goal || 1)));
  const on = Math.round(pct * DOT_COUNT);
  if (box.children.length !== DOT_COUNT) box.replaceChildren(...Array.from({ length: DOT_COUNT }, () => el("i")));
  for (let i = 0; i < DOT_COUNT; i++) box.children[i].classList.toggle("on", i < on);
}

/* ---- screens ---- */
/* The first screen is OP itself. Chat opens over it when asked for. */
function layout() {
  const chat = chatOpen || wide.matches, talk = tab === "talk" || wide.matches; $("talk").classList.toggle("chatting", chat); document.body.classList.toggle("tucked", chat || !talk); $("ask").hidden = !talk;
  $("ttl").textContent = wide.matches ? "OP" : { talk: "OP", work: "Your laptop", board: "Board", train: "Agents" }[tab]; $("showChat").textContent = chat ? "Hide chat" : "Chat"; paintSays(); requestAnimationFrame(() => { chipsFade(); window.Body?.place(); });
}
function chipsFade() { const c = $("chips"); c.classList.toggle("end", c.scrollWidth <= c.clientWidth + 2 || c.scrollLeft + c.clientWidth >= c.scrollWidth - 2); }
$("chips").onscroll = chipsFade; addEventListener("resize", chipsFade);
function showChat(v) { chatOpen = v; layout(); if (v) bottom(); }
function go(t, quiet) {
  if (!["talk", "work", "board", "train"].includes(t)) t = "talk";
  if (wide.matches && t === "talk") t = "work";
  tab = t; for (const v of document.querySelectorAll(".view")) v.hidden = !(v.id === t || (wide.matches && v.id === "talk"));
  for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-current", String(b.dataset.tab === t));
  if (!quiet && location.hash.slice(1) !== t) history.pushState(null, "", "#" + t);
  if (t === "work") updateJobTimes(); if (t === "train") fetchAgents(); if (D.info.hands) renderNeeds(); if (t === "board") requestAnimationFrame(bar); if (t === "talk") bottom(); layout();
}
for (const b of document.querySelectorAll("[data-tab]")) b.onclick = () => { if (b.dataset.tab === "talk") chatOpen = false; go(b.dataset.tab); };
addEventListener("popstate", () => go(location.hash.slice(1), true)); wide.addEventListener("change", () => go(location.hash.slice(1) || tab, true));

let undoFn = null, tt = 0;
function toast(msg, undo) { const t = $("toast"); t.firstChild.textContent = msg; const home = $("app").hidden ? document.body : $("app"); if (t.parentNode !== home) home.append(t); undoFn = undo || null; t.lastChild.hidden = !undo; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 6000); }
$("toast").lastChild.onclick = () => { $("toast").hidden = true; undoFn?.(); };
async function change(c, msg) { const r = await act("board", c); if (!r) { render(); return false; } if (msg) toast(msg, () => undo(r.undo)); return true; }
const undo = u => act("board", u.was ? { ...u, value: u.was } : u);
const set = (list, id, value, msg) => change({ action: "update", list, id, value }, msg);
function fill(id, kids, empty) {
  const box = $(id), a = document.activeElement;
  if (box.contains(a) && /^(text|search)$|area/.test(a.type)) { a.addEventListener("blur", render, { once: true }); return; }
  const f = box.contains(a) ? a.id : ""; box.replaceChildren(...(kids.length ? kids : empty ? [el("p", { class: "soft", text: empty, style: "padding:10px 0" })] : [])); if (f) $(f)?.focus({ preventScroll: true });
}
const list = c => Object.entries(D.board[c] || {}).map(([id, v]) => ({ id, ...v })).sort((a, b) => (a.at || 0) - (b.at || 0));
const team = () => D.board.meta.team?.list?.length ? D.board.meta.team.list : [{ name: "OP", job: "Your assistant" }];
const lessonsFor = a => list("lessons").filter(l => l.agent === a && l.state !== "removed").reverse();
const bottom = () => requestAnimationFrame(() => { $("log").scrollTop = $("log").scrollHeight; });

const newer = () => !!N && D.info.apk > N.version(), vname = c => "1." + (c - 1);
/* The doorman (server/door.js) answers while OP is closed, and can start it. */
async function startOp() { starting = Date.now(); render(); if (await act("start", {})) setTimeout(render, 20500); else { starting = 0; render(); } }
/* "Allow everything": OP stops asking for an hour. The strip shows briefly after turning it on so the Talk screen stays clean; Setup still turns it off anytime. */
let freeStripUntil = 0, freeStripTimer = 0;
const freeOn = () => online && D.info.free > Date.now(), freeBanner = () => freeOn() && Date.now() < freeStripUntil, clockAt = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
async function setFree(on) {
  const r = await act("free", { on });
  if (!r) return;
  clearTimeout(freeStripTimer);
  if (on) { freeStripUntil = Date.now() + 6000; freeStripTimer = setTimeout(renderNeeds, 6100); }
  else freeStripUntil = 0;
  renderNeeds();
  toast(on ? "Allowing everything until " + clockAt(r.until) + "." : "Okay, I'll ask first again.", on ? () => setFree(false) : null);
}
function renderNeeds() {
  paintSays();
  if (closed && !online) { const wait = Date.now() - starting < 20000; return fill("needs", [el("div", { class: "newer" }, el("span", { text: wait ? "Starting OP. This takes a few seconds." : "OP is closed on the laptop." }), !wait && el("button", { type: "button", class: "key hot", id: "startOp", text: "Start OP", onclick: startOp }))]); }
  fill("needs", D.approvals.map(a => {
    const answer = o => { N?.buzz(); act("answer", { id: a.id, ...o }); };
    const card = el("section", { class: "need" }, el("h2", { text: a.kind === "ask" ? a.title : "OK to do this? " + a.title }), el("p", { text: a.from === "Chat" ? a.why : "For: " + a.from + (a.why ? ". " + a.why : "") }), a.detail && el("pre", { tabindex: "0", text: a.detail }), a.long && el("p", { text: "This is only the first part. The rest is too long to show here." }), a.locked && freeOn() && el("p", { text: a.hands ? "Using the screen always asks, even while everything else is allowed." : "This always asks, because it touches OP's own files, settings or keys." }));
    if (a.kind === "ask") {
      if (a.options?.length) card.append(el("div", { class: "row" }, a.options.map((o, i) => el("button", { type: "button", class: "key", id: a.id + i, text: o, onclick: () => answer({ allow: true, text: o }) }))));
      const f = el("form", { class: "row" }, el("label", { class: "sr", for: "a" + a.id, text: "Your answer" }), el("input", { id: "a" + a.id, type: "text", maxlength: "2000", placeholder: "Or type an answer" }), el("button", { class: "key yes", text: "Answer" }));
      f.onsubmit = e => { e.preventDefault(); const i = $("a" + a.id), v = i.value.trim(); if (v) { i.blur(); answer({ allow: true, text: v }); } }; card.append(f);
    } else card.append(el("div", { class: "row" }, el("button", { type: "button", class: "key yes", id: a.id + "y", text: "Allow", onclick: () => answer({ allow: true }) }), el("button", { type: "button", class: "key", id: a.id + "n", text: "Don't allow", onclick: () => answer({ allow: false }) }), a.editable && el("button", { type: "button", class: "key", id: a.id + "e", text: "Allow all file edits in this " + (a.from === "Chat" ? "chat" : "job"), onclick: () => answer({ allow: true, edits: true }) }), D.info.free != null && !a.locked && el("button", { type: "button", class: "key", id: a.id + "f", text: "Allow everything for 1 hour", onclick: () => { N?.buzz(); setFree(true); } })));
    return card;
  }).concat(mute() && list("reminders").some(r => !r.done) ? el("div", { class: "newer" }, el("span", { text: "Your reminders can't show up until you allow notifications." }), el("button", { type: "button", class: "key hot", id: "allowN", text: "Allow", onclick: () => N.allowNotify() })) : []).concat(online && D.info.hands ? el("div", { class: "newer", id: "handsStrip" }, el("span", { text: "OP is using your laptop: " + D.info.hands.task }), tab !== "work" && el("button", { type: "button", class: "key", id: "handsSee", text: "Watch", onclick: () => go("work") }), el("button", { type: "button", class: "key hot", id: "handsStop", text: "Stop", onclick: () => { N?.buzz(); act("stop", { id: D.info.hands.job }); } })) : []).concat(freeBanner() ? el("div", { class: "newer", id: "freeStrip" }, el("span", { text: "Allowing everything until " + clockAt(D.info.free) }), el("button", { type: "button", class: "key", id: "freeOff", text: "Turn off", onclick: () => setFree(false) })) : []).concat(newer() ? el("div", { class: "newer" }, el("span", { text: "Version " + vname(D.info.apk) + " is ready. You have " + vname(N.version()) + "." }), el("button", { type: "button", class: "key hot", id: "upd2", text: tapped === D.info.apk ? "Try browser" : "Install", onclick: tapUpdate })) : []));
}
function renderChat() {
  layout();
  fill("log", D.chat.map(m => el("div", { class: "msg " + (m.role === "me" ? "me" : "op") + (m.bad ? " bad" : "") }, m.from && el("span", { class: "from", text: "Job: " + m.from }), el("span", { text: m.text }),
    (m.changes || []).map((c, i) => el("div", { class: "did" }, c.text, el("button", { type: "button", class: "link", id: m.id + "u" + i, text: "Undo", onclick: async e => { e.target.disabled = true; if (await undo(c.undo)) toast("Undone."); } }))),
    (m.jobs || []).map(id => D.jobs.find(j => j.id === id)).filter(Boolean).map(j => el("div", { class: "did" }, "Job: " + j.title, el("button", { type: "button", class: "link", id: m.id + j.id, text: JOB[j.state], onclick: () => go("work") }))),
    m.role !== "me" && el("div", { class: "foot" }, ago(m.at) + (m.by ? ", " + m.by : ""), N && el("button", { type: "button", class: "link", id: "s" + m.id, text: "Say it", onclick: () => speak(m.text) })))));
}
function shortReply(text, max = 180) {
  const full = String(text || "").trim();
  if (!full) return { preview: "", full: "", more: false };
  const paras = full.split(/\n\s*\n+/).map(p => p.trim()).filter(Boolean);
  const first = (paras[0] || full).replace(/\s+/g, " ");
  const cut = first.length > max;
  let preview = first;
  if (cut) {
    const chunk = first.slice(0, max);
    const sp = chunk.lastIndexOf(" ");
    preview = (sp > max * 0.6 ? chunk.slice(0, sp) : chunk).replace(/[\s,;:.!?-]+$/, "") + "…";
  }
  return { preview, full, more: cut || paras.length > 1 };
}
function jobReport(j) {
  const reply = String(j.reply || "").trim();
  const detail = String(j.detail || "").trim();
  if (!reply && !detail) return null;
  if (detail && detail !== reply) return { summary: reply || shortReply(detail, 200).preview, detail };
  if (reply.length > 200) {
    const r = shortReply(reply, 200);
    return { summary: r.preview, detail: r.full };
  }
  return { summary: reply, detail: "" };
}
/* Removing jobs takes two taps. The list redraws often, so the first tap is remembered here, not on the button. */
let sureOf = "", sureT = 0;
function sure(what, fn) { clearTimeout(sureT); const yes = sureOf === what; sureOf = yes ? "" : what; if (!yes) sureT = setTimeout(() => { sureOf = ""; renderWork(); }, 4000); renderWork(); if (yes) fn(); }
const oldJobs = () => D.jobs.filter(j => j.state === "stopped" || j.state === "failed");
async function removeJobs(ids) {
  let r; try { r = await api("jobs/remove", { ids }); } catch (e) { return toast(e.message === "Not found" ? "This needs a restart first. Tap Restart OP in Setup, then try again." : e.message); }
  for (const id of ids) { openJobs.delete(id); openJobCards.delete(id); }
  toast(r.removed === 1 ? "Job removed." : r.removed ? r.removed + " jobs removed." : "Already gone.");
}
const elapsed = t => {
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return s + "s";
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return m + "m " + String(r).padStart(2, "0") + "s";
  return Math.floor(m / 60) + "h " + String(m % 60).padStart(2, "0") + "m";
};
const jobMetaText = (steps, at) => {
  const parts = [];
  if (steps > 0) parts.push("Step " + steps);
  if (at > 0) parts.push(elapsed(at));
  return parts.join(" · ");
};
const jobMeta = j => jobMetaText(Number(j.steps) || 0, Number(j.at) || 0);
function updateJobTimes() {
  if (document.hidden || $("work").hidden) return;
  for (const n of $("jobList").querySelectorAll("[data-at]")) {
    const text = jobMetaText(Number(n.dataset.steps) || 0, Number(n.dataset.at) || 0);
    if (n.textContent !== text) n.textContent = text;
  }
}
setInterval(updateJobTimes, 1000);
/* Jobs waiting in line. They start by themselves, in order, when nothing else is running. */
const asks = j => D.approvals.some(a => a.thread === j.id);
function waitText(i, working) {
  const stuck = working.find(asks);
  if (stuck) return { held: true, text: (i ? "Number " + (i + 1) + " in line. " : "Next in line. ") + "Held up: “" + stuck.title + "” needs your answer." };
  if (!working.length && D.info.hold) return { held: true, text: "On hold. " + D.info.hold };
  if (i) return { text: "Number " + (i + 1) + " in line." };
  return { text: working.length > 1 ? "Next. Starts when the " + working.length + " running jobs end." : working.length ? "Next. Starts after “" + working[0].title + "”." : "Starting soon." };
}
function waitingJob(j, i, working) {
  const w = waitText(i, working);
  return el("div", { class: "job waiting" },
    el("div", { class: "job-sum" },
      el("div", { class: "job-head" }, el("b", { class: "job-st", text: JOB.waiting }), el("h3", { text: j.title }), el("span", { class: "job-sub", text: j.routeLabel || "" })),
      el("p", { class: "wait" + (w.held ? " held" : ""), text: w.text })),
    el("div", { class: "job-body" }, el("div", { class: "row" },
      el("button", { type: "button", class: "key", id: j.id + "w", text: working.length ? "Run this as well" : "Run now", "aria-label": (working.length ? "Run this as well: " : "Run now: ") + j.title, onclick: async e => { const b = e.currentTarget; b.disabled = true; if (await act("jobs/run", { id: j.id })) toast("Started."); else b.disabled = false; } }),
      el("button", { type: "button", class: "key", id: j.id + "q", text: "Cancel", "aria-label": "Cancel " + j.title, onclick: async e => { const b = e.currentTarget; b.disabled = true; if (await act("stop", { id: j.id })) toast("Taken out of the line."); else b.disabled = false; } }))));
}
function renderWork() {
  const working = D.jobs.filter(j => j.state === "working"), line = D.jobs.filter(j => j.state === "waiting").sort((a, b) => (a.line || 0) - (b.line || 0)), past = D.jobs.filter(j => j.state !== "working" && j.state !== "waiting");
  const run = working.length, d = $("dWork"); d.hidden = !(run || line.length || D.approvals.length); d.textContent = D.approvals.length || run + line.length; d.classList.toggle("hot", !!D.approvals.length);
  const moreJobs = past.length > 3, shownJobs = working.concat(line, showAllJobs ? past : past.slice(0, 3));
  const jc = $("jCount"); if (jc) jc.textContent = D.jobs.length ? (run ? run + " running · " : "") + (line.length ? line.length + " waiting · " : "") + shownJobs.length + (shownJobs.length < D.jobs.length ? " of " + D.jobs.length : "") + " shown" : "";
  const old = oldJobs().length, clearing = sureOf === "old";
  fill("jobList", (old ? [el("div", { class: "row line" }, el("button", { type: "button", class: "key" + (clearing ? " sure" : ""), id: "oldJobs", text: clearing ? "Tap again to clear " + old : "Clear old jobs", onclick: () => sure("old", () => removeJobs(oldJobs().map(j => j.id))) }))] : []).concat(shownJobs.map(j => {
    if (j.state === "waiting") return waitingJob(j, line.indexOf(j), working);
    const asking = j.state === "working" && asks(j);
    const rep = j.state !== "working" ? jobReport(j) : null;
    const expanded = !!rep?.detail && openJobs.has(j.id);
    const meta = j.state === "working" ? jobMeta(j) : "";
    const sub = [j.by || j.routeLabel, ago(j.ended || j.at)].filter(Boolean).join(" · ");
    const d = el("details", { class: "job " + j.state + (asking ? " asks" : "") },
      el("summary", { class: "job-sum" },
        el("div", { class: "job-head" },
          el("b", { class: "job-st", text: asking ? "Needs you" : JOB[j.state] }),
          el("h3", { text: j.title }),
          el("span", { class: "job-sub", text: sub }),
          chevSvg()
        ),
        j.state === "working" && el("div", { class: "job-prog" },
          el("div", { class: "job-prog-head" },
            el("p", { class: "step", text: asking ? "Waiting for your answer" : j.step || "Working" }),
            el("span", { class: "job-meta", "data-at": j.at || "", "data-steps": j.steps || 0, text: meta })
          ),
          el("div", { class: "job-bar", role: "progressbar", "aria-label": (j.title || "Job") + " in progress", "aria-valuetext": (j.step || "Working") + (meta ? ", " + meta : "") },
            el("i", { "aria-hidden": "true" })
          )
        )
      ),
      el("div", { class: "job-body" },
        (j.routeLabel || j.by) && el("span", { class: "route" }, el("i", { "aria-hidden": "true" }), (j.routeLabel || j.by) + (j.pickBy === "OP" ? " · OP picked" : j.pickBy === "you" ? " · pinned" : "") + (j.agent ? " · " + j.agent : "")),
        j.why && el("p", { class: "why", text: j.why }),
        rep && el("div", { class: "reply-wrap" },
          el("p", { class: "reply", text: rep.summary }),
          rep.detail && el("button", { type: "button", class: "key reply-more", id: j.id + "m", "aria-expanded": String(expanded), text: expanded ? "Hide report" : "Detailed report", onclick: () => { expanded ? openJobs.delete(j.id) : openJobs.add(j.id); renderWork(); } }),
          expanded && el("div", { class: "detail-box", text: rep.detail })
        ),
        el("div", { class: "row" }, j.state === "working" ? el("button", { type: "button", class: "key", id: j.id + "x", text: "Stop", onclick: () => act("stop", { id: j.id }) }) : [N && rep && el("button", { type: "button", class: "key", id: j.id + "r", text: "Say it", onclick: () => speak(rep.summary) }), el("button", { type: "button", class: "key", id: j.id + "c", text: "Continue", onclick: async e => { e.target.disabled = true; const ok = await act("continue", { id: j.id, text: "" }); if (ok) toast(ok.state === "waiting" ? "It's in line. It starts when its turn comes." : "Continuing."); else e.target.disabled = false; } }), el("button", { type: "button", class: "key" + (sureOf === j.id ? " sure" : ""), id: j.id + "d", text: sureOf === j.id ? "Tap again" : "Remove", "aria-label": (sureOf === j.id ? "Tap again to remove " : "Remove ") + j.title, onclick: () => sure(j.id, () => removeJobs([j.id])) })])
      )
    );
    d.open = openJobCards.has(j.id);
    d.ontoggle = () => d.open ? openJobCards.add(j.id) : openJobCards.delete(j.id);
    return d;
  }), moreJobs ? [el("div", { class: "row line" }, el("button", { type: "button", class: "key w-more", id: "moreJobs", "aria-expanded": String(showAllJobs), text: showAllJobs ? "Show less" : "Show all (" + D.jobs.length + ")", onclick: () => { showAllJobs = !showAllJobs; renderWork(); } }))] : []), "Nothing running. Give me a job.");
  const c = D.info.claude, ai = D.info.ai, agy = D.info.agy === "ready", out = ai?.until > Date.now(), back = out && new Date(ai.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  $("laptopNote").textContent = !online ? "I can't reach it right now." : ai?.pick === "antigravity" ? D.info.name + " is on. Antigravity is doing the work." : out ? D.info.name + " is on. Claude is at its limit until about " + back + (!agy ? ". Antigravity isn't installed on the laptop." : ai.pick === "auto" ? ", so Antigravity is doing the work." : ". Pick Automatic in Setup to carry on with Antigravity.") : c === "ready" ? D.info.name + " is on and Claude is ready." : c === "signin" ? "It's on, but I'm not signed in to Claude there. Run “Sign in to Claude” in the OP folder." : c === "missing" ? "It's on, but I can't find Claude on it." : "It's on. Checking Claude.";
}

/* ---- reminders ----
   The phone keeps its own copy and makes them go off (android/.../Reminders.java). This passes on what was done there, then the laptop's list, then tells the laptop what the phone saved. */
let syncing = false, syncMore = false;
async function syncReminders() {
  if (!N?.setReminders || !online) return;
  if (syncing) { syncMore = true; return; }
  syncing = true;
  try {
    const news = JSON.parse(N.reminderNews());
    let rows = list("reminders").filter(r => !r.done).map(({ id, text, at, repeat, v }) => ({ id, text, at, repeat: repeat || "", v }));
    if (news.length) { rows = (await api("reminders", { news })).list; N.reminderNewsSent(news.length); }
    const got = N.setReminders(JSON.stringify(rows)), saved = got ? JSON.parse(got) : {};
    /* Without notifications nothing would show, so it doesn't count as set. */
    if (N.canNotify() && rows.some(r => saved[r.id] === r.v && D.board.reminders?.[r.id]?.saved !== r.v)) await api("reminders", { saved });
  } catch (e) { console.warn("Reminders:", e.message); }
  syncing = false; if (syncMore) { syncMore = false; syncReminders(); }
}
const mute = () => !!N?.canNotify && !N.canNotify();
const STEP = { daily: 1, weekdays: 1, weekly: 7 };
function nextTime(r) { const d = new Date(r.at), off = () => r.repeat === "weekdays" && d.getDay() % 6 === 0; if (STEP[r.repeat]) while (d <= Date.now() || off()) d.setDate(d.getDate() + STEP[r.repeat]); return d; }
function dueText(r) {
  const d = nextTime(r), time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  if (r.repeat) return { daily: "Every day", weekdays: "Mon to Fri", weekly: "Every " + d.toLocaleDateString("en-IN", { weekday: "long" }) }[r.repeat] + ", " + time;
  return (d < Date.now() ? "Was due " : "") + (days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })).replace(/^./, c => d < Date.now() ? c : c.toUpperCase()) + ", " + time;
}
function renderReminders() {
  const rows = list("reminders").filter(r => !r.done).sort((a, b) => nextTime(a) - nextTime(b));
  const rc = $("rCount"); if (rc) rc.textContent = rows.length ? rows.length + " set" : "";
  fill("reminders", rows.map(r => {
    const due = !r.repeat && r.at <= Date.now(), missing = r.saved !== r.v || mute();
    return el("div", { class: "rowline" }, el("p", {}, r.text, el("span", { class: "soft", text: dueText(r) }), missing && el("span", { class: "soft warn", text: mute() ? "Notifications are off, so you won't see it" : N && !N.setReminders ? "Needs the new app version" : "Not on your phone yet" })),
      due ? el("button", { type: "button", class: "key", id: "rd" + r.id, text: "Done", "aria-label": "Done: " + r.text, onclick: () => set("reminders", r.id, { done: true }, "Done.") })
        : el("button", { type: "button", class: "key", id: "rx" + r.id, text: "Remove", "aria-label": "Remove reminder: " + r.text, onclick: () => change({ action: "delete", list: "reminders", id: r.id }, "Reminder removed.") }));
  }), "No reminders set.");
}
const stageOf = i => Number.isInteger(i.stage) ? i.stage : i.place === "workshop" ? 1 : 0;
function svgIcon(cls, d) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("class", cls); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", d); s.append(p); return s;
}
const chevSvg = () => svgIcon("chev i", "M6 9l6 6 6-6");
const checkSvg = () => svgIcon("todo-svg", "M5.5 12.5l4.2 4.2L18.5 7.5");
function renderBoard() {
  renderReminders();
  const m = D.board.meta.money, qs = list("quests").sort((a, b) => !!a.done - !!b.done), left = qs.filter(q => !q.done).length, done = qs.length - left;
  if (m) { const due = new Date(m.renewal + "T00:00:00"), days = Math.max(0, Math.ceil((due - Date.now()) / 864e5)); $("mBank").textContent = rs(m.bank); $("mGoal").textContent = "of " + rs(m.goal) + " goal"; $("mDays").textContent = days + " days to renewal"; if (document.activeElement !== $("mIn")) $("mIn").value = m.bank || 0; bar(); }
  $("dBoard").hidden = !left; $("dBoard").textContent = left;
  const qc = $("qCount"); if (qc) qc.textContent = qs.length ? left + " left" + (done ? " · " + done + " done" : "") : "";
  fill("quests", qs.map((q, idx) => {
    const c = el("input", { type: "checkbox", id: "q" + q.id, onchange: e => set("quests", q.id, { done: e.target.checked }, e.target.checked ? "Nice, one down." : "Back on the list.") });
    c.checked = !!q.done;
    const check = el("label", { class: "todo-check", onclick: e => e.stopPropagation() }, c, el("span", { class: "todo-box", "aria-hidden": "true" }, checkSvg()));
    const split = q.done && idx > 0 && !qs[idx - 1].done, isOpen = openTodos.has(q.id);
    return el("div", { class: "todo" + (q.done ? " done" : "") + (split ? " done-start" : "") + (isOpen ? " open" : ""), onclick: () => { isOpen ? openTodos.delete(q.id) : openTodos.add(q.id); renderBoard(); } }, check, el("span", { class: "todo-text", text: q.text }), chevSvg());
  }), "Nothing on you right now.");
  const items = list("items"), out = items.filter(i => i.place === "out").map(i => ({ id: i.id, item: i, name: i.title, why: i.note || "You dropped it.", you: true })).concat((D.board.meta.graves?.list || []).filter(g => !items.some(i => i.from === g.no)).map(g => ({ ...g, id: "g" + g.no })));
  const by = p => p === "out" ? out : items.filter(i => i.place === p);
  const ic = $("iCount"); if (ic) ic.textContent = items.filter(i => i.place !== "out").length ? items.filter(i => i.place !== "out").length + " active" : "";
  fill("seg", Object.entries(PLACES).map(([k, t]) => el("button", { type: "button", class: "key", id: "p" + k, role: "tab", "aria-selected": String(k === place), "aria-pressed": String(k === place), onclick: () => { place = k; renderBoard(); } }, el("b", { text: by(k).length }), t)));
  $("findRow").hidden = place !== "out"; const find = $("find").value.trim().toLowerCase(), ord = { waiting: 0, doing: 1, done: 2 };
  fill("ideas", place === "out" ? out.filter(g => (g.name + " " + g.why).toLowerCase().includes(find)).map(g => fold(g.id, g.name, g.you ? "Dropped" : "Failed", null, el("p", { text: g.why }), el("div", { class: "idea-act" }, el("button", { type: "button", class: "key", id: "b" + g.id, text: "Bring it back", onclick: () => g.item ? set("items", g.id, { place: "inbox" }, "Back in New.") : change({ action: "add", list: "items", value: { title: g.name, note: "Brought back. It was dropped because: " + g.why, from: g.no } }, "Back in New.") }))))
    : by(place).sort((a, b) => (ord[a.status] ?? 1) - (ord[b.status] ?? 1)).map(idea), place === "out" ? "No dropped idea matches that." : "Nothing here yet.");
}
function fold(id, title, tag, stage, ...inside) {
  const tagCls = "tag" + (tag === WORK.waiting ? " you" : tag === WORK.doing ? " doing" : tag === WORK.done ? " done" : "");
  const d = el("details", { class: "idea" }, el("summary", { id: "f" + id }, el("h3", { text: title }), el("span", { class: tagCls, text: tag }), chevSvg(), stage != null && el("span", { class: "stage", "aria-hidden": "true" }, STAGES.map((_, i) => el("i", { class: i <= stage ? "on" : "" })))), el("div", { class: "in" }, inside));
  d.open = open.has(id); d.ontoggle = () => d.open ? open.add(id) : open.delete(id); return d;
}
function idea(i) {
  const st = stageOf(i), status = i.status || "doing", sel = (id, label, opts, val, fn) => { const s = el("select", { id, onchange: e => fn(e.target.value) }, Object.entries(opts).map(([v, t]) => el("option", { value: v, text: t }))); s.value = val; return el("div", { class: "stack" }, el("label", { for: id, text: label }), s); };
  return fold(i.id, i.title, i.place === "workshop" ? WORK[status] : i.tag || "", st,
    i.next && el("p", {}, el("b", { text: "Next: " }), i.next), i.note && el("p", { text: i.note }), i.op && el("p", { class: "soft", text: "OP's take: " + i.op }),
    el("div", { class: "stages", role: "group", "aria-label": "How far along" }, STAGES.map((t, n) => el("button", { type: "button", class: "key", id: "t" + i.id + n, "aria-pressed": String(n === st), text: t, onclick: () => n !== st && set("items", i.id, { stage: n }, "Now at " + t + ".") }))),
    el("div", { class: "idea-sels" }, i.place === "workshop" && sel("w" + i.id, "State", WORK, status, v => set("items", i.id, { status: v }, "Marked " + WORK[v].toLowerCase() + ".")), sel("m" + i.id, "Move to", PLACES, i.place, v => set("items", i.id, { place: v }, "Moved to " + PLACES[v] + "."))),
    el("div", { class: "idea-act" }, el("button", { type: "button", class: "key", id: "k" + i.id, text: "Ask OP about this", onclick: () => { go("talk"); say("What's happening with “" + i.title + "”, and what should I do next?"); } })));
}
async function fetchAgents() {
  if (!online || agentsFetching) return;
  agentsFetching = true;
  try {
    const r = await api("agents");
    if (Array.isArray(r?.agents)) { agentsData = r.agents; renderAgents(); }
  } catch {}
  agentsFetching = false;
}
const normAgentKey = s => String(s || "").toLowerCase().replace(/[\s_-]+/g, "");
function mergedAgents() {
  const working = D.jobs.filter(j => j.state === "working");
  const base = agentsData?.length ? agentsData : team().map(a => ({ id: normAgentKey(a.name), name: a.name, role: a.job || "", working: false, currentJob: null }));
  const byKey = new Map();
  for (const a of base) {
    const k = normAgentKey(a.id || a.name);
    if (!k) continue;
    const liveJob = working.find(j => {
      const jAgent = normAgentKey(j.agent || "OP");
      return jAgent === k || (a.folder && jAgent === normAgentKey(a.folder)) || jAgent === normAgentKey(a.name);
    });
    const isWorking = !!liveJob || (k === "op" ? !!busy : (online && !D.jobs.length && !!a.working));
    const cur = byKey.get(k);
    if (cur) {
      if (!cur.role && a.role) cur.role = a.role;
      if (!cur.folder && a.folder) cur.folder = a.folder;
      if (a.name && cur.name === cur.folder) cur.name = a.name;
      if (isWorking) { cur.working = true; cur.currentJob = liveJob?.title || cur.currentJob || a.currentJob || null; }
    } else {
      byKey.set(k, { ...a, id: k, working: isWorking, currentJob: liveJob?.title || (isWorking ? a.currentJob : null) });
    }
  }
  return [...byKey.values()].sort((a, b) => (a.id === "op" ? -1 : b.id === "op" ? 1 : Number(b.working) - Number(a.working) || a.name.localeCompare(b.name)));
}
function renderAgents() {
  const box = $("agentList"); if (!box) return;
  const activeEl = document.activeElement;
  if (box.contains(activeEl) && /^(text|search)$|area/.test(activeEl.type)) { activeEl.addEventListener("blur", renderAgents, { once: true }); return; }
  const listAgents = mergedAgents();
  const workingCount = listAgents.filter(a => a.working).length, readyCount = listAgents.length - workingCount;
  const ac = $("aCount");
  if (ac) ac.textContent = listAgents.length ? (workingCount ? workingCount + " working · " + readyCount + " ready" : readyCount + " ready") : "";
  const chev = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "i chev"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", "M6 9l6 6 6-6"); s.append(p); return s; };
  const cards = listAgents.map(a => {
    const ls = lessonsFor(a.name), k = agentKind.get(a.id) || "do";
    const statusPill = el("span", { class: "agent-pill " + (a.working ? "working" : "ready") }, el("i", { "aria-hidden": "true" }), a.working ? "Working" : "Ready");
    const subText = (a.working && a.currentJob) ? a.currentJob : a.role;
    return el("details", {
      class: "agent-card" + (a.working ? " working" : ""),
      open: openAgentTrain.has(a.id) ? "" : null,
      ontoggle: e => { e.target.open ? openAgentTrain.add(a.id) : openAgentTrain.delete(a.id); }
    },
      el("summary", { class: "agent-sum" },
        el("h3", { text: a.name }),
        statusPill,
        chev(),
        subText && el("p", { class: "agent-sub" + (a.working && a.currentJob ? " working" : ""), text: subText })
      ),
      el("div", { class: "agent-body" },
        a.working && a.currentJob && el("p", { class: "agent-job", text: "Working on: " + a.currentJob }),
        a.role && el("p", { class: "agent-desc", text: a.role }),
        el("div", { class: "agent-rules" },
          el("div", { class: "agent-rules-head", text: "Rules & Training (" + ls.length + ")" }),
          ls.length ? el("div", { class: "agent-lessons" }, ls.map(l => el("div", { class: "rowline" }, el("p", {}, el("b", { text: l.kind === "avoid" ? "Never: " : "Always: " }), l.text), el("button", { type: "button", class: "key", id: "l" + l.id, text: "Forget", "aria-label": "Forget: " + l.text, onclick: () => change({ action: "delete", list: "lessons", id: l.id }, "Forgotten.") })))) : el("p", { class: "soft", text: "No rules taught yet." }),
          el("form", {
            class: "agent-lform stack",
            onsubmit: async e => {
              e.preventDefault();
              const inp = e.currentTarget.querySelector("input");
              const v = inp.value.trim(); if (!v) return inp.focus();
              inp.value = "";
              if (!await change({ action: "add", list: "lessons", value: { agent: a.name, text: v, kind: agentKind.get(a.id) || "do" } }, a.name + " will follow that from now on.")) inp.value = v;
            }
          },
            el("input", { maxlength: "300", placeholder: "Teach " + a.name + " a rule…", "aria-label": "Teach " + a.name + " a rule" }),
            el("div", { class: "row t-kind-row" },
              el("button", { type: "button", class: "key", "data-k": "do", "aria-pressed": String(k === "do"), text: "Always do", onclick: () => { agentKind.set(a.id, "do"); renderAgents(); } }),
              el("button", { type: "button", class: "key", "data-k": "avoid", "aria-pressed": String(k === "avoid"), text: "Never do", onclick: () => { agentKind.set(a.id, "avoid"); renderAgents(); } }),
              el("button", { class: "key hot t-teach", text: "Teach" })
            )
          ),
          el("button", { type: "button", class: "key agent-drill", text: "Train with me", onclick: () => { go("talk"); say("Train " + a.name + " with me: use ask_user to show me two short, different examples of its work, let me pick the better one, then save what my pick teaches as a lesson for " + a.name + ". Do that three times, one at a time."); } })
        )
      )
    );
  });
  box.replaceChildren(...(cards.length ? cards : [el("p", { class: "soft", text: "No agents found yet." })]));
}
/* The two keys at the top of Talk. The dark one is doing the work now. */
const outNow = () => D.info.ai?.until > Date.now(), backAt = (at = D.info.ai.until) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const agyOutNow = () => D.info.ai?.agyUntil > Date.now();
function renderWho() {
  const ai = D.info.ai, limited = outNow(), agy = !!ai && (ai.pick === "antigravity" || (ai.pick === "auto" && limited && D.info.agy === "ready"));
  const cBtn = $("useC"), aBtn = $("useA");
  const cSt = !online || !ai || D.info.claude === "missing" || D.info.claude === "signin" ? "off" : limited ? "limit" : D.info.claude === "ready" ? "ready" : "off";
  const aSt = !online || !ai || D.info.agy !== "ready" ? "off" : agyOutNow() ? "limit" : "ready";
  const cLabel = cSt === "limit" ? "Claude: at limit until about " + backAt() : cSt === "ready" ? "Claude: ready" : !online || !ai ? "Claude: offline" : D.info.claude === "signin" ? "Claude: not signed in" : D.info.claude === "missing" ? "Claude: not installed" : "Claude: checking";
  const aLabel = aSt === "limit" ? "Antigravity: at limit until about " + backAt(ai.agyUntil) : aSt === "ready" ? "Antigravity: ready" : !online || !ai ? "Antigravity: offline" : "Antigravity: not installed";
  cBtn.dataset.st = cSt; aBtn.dataset.st = aSt;
  cBtn.title = cLabel; cBtn.setAttribute("aria-label", cLabel);
  aBtn.title = aLabel; aBtn.setAttribute("aria-label", aLabel);
  cBtn.setAttribute("aria-pressed", String(!agy)); aBtn.setAttribute("aria-pressed", String(agy));
  cBtn.disabled = !online || !ai; aBtn.disabled = !online || !ai || D.info.agy !== "ready";
}
/* Re-render automatically once either limit window expires. */
let wasOut = false, wasAgyOut = false;
setInterval(() => { const nowOut = outNow(), nowAgyOut = agyOutNow(); if ((wasOut && !nowOut) || (wasAgyOut && !nowAgyOut)) { renderWho(); renderWork(); renderSetup(); } wasOut = nowOut; wasAgyOut = nowAgyOut; }, 15000);
/* Back to Claude means Automatic, so Antigravity still steps in when Claude runs out. */
async function use(who) {
  if (!D.info.ai) return;
  const pick = who === "antigravity" ? who : D.info.ai.pick === "claude" ? "claude" : "auto";
  const changedPick = pick !== D.info.ai.pick;
  if (changedPick && !await act("ai", { pick })) return;
  if (who === "claude" && outNow()) toast("Claude is at its limit until about " + backAt() + (agyOutNow() ? ", and Antigravity until about " + backAt(D.info.ai.agyUntil) + "." : pick === "auto" ? ". Antigravity fills in till then." : "."));
  else if (who === "antigravity" && agyOutNow()) toast("Antigravity is at its limit until about " + backAt(D.info.ai.agyUntil) + ".");
  else if (busy) toast((who === "claude" ? "Claude" : "Antigravity") + " from your next message.");
  else if (changedPick) toast(who === "antigravity" ? "Switched to Antigravity." : "Back on Claude (auto failover).");
}
function renderSetup() {
  renderWho();
  $("freeBox").hidden = D.info.free == null; $("free").disabled = !online; $("free").setAttribute("aria-pressed", String(freeOn())); $("free").textContent = freeOn() ? "Allowing everything until " + clockAt(D.info.free) : "Allow everything for 1 hour";
  $("vOn").setAttribute("aria-pressed", String(voice.on)); $("vRate").value = voice.rate; $("vRateVal").textContent = "(" + voice.rate.toFixed(1) + "×)"; $("vLang").value = voice.lang;
  $("vLang").disabled = !N;
  voicePick();
  for (const i of ["vOn", "vRate", "vTry"]) $(i).disabled = !N;
  $("aiPick").disabled = !D.info.ai; if (D.info.ai && document.activeElement !== $("aiPick")) $("aiPick").value = D.info.ai.pick;
  const lt = D.info.ai?.light; $("lightBox").hidden = lt == null; $("light").disabled = !online; $("light").setAttribute("aria-pressed", String(!!lt)); $("light").textContent = "Light chat for small talk: " + (lt ? "on" : "off");
  $("lightNote").textContent = D.info.ai?.mode && D.info.ai.mode !== "auto" ? "Only used when Model & effort is on Auto." : "Small talk goes to a smaller model that uses far fewer tokens. Real work still gets the full OP.";
  $("aiMode").disabled = !D.info.ai; if (D.info.ai && document.activeElement !== $("aiMode")) $("aiMode").value = D.info.ai.mode || "auto";
  $("sClaude").textContent = $("laptopNote").textContent; $("upd").hidden = !newer(); $("restart").disabled = !online;
  paintHud();
  $("ver").textContent = (N ? "App " + N.version() + ", screens " : "In a browser, screens ") + (page || "-") + (D.info.broken ? ". A newer change has an error, so it wasn't sent here." : "");
}
/* The shell updates itself when it can. The first time, Android asks the user once. */
let fetched = 0;
async function getUpdate() { const r = await act("apk", {}); if (r) N.update ? N.update(r.path) : N.open(location.origin + r.path); }
/* A tap always says what happens next. If the app's own way didn't work, the next tap uses the browser. */
let tapped = 0;
async function tapUpdate() {
  /* Shells before 1.6 that update themselves only install after the user leaves. The browser opens right away, and going there also lets that waiting install happen. */
  const again = tapped === D.info.apk, own = !again && (N.install || (N.update && !N.selfUpdates?.())); tapped = D.info.apk; renderNeeds();
  toast(own ? N.install ? "Getting it. If Android asks, say yes. The app closes to install, then open it again." : "Getting it. Say yes when Android asks." : "Opening your browser. Open OP.apk when it's downloaded. If it warns you, tap Keep.");
  if (own && !N.install) return getUpdate();
  if (own) fetched = D.info.apk;
  const r = await act("apk", {}); if (r) own ? N.install(r.path) : N.open(location.origin + r.path);
}
function selfUpdate() { if (online && N?.selfUpdates?.() && D.info.apk > N.version() && fetched !== D.info.apk) { fetched = D.info.apk; getUpdate(); } }
let q = 0;
function render() { if (q) return; q = requestAnimationFrame(() => { q = 0; renderNeeds(); renderChat(); renderWork(); renderBoard(); renderAgents(); renderSetup(); selfUpdate(); }); }

/* ---- typing and buttons ---- */
async function say(text) { clearHeard(); if (spoken) { lastSpoken = spoken; lastSpokenAt = Date.now(); } spoken = said = lastLive = ""; hushAll(); live = ""; step = "Sending"; setMode("thinking"); if (!await act("say", { text })) { if (!$("say").value) $("say").value = text; paintKeys(); showChat(true); rest(); } bottom(); }
const box = $("say"), grow = () => { box.style.height = "auto"; box.style.height = Math.min(box.scrollHeight + 2, 120) + "px"; };
box.oninput = () => { grow(); paintHud(); paintKeys(); }; box.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && wide.matches) { e.preventDefault(); $("ask").requestSubmit(); } };
box.onfocus = box.onblur = () => paintKeys();
$("send").onmousedown = $("send").onpointerdown = e => e.preventDefault();
$("ask").onsubmit = e => { e.preventDefault(); const t = box.value.trim(); if (!t) return box.focus(); if (!online) return toast("I can't reach the laptop yet. Your message is still here."); box.value = ""; grow(); paintKeys(); box.blur(); say(t); };
$("chips").append(el("button", { type: "button", class: "key", id: "showChat", text: "Chat", onclick: () => showChat(!chatOpen) }), ...["Brief me", "What's next?", "Who's doing what?", "Change how this app looks"].map(t => el("button", { type: "button", class: "key", text: t, onclick: () => { if (t.startsWith("Change")) { box.value = "Change the app: "; paintKeys(); box.focus(); } else say(t); } })));
const form = (id, input, fn) => $(id).onsubmit = async e => { e.preventDefault(); const v = $(input).value.trim(); if (!v) return $(input).focus(); $(input).value = ""; if (!await fn(v)) $(input).value = v; };
form("qForm", "qIn", v => change({ action: "add", list: "quests", value: { text: v } }, "Added."));
form("rForm", "rIn", async v => {
  const at = new Date($("rAt").value).getTime(), repeat = $("rRep").value;
  if (!at) { toast("Pick a date and time too."); return false; }
  if (at <= Date.now() && !repeat) { toast("That time has already passed."); return false; }
  const ok = await change({ action: "add", list: "reminders", value: { text: v, at, repeat } }, "Reminder saved."); if (ok) { $("rAt").value = ""; $("rRep").value = ""; } return ok;
});
form("iForm", "iIn", v => { place = "inbox"; return change({ action: "add", list: "items", value: { title: v } }, "Saved in New."); });
$("mEdit").onclick = () => { const f = $("mForm"); f.hidden = !f.hidden; $("mEdit").setAttribute("aria-expanded", String(!f.hidden)); if (!f.hidden) $("mIn").focus(); };
$("mForm").onsubmit = async e => { e.preventDefault(); if (!$("mIn").value.trim()) { toast("Type the total first."); return $("mIn").focus(); } const bank = Number($("mIn").value); if (await change({ action: "update", list: "money", value: { bank } }, "Bank is now " + rs(bank) + ".")) $("mEdit").click(); };
$("find").oninput = renderBoard;
/* The laptop's screen. Only loads when the user taps "See laptop screen" or "Refresh". */
let shooting = false;
async function glimpse() {
  if (shooting || !online) return;
  shooting = true;
  const b = $("peek"), r = $("shotRefresh");
  b.disabled = true; r.disabled = true;
  b.textContent = "Looking..."; r.textContent = "Looking...";
  let s = null;
  try { s = await api("screen"); } catch (e) { toast(e.message); }
  shooting = false; b.disabled = false; r.disabled = false;
  b.textContent = "See laptop screen"; r.textContent = "Refresh";
  if (s) {
    const o = $("shot").querySelector("img");
    if (o) { URL.revokeObjectURL(o.src); o.remove(); }
    $("shot").prepend(el("img", { src: URL.createObjectURL(s), alt: "Your laptop's screen" }));
    $("shot").hidden = false;
    $("peek").hidden = true;
    $("shotAt").hidden = false;
    $("shotAt").textContent = "At " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
}
function hideShot() {
  const o = $("shot").querySelector("img");
  if (o) { URL.revokeObjectURL(o.src); o.remove(); }
  $("shot").hidden = true;
  $("shotAt").hidden = true;
  $("peek").hidden = false;
}
$("peek").onclick = glimpse;
$("shotRefresh").onclick = glimpse;
$("shotHide").onclick = hideShot;
$("openSet").onclick = () => { renderSetup(); $("setup").showModal(); if (mode === "idle" || mode === "listening") rest(); }; $("sClose").onclick = () => $("setup").close(); $("setup").addEventListener("close", () => { if (mode === "idle") rest(); });
$("vOn").onclick = () => { voice.on = !voice.on; store.set("voice", voice.on ? "on" : "off"); if (!voice.on) hushAll(); renderSetup(); };
$("free").onclick = () => setFree(!freeOn());
$("useC").onclick = () => use("claude"); $("useA").onclick = () => use("antigravity");
$("aiPick").onchange = async e => { const v = e.target.value, r = await act("ai", { pick: v }); e.target.blur(); if (r) toast(v === "auto" ? "Claude first, Antigravity when it runs out." : v === "claude" ? "Claude only." : "Antigravity only."); else renderSetup(); };
$("light").onclick = async () => { const on = !D.info.ai?.light; if (await act("ai", { light: on })) toast(on ? "Small talk uses the light chat." : "The full OP answers everything."); renderSetup(); };
$("aiMode").onchange = async e => { const v = e.target.value, r = await act("ai", { mode: v }); e.target.blur(); if (r && r.ai.mode !== v) { toast("Extra uses far more tokens. Say yes on the card to pin it."); renderSetup(); } else if (r) toast(v === "auto" ? "OP decides model and effort per task." : "Pinned to " + (E_SHORT[v] || v) + " effort."); else renderSetup(); };
function voicePick() {
  const box = $("vPickBox"), sel = $("vPick");
  let all = []; try { all = JSON.parse(N?.voices?.() || "[]"); } catch {}
  box.hidden = !all.length;
  if (!all.length) return;
  sel.replaceChildren(el("option", { value: "", text: "Auto" }), ...all.map(([name, lang]) => el("option", { value: name, text: lang ? name + " (" + lang + ")" : name })));
  sel.value = voice.name;
}
$("vPick").onchange = e => {
  N?.hush?.();
  voice.name = e.target.value; store.set("voiceName", voice.name);
  const pv = voice.name || pickPhoneVoice(false); if (pv) N?.useVoice?.(pv);
  speak(SAMPLE);
};
$("vRate").oninput = $("vRate").onchange = e => { voice.rate = Number(e.target.value); $("vRateVal").textContent = "(" + voice.rate.toFixed(1) + "×)"; store.set("rate", String(voice.rate)); }; $("vLang").onchange = e => { voice.lang = e.target.value; store.set("lang", voice.lang); if (micOn && convo) N.openMic(voice.lang); };
const SAMPLE = "Haan, main OP hoon. Batao, aaj kya karna hai? I'll take care of it.";
$("vTry").onclick = () => speak(SAMPLE);
$("upd").onclick = () => { $("setup").close(); tapUpdate(); };
const twice = (id, fn) => { let t = 0, timer = 0; const words = $(id).textContent; $(id).onclick = () => { clearTimeout(timer); if (Date.now() - t < 4000) { t = 0; $(id).textContent = words; fn(); } else { t = Date.now(); $(id).textContent = "Tap again to confirm"; timer = setTimeout(() => { t = 0; $(id).textContent = words; }, 4000); } }; };
twice("clear", async () => { if (await act("clear", {})) { $("setup").close(); toast("Chat cleared. I'll start fresh."); } });
twice("forget", async () => { if (await act("forget", {})) { $("setup").close(); unpaired(); } });
twice("restart", async () => { if (await act("restart", {})) { $("setup").close(); toast("Restarting OP. Wait a few seconds."); } });

/* ---- pairing and start ---- */
function unpaired() { key = ""; store.set("key", ""); syncMic(); conn++; abort?.abort(); online = false; $("app").hidden = true; $("pair").hidden = false; N?.ready(); }
$("pair").onsubmit = async e => {
  e.preventDefault(); $("pairMsg").textContent = "";
  const code = $("code").value.replace(/\D/g, "");
  if (code.length !== 8) { $("pairMsg").textContent = "Type the 8-digit pairing code shown on your laptop."; return $("code").focus(); }
  try { const r = await fetch("/api/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: N ? N.phone() : "Browser" }) }), v = await r.json(); if (!r.ok) throw new Error(v.error); key = v.key; store.set("key", key); $("code").value = ""; begin(); }
  catch (e) { $("pairMsg").textContent = e.message === "Failed to fetch" ? "I can't reach the laptop. Check OP is running there." : e.message; }
};
function begin() {
  $("pair").hidden = true; $("app").hidden = false; let d = null; try { d = JSON.parse(sessionStorage.getItem("draft")); sessionStorage.removeItem("draft"); } catch {}
  if (d) { DRAFTS.forEach((i, n) => { if ($(i)) $(i).value = d.f[n] || ""; }); agent = d.agent; chatOpen = !!d.chatOpen; grow(); paintKeys(); }
  let fresh = false; try { fresh = !!sessionStorage.getItem("fresh"); sessionStorage.removeItem("fresh"); } catch {}
  go(d?.tab || location.hash.slice(1) || "talk", true); render(); connect(); if (fresh) toast("App updated."); const pv = pickPhoneVoice(false); if (pv) N?.useVoice?.(pv);
}
key ? begin() : unpaired();
