// Short requests OP answers by itself, without Claude or Antigravity: quick, free, and they work at the usage limit.
// Only whole phrases count. Anything longer or unclear goes to the AI as before, so when in doubt, leave a phrase out.
"use strict";
const clean = s => String(s || "").toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()
  .replace(/^(?:(?:hey|ok|okay|hello|hi|arre|are|abe) )*(?:op|o p|oopi) /, "").replace(/^(?:please|pls|can you|could you|zara|jara) /, "")
  .replace(/ (?:op|o p)$/, "").replace(/ (?:please|pls|yaar|now|right now|abhi)$/, "").trim();
const PHRASES = {
  hello: /^(?:hi|hii+|hello|hey|namaste|good (?:morning|afternoon|evening)|gm|suprabhat)(?: (?:op|o p))?$/,
  night: /^(?:good ?night|shubh ratri)$/,
  stop: /^(?:stop|stop it|stop that|stop this|ruk|ruko|ruk ja|ruk jao)$/,
  stopJob: /^(?:(?:stop|cancel) (?:the |that |this |my )?job|job (?:band karo|band kar do|rok do|roko))$/,
  stopAll: /^(?:stop (?:everything|all|all jobs|all the jobs)|stop everything you are working on|sab (?:band karo|band kar do|rok do|roko)|sab kuch(?:h)? band kar(?:o| do))$/,
  running: /^(?:whats running|what is running|what are you (?:doing|working on)|what jobs are running|(?:kya )?kya (?:kaa?m )?chal raha hai(?: ek baa?ri? batana)?|kya kar rahe ho)$/,
  todos: /^(?:(?:read|show|tell|list)(?: me)? my to ?dos?(?: list)?|(?:whats|what is) on my to ?do list|what are my to ?dos|my to ?dos|mere to ?dos? (?:batao|bata do|dikhao|sunao)|to ?do list (?:batao|dikhao|sunao))$/,
  screen: /^(?:(?:show|see)(?: me)? (?:my|the|your) (?:laptop )?screen|(?:laptop ki |meri )?screen (?:dikhao|dikha do))$/
};
const match = text => { const t = clean(text); return Object.keys(PHRASES).find(k => PHRASES[k].test(t)) || null; };

// Hindi or Hinglish phrases get their answer in Hinglish, the rest in English.
const HINDI = /\b(?:namaste|suprabhat|shubh|ruk|ruko|karo|kar|rok|roko|sab|kya|chal|raha|rahe|mere|meri|ki|batao|bata|dikhao|dikha|sunao)\b/;
const hindi = text => HINDI.test(clean(text));

