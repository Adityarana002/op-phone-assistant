// node server/router.test.js
"use strict";
const a = require("assert"), r = require("./router");
const none = ["why did you choose Gemini Helium extra for that job", "why are you only using Gemini hydrogen model in low", "in what cases do you use the Gemini hydrogen model",
  "until I tell you to go for extra or extra high effort until then you will not use the extra", "what's the plan for today", "correct the script", "hydrogen model Ek use kar rahe ho",
  "if you are using the low effort then it should be shown with some colour, what do you think", "don't use opus", "test it and fix the bug", "I use extra sugar"];
for (const s of none) a.deepStrictEqual(r.named(s), {}, s);
a.deepStrictEqual(r.named("use Opus for this"), { model: "opus" });
a.deepStrictEqual(r.named("can you use opus for this"), { model: "opus" });
a.deepStrictEqual(r.named("fix the mic, use sonnet with high effort"), { model: "sonnet", effort: "high" });
a.deepStrictEqual(r.named("opus use karo"), { model: "opus" });
a.deepStrictEqual(r.named("use extra effort on this"), { effort: "xhigh" });
a.deepStrictEqual(r.named("use the extra"), { effort: "xhigh" });
a.deepStrictEqual(r.pick("claude", "small"), { model: "haiku", effort: "low", tier: "fast" });
a.deepStrictEqual(r.pick("claude", "toughest"), { model: "opus", effort: "high", tier: "strong" });
a.deepStrictEqual(r.pick("antigravity", "hard"), { model: "gemini-helium", effort: "medium", tier: "strong" });
a.strictEqual(r.pick("antigravity", "small", { model: "opus" }).model, "gemini-helium");
a.strictEqual(r.pick("claude", "nonsense").model, "sonnet");
a.strictEqual(r.sizeUp("hard"), null);
for (const s of r.NAMES) a.ok(["low", "medium", "high"].includes(r.pick("claude", s).effort));
a.strictEqual(r.pick("claude", "normal", { effort: "xhigh" }).effort, "medium"); // not confirmed yet
a.strictEqual(r.pick("claude", "normal", { effort: "xhigh", sure: true }).effort, "xhigh");
for (const s of ["Yes, use extra", "yes", "haan kar do"]) a.ok(r.saidYes(s), s);
for (const s of ["No, normal effort", "nahi", "yes but not extra", "why", ""]) a.ok(!r.saidYes(s), s);
console.log("router: all good");
