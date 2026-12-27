// Which lane a message takes, and which replies are thrown out. Free to run: node server/light.test.js
"use strict";
const { route, plain, check, tongue } = require("./light.js");
const now = Date.now(), Q = { text: "Want me to start the job queue?", at: now }, S = { text: "Done, I merged the repeats.", at: now }, L = { text: "Main badhiya hoon. Din kaisa raha?", light: true, at: now };
let bad = 0; const is = (got, want, what) => { if (got !== want) { bad++; console.log("WRONG:", what, "->", got || "(empty)"); } };
const LIGHT = [
  "how are you", "hey op how are you doing today", "okay good morning again", "good evening op", "tell me a joke", "I love you op", "you are so funny", "do you ever get tired", "hey what's up", "long time no see",
  "kaise ho", "aur batao kya haal hai", "op tum kaisi ho", "tum bahut cute ho", "are yaar kya haal chaal", "aur sunao", "tumhara din kaisa raha",
  "कैसी हो", "और क्या हाल है", "तुम बहुत अच्छी हो", "सुप्रभात ओपी"];
const SOFT = ["thanks a lot", "haha that's so funny", "I'm so bored yaar", "I am feeling very sleepy", "it was a long day", "shukriya yaar", "main bahut thak gaya hoon", "aaj bore ho raha hoon", "neend nahi aa rahi", "aaj ka din bahut lamba raha", "बहुत नींद आ रही है", "मैं बहुत थक गया हूँ", "धन्यवाद", "good job op"];
const FULL = [
  "ek joke sunao yaar", "एक जोक सुनाओ",
  "yes", "yes please", "go", "no", "okay", "ok", "sure", "haan", "haan karo", "theek hai", "theek hai kar do", "nahi rehne do", "ठीक है", "हाँ", "हाँ करो", "BF HD", "okay I guess that's good", "I'm ok that sounds cool", "okay this is looking better", "nice", "cool",
  "good morning, what's on my to do list", "hey how are you, remind me to call mom", "how are you doing with the job", "how is the job going", "I'm bored, let's make a reel", "I'm tired, what's left for today", "thanks, now start the next one", "good night, stop everything", "I love you, now send the email",
  "I am tired of this blue button", "tell me a joke about my bank balance", "how are you using so many tokens", "do you remember what I said yesterday", "how much money did we make", "what did we talk about last time", "good morning what's the weather", "what time is it", "I want to die", "I'm sad and I want to hurt myself",
  "I'm hungry order a pizza", "hey op call mom at 6", "how are you and what about lens", "hello can you open chrome", "you're so smart, fix the mic", "good night wake me up early", "I'm fine with the second option", "how do I earn more",
  "kaise ho, kal ka reminder laga do", "yaar bore ho raha hoon koi video banao", "kya haal hai project ka", "aur batao kaam kahan tak pahuncha", "thak gaya hoon baaki kaam kal karenge", "shukriya ab agla shuru karo", "kal kya bola tha tumne", "paise kitne aaye", "aur batao board mein kya hai", "kya chal raha hai job mein", "joke sunao phir list dikhao", "are yaar suno meri baat",
  "कैसी हो, कल की मीटिंग याद दिलाना", "काम कहाँ तक पहुँचा", "कल क्या बोला था", "नमस्ते, लिस्ट दिखाओ", "पैसे कितने आए", "बहुत थक गया हूँ, बाकी काम कल", "मरना चाहता हूँ"];
for (const t of [...LIGHT, ...SOFT]) is(route(t, S), "light", t);
for (const t of LIGHT) is(route(t, Q), "light", t + " (after a question)");
for (const t of SOFT) is(route(t, Q), "full", t + " (after a question)");
for (const last of [null, S, Q, L]) for (const t of FULL) is(route(t, last), "full", t + (last ? " (after: " + last.text + ")" : ""));
for (const t of ["pretty hectic honestly", "kaafi hectic yaar honestly", "played cricket with friends"]) { is(route(t, L), "light", t + " (after small talk)"); is(route(t, S), "full", t); is(route(t, { ...L, at: now - 6 * 60e3 }), "full", t + " (much later)"); }
is(plain("hey op how are you doing today"), true, "plain"); is(plain("how are you and lens"), false, "not plain"); is(plain("BF HD"), false, "not plain");
const ok = (r, a) => is(!!check(r, a), true, "kept: " + r), no = (r, a) => is(check(r, a), "", "thrown out: " + r);
ok("I'm good, bit of a quiet night. How's yours?", "how are you"); ok("Main theek hoon, tum batao.", "kaise ho"); ok("मैं ठीक हूँ, तुम बताओ।", "कैसी हो");
for (const [r, a] of [["PASS", "x"], ["PASS.", "x"], ["Sure, I've added it to your list.", "x"], ["I'll remind you tomorrow.", "x"], ["Want me to start it?", "x"], ["Yaad dila dungi.", "x"], ["Ho gaya, list mein daal diya hai.", "x"], ["Main theek hoon, kaam kar raha hoon.", "x"], ["Good night, Sir.", "x"], ["मैंने याद दिला दिया।", "क"], ["मैं ठीक हूँ।", "kaise ho"], ["Main theek hoon.", "कैसी हो"], ["", "x"]]) no(r, a);
for (const [t, l] of [["how are you", "Eng"], ["I'm so bored yaar", "Eng"], ["kaise ho", "Hing"], ["shukriya yaar", "Hing"], ["main thak gaya hoon", "Hing"], ["कैसी हो", "Hindi"]]) is(tongue(t).startsWith(l), true, "language of " + t);
no("Hinglish, the user says they're tired. Arre, aaram kar lo.", "x"); is(check("Main theek hoon, tum batao, kaisi ho?", "x"), "Main theek hoon, tum batao, kaise ho?", "kaisi ho"); no("Tum bhi bahut acchi ho.", "x"); ok("Arre, thak gayi ho toh so jao.", "main thak gayi hoon"); ok("Kya ho gaya tha?", "x");
no("Ek joke sunata hoon.", "x");
is(check("Hey 😊 **all good** — you?", "x"), "Hey all good, you?", "tidied");
console.log(bad ? bad + " wrong" : "All good"); process.exit(bad ? 1 : 0);
