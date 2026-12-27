// Which model does what. The chat AI reads the request and says how big the job is; this turns that size into a model and effort.
// Chat itself stays on the everyday model, because every switch makes the new model read the whole chat again at full price.
"use strict";
// Picked from Anthropic's effort and model guides (December 2026): Haiku for tiny clear edits, Sonnet for routine work, Opus for hard work, high only for the worst.
const SIZES = {
  small: { claude: ["haiku", "low"], antigravity: ["gemini-4-hydrogen", "low"] },
  normal: { claude: ["sonnet", "medium"], antigravity: ["gemini-4-hydrogen", "medium"] },
  hard: { claude: ["opus", "medium"], antigravity: ["gemini-helium", "medium"] },
  toughest: { claude: ["opus", "high"], antigravity: ["gemini-helium", "high"] }
};
const NAMES = Object.keys(SIZES);
const sizeUp = s => ({ small: "normal", normal: "hard" })[s] || null; // when a cheaper pick wasn't enough. One step only.

// The rules the chat AI follows. Also used in the start_job tool, so they're only written once.
const GUIDE = `Judge the size by what the work really involves, never by single words in the request: what kind of work it is, how many steps or files it takes, and how bad a mistake would be.
small: one tiny, clear step that's easy to check, like changing a colour or some text, renaming a label, sorting, pulling out facts or a short list.
normal: routine work with a few steps, like restyling a section, a small feature or bug with a known cause, a script, captions, a summary, comparing options or everyday research.
hard: many connected parts, an unknown cause, or costly mistakes, like bugs that come and go, microphone or voice timing, changes to OP's server or Android shell, big redesigns or a full reel.
toughest: only a truly hard bug or architecture work: an earlier try already failed, or it needs deep research or design across several systems.
If you're torn between two, pick the smaller one: a small or normal job that gets stuck moves up by itself.
Leave effort out unless they clearly ask for one. Never choose xhigh (extra high) yourself, and a mention or a question about it isn't asking. When they do ask for it, pass it on: the office warns them and asks them to confirm once, so don't ask them yourself.`;
// Extra effort is only used after a yes to this (see server.js).
const EXTRA = { ask: "Extra high effort uses far more tokens. Use it anyway?", yes: "Yes, use extra", no: "No, normal effort" };
const saidYes = text => /^\W*(yes|yeah|yep|haan|han)\b/i.test(text || "") && !/\b(no|not|don'?t|mat|nahin|nahi)\b/i.test(text);

// Did the user ask for a model or effort by name? Only a clear request counts ("use Opus", "high effort please"), not a mention or a question about it.
const MODEL = { opus: "opus", sonnet: "sonnet", haiku: "haiku", helium: "gemini-helium", hydrogen: "gemini-4-hydrogen" };
const ASKING = /\b(why|did|does|do you|are you|is it|which|when|what|how|kyon|kyun|kya|kaun|kab)\b/i;
const NOT = /\b(not|never|don'?t|do not|stop|until|unless|without|mat|nahin|nahi)\b/i;
function named(text) {
  const out = {};
  for (const part of String(text || "").slice(0, 4000).split(/[.!?\n;]+/)) {
    const lead = /^\s*(?:(?:ok|okay|op|hey|and|please|so|now)[\s,]+)*(?:can|could|will|would) you\b/i.test(part);
    if (NOT.test(part) || (!lead && ASKING.test(part))) continue;
    const m = /\b(?:use|switch to|go with|try|with|on)\s+(?:the\s+)?(?:claude\s+|gemini\s+)?(opus|sonnet|haiku|helium|hydrogen)\b/i.exec(part) || /\b(opus|sonnet|haiku|helium|hydrogen)\s+(?:model\s+)?(?:(?:ko\s+)?use\s+kar(?:o|na|ke)|se\s+kar(?:o|na))\b/i.exec(part);
    if (m) out.model = MODEL[m[1].toLowerCase()];
    const e = /\b(low|medium|high|extra(?:\s+high)?|xhigh|max(?:imum)?)\s+effort\b/i.exec(part) || /\buse\s+(?:the\s+)?(extra|xhigh)\s*(?:$|,|for\b|on\b|here\b|please\b)/i.exec(part);
    if (e) out.effort = /^(extra|xhigh|max)/i.test(e[1]) ? "xhigh" : e[1].toLowerCase();
  }
  return out;
}
const tierOf = model => /opus|helium|fable/.test(model || "") ? "strong" : "fast";

// size + anything the user named -> { model, effort, tier }
function pick(ai, size, want = {}) {
  const s = SIZES[size] || SIZES.normal, [model, effort] = s[ai] || s.claude;
  const ours = want.model && (ai === "antigravity") === /^gemini-/.test(want.model);
  const m = ours ? want.model : want.model ? (tierOf(want.model) === "strong" ? SIZES.hard : SIZES.normal)[ai][0] : model;
  const asked = want.effort === "xhigh" && !want.sure ? "" : want.effort; // extra only once they've confirmed it
  return { model: m, effort: asked || effort, tier: tierOf(m) };
}
// A small or normal job says this when it couldn't get it right, and is then tried once more one size up.
const STUCK = /^\W*STUCK\W*:\s*/i;
module.exports = { SIZES, NAMES, GUIDE, EXTRA, saidYes, STUCK, named, pick, sizeUp, tierOf };