const names = l => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " and " + l.at(-1);
const end = s => /[.!?…]$/.test(s) ? s : s + ".";
// o = { hi: answer in Hinglish, chat: is the chat busy, asked, step, jobs, waiting: approvals open, todos, stop(id) }. Returns what to say, or "" when stopping says it already.
function answer(kind, o) {
  if (kind === "hello") return o.hi ? "Hello! Batao, aaj kya karna hai?" : "Hey! What are we up to?";
  if (kind === "night") return o.hi ? "Good night! Kal milte hain." : "Good night! Talk tomorrow.";
  if (o.hi) return answerHindi(kind, o);
  const line = o.jobs.filter(j => j.state === "waiting").sort((a, b) => (a.line || 0) - (b.line || 0));
  const on = o.jobs.filter(j => j.state === "working"), titles = names(on.map(j => j.title));
  if (kind === "stop") {
    if (o.chat) { o.stop("main"); return ""; }
    return on.length ? `Nothing's running in the chat. Still going in Work: ${end(titles)} Say "stop ${on.length > 1 ? "all jobs" : "the job"}" to end ${on.length > 1 ? "them" : "it"}.` : "Okay. Nothing's running.";
  }
  if (kind === "stopJob") {
    if (!on.length) return "No job is running.";
    if (on.length > 1) return `${on.length} jobs are running: ${end(titles)} Stop one in Work, or say "stop all jobs".`;
    o.stop(on[0].id); return "Stopping " + end(on[0].title) + (line.length ? " Next up: " + end(line[0].title) : "");
  }
  if (kind === "stopAll") {
    const chat = o.chat; for (const j of [...line, ...on]) o.stop(j.id); /* the line first, so nothing in it starts */ if (chat) o.stop("main");
    return on.length || line.length ? (on.length ? "Stopping " + end(titles) : "") + (line.length ? (on.length ? " " : "") + (line.length > 1 ? line.length + " waiting jobs are" : "The waiting job is") + " cancelled too." : "") : chat ? "" : "Okay. Nothing's running.";
  }
  if (kind === "running") {
    const out = [];
    if (o.chat) out.push("I'm still on your last message" + (o.step ? ": " + end(o.step.toLowerCase()) : "."));
    if (on.length) out.push((on.length > 1 ? on.length + " jobs are" : "One job is") + " running. " + on.map(j => end(j.title + (j.step ? ": " + j.step.toLowerCase() : ""))).join(" "));
    if (line.length) out.push((line.length > 1 ? line.length + " jobs are" : "One job is") + " waiting in line. Next: " + end(line[0].title));
    if (o.waiting) out.push(o.waiting > 1 ? o.waiting + " things need your answer." : "One thing needs your answer.");
    if (out.length) return out.join(" ");
    const last = o.jobs.find(j => j.ended); return "Nothing's running." + (last ? " The last job was " + last.title + ", and it " + ({ done: "finished", stopped: "was stopped" }[last.state] || "didn't work out") + "." : "");
  }
  if (kind === "todos") {
    const open = o.todos.filter(q => !q.done); if (!open.length) return "Your to-do list is clear.";
    return (open.length > 1 ? `You've got ${open.length} to-dos. ` : "Just one to-do. ") + open.slice(0, 8).map((q, i) => (open.length > 1 ? i + 1 + ": " : "") + end(q.text.trim())).join(" ") + (open.length > 8 ? " The rest are on the Board." : "");
  }
  if (kind === "screen") return "I can't show it in the chat yet. Open Work and tap See the screen.";
}
// The same answers in Hinglish. Keep the two in step.
function answerHindi(kind, o) {
  const line = o.jobs.filter(j => j.state === "waiting").sort((a, b) => (a.line || 0) - (b.line || 0));
  const on = o.jobs.filter(j => j.state === "working"), titles = on.map(j => j.title).join(", ");
  if (kind === "stop") {
    if (o.chat) { o.stop("main"); return ""; }
    return on.length ? `Chat mein kuch nahi chal raha. Work mein abhi chal raha hai: ${end(titles)} Rokne ke liye bolo "${on.length > 1 ? "sab band karo" : "job band karo"}".` : "Theek hai. Kuch nahi chal raha.";
  }
  if (kind === "stopJob") {
    if (!on.length) return "Koi job nahi chal rahi.";
    if (on.length > 1) return `${on.length} jobs chal rahi hain: ${end(titles)} Work mein jaakar ek roko, ya bolo "sab band karo".`;
    o.stop(on[0].id); return "Rok raha hoon: " + end(on[0].title) + (line.length ? " Iske baad: " + end(line[0].title) : "");
  }
  if (kind === "stopAll") {
    const chat = o.chat; for (const j of [...line, ...on]) o.stop(j.id); /* the line first, so nothing in it starts */ if (chat) o.stop("main");
    return on.length || line.length ? (on.length ? "Rok raha hoon: " + end(titles) : "") + (line.length ? (on.length ? " " : "") + (line.length > 1 ? line.length + " waiting jobs bhi cancel ho gayi hain." : "Waiting job bhi cancel ho gayi hai.") : "") : chat ? "" : "Theek hai. Kuch nahi chal raha.";
  }
  if (kind === "running") {
    const out = [];
    if (o.chat) out.push("Aapke pichhle message par kaam chal raha hai" + (o.step ? ": " + end(o.step.toLowerCase()) : "."));
    if (on.length) out.push((on.length > 1 ? on.length + " jobs chal rahi hain. " : "Ek job chal rahi hai. ") + on.map(j => end(j.title + (j.step ? ": " + j.step.toLowerCase() : ""))).join(" "));
    if (line.length) out.push((line.length > 1 ? line.length + " jobs line mein hain" : "Ek job line mein hai") + ". Agli: " + end(line[0].title));
    if (o.waiting) out.push(o.waiting > 1 ? o.waiting + " cheezon par aapka jawab chahiye." : "Ek cheez par aapka jawab chahiye.");
    if (out.length) return out.join(" ");
    const last = o.jobs.find(j => j.ended); return "Kuch nahi chal raha." + (last ? " Pichhli job thi " + last.title + ", aur woh " + ({ done: "poori ho gayi", stopped: "rok di gayi thi" }[last.state] || "nahi ho paayi") + "." : "");
  }
  if (kind === "todos") {
    const open = o.todos.filter(q => !q.done); if (!open.length) return "To-do list khaali hai.";
    return (open.length > 1 ? `${open.length} to-dos baaki hain. ` : "Bas ek to-do baaki hai. ") + open.slice(0, 8).map((q, i) => (open.length > 1 ? i + 1 + ": " : "") + end(q.text.trim())).join(" ") + (open.length > 8 ? " Baaki Board par hain." : "");
  }
  if (kind === "screen") return "Chat mein abhi screen nahi dikha sakta. Work kholo aur See the screen dabao.";
}
module.exports = { match, answer, hindi };
