// The light lane: small talk goes to a small model with a tiny prompt (no board, no tools), so it costs a fraction of the full chat.
// route() decides that right here, without any AI. It only says yes to plain chit chat: anything about work, the past or a question OP asked,
// and anything unclear, goes to the full chat. The small model can also hand a message over (PASS), and check() throws out replies that promise things.
"use strict";
const { spawn } = require("child_process");
const PASS = "PASS", WAIT = 9000, REST = 60 * 60e3;

const PROMPT = `You are OP, the user's personal assistant, a warm and witty friend with a female persona. Right now you are only making small talk.
Style: natural, relaxed and short, one or two short sentences, because replies are read aloud. Plain text only: no markdown, lists, emojis, ellipses or em dashes. Never call them Sir or by any name. Skip fake praise and stock phrases like "Great question", "How can I help you", "Bilkul" or "Zaroor". Their words are often dictated, so go by what they mean.
Language: the line above their message says which language and script to answer in. Follow it, whatever the earlier lines are in. Hinglish means easy spoken Hindi in English letters, like "Main theek hoon, tum batao, din kaisa raha?". Use "tum", never "aap" or "tu". In Hindi always use female forms for yourself: karti hoon, rahi hoon, gayi, sakti hoon. For the user, copy the forms they use for themselves. If they haven't used any, avoid gendered forms and ask about their day instead ("din kaisa raha?"): "kaise ho", never "kaisi ho", and don't return compliments, just enjoy them.
You are an AI: never invent a body, meals, sleep or a human life.
You can't see or do anything here: no to-dos, reminders, money, jobs, files, news, time or older chat. Never say or hint that you did, will do, checked, saved or remember something, and don't offer to. Don't answer or push forward any work from the earlier lines. If they only thanked you, just take it warmly. Don't mention the time of night.
Always answer these yourself: greetings, how are you, jokes, compliments, affection, thanks, laughter, being bored, tired, sleepy, happy or a bit sad.
For anything else, reply with only the word ${PASS}: if their message asks for or is about anything beyond small talk (a task, a fact, advice, work, money, plans, this app, something said earlier, an answer to a question about work), if they seem in real distress, or if you're not sure what they mean. A fuller version of you then answers. Write only the reply itself, never notes about it.`;

/* ---------- is it small talk? ---------- */
// Lower case, no punctuation, one space around every word. Hindi script loses its nukta dots, because dictation is patchy with them.
const clean = s => " " + String(s || "").toLowerCase().normalize("NFD").replace(/\u093c/g, "").replace(/\u0901/g, "\u0902").replace(/[’']/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim() + " ";
const words = s => s.trim().split(/\s+/).filter(Boolean);
const any = (list, flags) => new RegExp("(?<= )(?:" + list.normalize("NFD").replace(/\u093c/g, "").replace(/\u0901/g, "\u0902").trim().split(/\s*\n\s*/).filter(Boolean).join("|") + ")(?= )", flags);

// One of these anywhere sends the message to the full chat.
const WORK = any(`
remind\\w*|yaad|alarm\\w*|timer|task\\w*|todos?|to dos?|to do|lists?|notes?|board|dashboard|money|rupees?|rs|paisa|paise|bank|pay\\w*|paid|earn\\w*|income|salary|prices?|costs?|buy\\w*|bought|sell\\w*|sold|spen[dt]\\w*|invest\\w*|loan|budget
jobs?|works?|working|worked|kaam|kam|office|projects?|client\\w*|ideas?|apps?|screens?|buttons?|setup|settings?|restart\\w*|updates?|updated|version|install\\w*|tokens?|models?|haiku|sonnet|opus|claude|gemini|antigravity|anti gravity|agents?|limits?|code|coding|bugs?|errors?|crash\\w*|files?|folders?|laptop|phone|chrome|website|internet|mic|voice|awaaz|light|lane|section|page|font|colou?rs?|design\\w*
search\\w*|google|find|check\\w*|open\\w*|close\\w*|send\\w*|sent|post\\w*|publish\\w*|share\\w*|delet\\w*|remov\\w*|add\\w*|mak(?:e|ing)|made|creat\\w*|buil[dt]\\w*|writ\\w*|chang\\w*|fix\\w*|start\\w*|stop\\w*|cancel\\w*|run|running|set|sav(?:e|ed|ing)|show\\w*|read\\w*|call\\w*|messages?|e?mail\\w*|reels?|videos?|youtube|instagram|insta|whatsapp|download\\w*|upload\\w*|order\\w*|book\\w*|turn|switch\\w*|move|try|use|using|need\\w*|want\\w*|help\\w*|please|pls|lets|should|could|would|can you|will you|give|pick|choose|decide\\w*|prefer|instead|finish\\w*|done|pending|left|next|progress|status|ready|jokes?|jok|chutkul\w*|जोक|चुटकुल\S*|wake|option\w*|second|listen|suno|this is|looks?|looking|sounds?|better|what about
remember\\w*|forg[eo]t\\w*|yesterday|earlier|before|last|previous\\w*|ago|told|said|again and again|asked|promised|tomorrow|tonight|later|schedule\\w*|plan\\w*|meeting\\w*|calendar|deadline|exam\\w*|weather|news|score|what time|whats the time|passwords?|otp|card
go|do it|go ahead|proceed|approve\\w*|allow\\w*|yes|yeah|yep|yup|sure|no|nope|nah|haan|han|ha|haa|nahi|nahin|nai|mat
die|dying|dead|suicid\\w*|kill\\w*|hurt\\w*|harm\\w*|depress\\w*|anxi\\w*|panic\\w*|cry\\w*|hospital|doctor|pain|marna|mar jau\\w*|mar jaun\\w*|jeena|dard|rona
karo|kardo|kar do|kar de|karna|karni|karne|karke|karwa\\w*|karte|karenge|kijiye|kariye|banao|bana|banana|banani|dikhao|dikha|likh\\w*|daal\\w*|dal|dalo|hatao|hata|bhej\\w*|khol\\w*|chalao|chala|shuru|band|lagao|laga do|dhund\\w*|dhoond\\w*|dekho|dekh|dekhna|padho|padh|badal\\w*|badlo|khareed\\w*|rakho|rakh|roko|ruko|ruk|chahiye|chahie|chahta|chahti|bol do|bolna|bola|bataya|kaha tha|kahi thi|tha|thi|pichh?l\\w*|pehle|pahle|kal|parso|subah|baje|jaldi|baad|wala|wali|wale|kitna|kitne|kitni|kaise kar\\w*
याद|काम|पैस\\S*|रुपय\\S*|रुपए|बैंक|लिस्ट|टास्क|रिमाइंड\\S*|अलार्म|बोर्ड|आइडिया|ऐप|एप|जॉब|मीटिंग|फोन|लैपटॉप|स्क्रीन|सेटिंग\\S*|करो|कर दो|कर दे|करना|करनी|करने|करके|करवा\\S*|बनाओ|बना|बनाना|दिखाओ|लिख\\S*|डाल\\S*|हटा\\S*|भेज\\S*|खोल\\S*|चला|चलाओ|शुरू|बंद|लगाओ|लगा दो|ढूंढ\\S*|देखो|देख|पढ\\S*|बदल\\S*|खरीद\\S*|रखो|रोको|रुको|चाहिए|चाहता|चाहती|मदद|प्लान|कल|परसो\\S*|सुबह|बजे|पहले|पिछल\\S*|बाद|था|थी|थे|बोला|बताया|कहा|हां|हा|हाँ|जी|नहीं|नही|मत|मौसम|खबर\\S*|कितन\\S*|मरना|मर|दर्द|रोना|डॉक्टर
`);
// Kind phrases that hold a word from the list above.
const FINE = any(`good job|great job|nice job|nice work|good work|great work|well done|no worries|no problem|ha ha(?: ha)*|haha\\w*|shubh ratri|love talking to you`, "g");

// Greetings, how are you, English jokes (the small model's Hindi ones make no sense), affection: these can't be mistaken for an answer.
const CLEAR = any(`
(?:very )?good (?:morning|afternoon|evening|night)|goodnight|gm|gn|hi+|hello+|hey+|hiya|yo|namaste|namaskar|suprabhat|shubh ratri|whats up|wassup|sup|long time no see|sweet dreams|sleep well|bye(?: bye)?|goodbye|see you|see ya|take care|ta ta|tata
how(?: a|)re (?:you|u)(?: (?:doing|feeling))?|how (?:r|are) (?:you|u)|hows (?:it going|life|everything|your (?:day|night|mood)(?: going)?)|how is (?:it going|life|your (?:day|mood)(?: going)?)|how (?:was|has) your (?:day|night)(?: been)?|how do you feel|are you (?:ok|okay|there|bored|tired|happy|sad|awake|sleeping|a robot|human|real)|do you (?:ever )?(?:sleep|eat|dream|get (?:bored|tired)|like me|love me|have feelings|miss me)|did you miss me|who are you
tell me (?:a|another|one more) (?:\\w+ )?(?:joke|riddle)|tell me something (?:funny|nice|interesting)|make me (?:laugh|smile)|another (?:joke|one)|i (?:really )?(?:love|like|miss|missed) (?:you|u|talking to you)|love (?:you|u)|you(?:re| are) (?:so |really |very |too |such a |the )?(?:funny|sweet|cute|nice|smart|amazing|awesome|best|great|cool|good friend|kind|adorable|silly|crazy)
(?:aur )?(?:tum |tu |aap )?(?:kaise|kaisi|kese|kesi) (?:ho|hai|hain)(?: (?:tum|tu|aap))?|(?:aur )?kya (?:haal|hal)(?: chaal)?(?: hai| hain)?|(?:aur )?kya chal(?: raha|ra) hai (?:life|zindagi)(?: mein| me)?|aur (?:batao|bata|sunao|suna|kya)|(?:tumhara|tera|aapka) (?:din|mood) kaisa(?: hai| raha| gaya)?|sab (?:theek|thik|badhiya|changa)(?: hai)?|(?:tum )?(?:bahut|bohot|kitni|badi) (?:acch?i|cute|sweet|funny|pyari|smart|mazedaar|mast) ho|tum (?:bore|thak|so|soti|thakti)(?: \\w+)? (?:ho|rahi ho|gayi ho|jaati ho)|kya tum (?:soti|thakti|bore hoti) ho|miss kiya|phir milte hain|fir milte hain|milte hain|alvida
सुप्रभात|शुभ रात्रि|शुभ प्रभात|नमस्ते|नमस्कार|हेलो|हैलो|हाय|गुड (?:मॉर्निंग|नाइट|इवनिंग)|(?:और )?(?:तुम |आप |तू )?(?:कैसे|कैसी) (?:हो|है|हैं)(?: (?:तुम|आप))?|(?:और )?क्या हाल(?: चाल)?(?: है| हैं)?|और (?:बताओ|सुनाओ)|(?:तुम्हारा|आपका) (?:दिन|मूड) कैसा(?: है| रहा| गया)?|(?:तुम )?(?:बहुत|कितनी|बडी) (?:अच्छी|प्यारी|मजेदार|स्मार्ट|स्वीट) हो|फिर मिलते हैं|मिलते हैं|अलविदा
`, "g");
// Thanks, laughter and feelings: small talk too, unless OP's last line was a question or an offer. Then it may be the answer.
const SOFT = any(`
thanks?(?: (?:a lot|so much|you|a ton))*|thank (?:you|u)(?: (?:so|very) much)?|thx|ty|(?:good|great|nice|well) (?:job|work|done)|welcome back|haha\\w*|ha ha(?: ha)*|hehe\\w*|lol|lmao|no worries|no problem|thats (?:so |really |very )?(?:funny|sweet|hilarious|kind)|love talking to you|just (?:chilling|relaxing|chatting|talking)|nothing much
(?:i am|im|i feel|feeling|i was|am) (?:just |so |very |really |too |a bit |a little |kind of |feeling |quite )*(?:bored|tired|sleepy|happy|sad|lonely|exhausted|excited|hungry|lazy|great|good|fine|relaxed|chilling|low|down|stressed|proud)|(?:it|today|my day|the day) (?:was|is|has been) (?:a |just |so |very |really |pretty |quite )*(?:long|good|great|bad|tiring|fun|boring|hectic|rough|nice|okay|amazing|lovely)(?: (?:day|one))?|(?:long|rough|tiring|hectic|great|lovely) day|cant sleep
shukriya|dhanyawad|dhanyavaad|(?:main |mai |mein )?(?:bahut |bohot |thoda |thodi |bilkul |ekdum |bas |aaj )*(?:bore|thak|thaka|thaki|khush|udaas|udas|akela|akeli|badhiya|mast|theek|thik|bhookh?a|bhookh?i)(?: (?:ho|hua|hui))?(?: (?:raha|rahi|gaya|gayi|gya|gyi))? (?:hoon|hu|hun|hoo|main|yaar)|(?:bahut |bohot )?(?:neend|nind|bhookh?|boriyat) (?:aa|lag|ho) rahi(?: hai)?|neend nahi aa rahi(?: hai)?|(?:aaj ka |mera )?din (?:bahut |bohot |thoda |kaafi )*(?:lamba|acch?a|bura|mast|boring|hectic|badhiya)(?: (?:raha|gaya|hai))?|(?:bahut |bohot )?ma+z+a+ (?:aa|aaya|aa gaya|aya)|mood (?:off|kharab|acch?a|mast)(?: hai)?|kuch(?:h)? khaas nahi|kuch(?:h)? nahi yaar
शुक्रिया|धन्यवाद|थैंक(?:्स| यू|यू)|हाहा\\S*|(?:मैं )?(?:बहुत |थोडा |थोडी |आज )*(?:बोर|थक|थका|थकी|खुश|उदास|अकेला|अकेली|ठीक|बढिया)(?: (?:हो|हुआ|हुई))?(?: (?:रहा|रही|गया|गयी|गई))? हूं|(?:बहुत )?(?:नींद|भूख) (?:आ|लग) रही(?: है)?|नींद नहीं आ रही(?: है)?|(?:आज का |मेरा )?दिन (?:बहुत |थोडा )*(?:लंबा|अच्छा|बुरा|बढिया)(?: (?:रहा|गया|है))?|(?:बहुत )?मजा (?:आया|आ गया)
`, "g");
// These carry nothing by themselves. What's left once they and the phrases above are gone shows whether there's more to the message.
const FILLER = new Set(words(`op oopi hey hi hello ok okay oh ah aha hmm hm well so and but or the a an is it its this that to too of for in on at my me i im am you your u we be been just really very much more now today day morning evening night again back there here all man bro dude yaar yar arre are arey abe bhai re na to toh hi bhi aur main mai mein mujhe tum tumhe tu aap mera meri hai hain ho hoon hu hun ka ki ke ko se kya aaj abhi bas bahut bohot thoda accha acha achha suno sun ek one with after such what how did was if friend dear buddy honestly actually lol haha
ओपी यार अरे और मैं मुझे तुम आप मेरा मेरी है हैं हो हूं का की के को से क्या आज अभी बस बहुत थोडा अच्छा सुनो भी तो ना ही एक`.normalize("NFD").replace(/\u093c/g, "")));
// Does OP's last line wait for an answer?
const OPEN = /[?？]|\b(?:want me to|should i|shall i|tell me|let me know|just say|say the word|say go|say yes|tap|bata ?(?:o|do|dena)|bolo|bol do|kaho|chalu kar|karun|kar dun|kar doon)\b|बताओ|बोलो|बता दो|करूं|कर दूं/i;
const YESNO = /^ (?:(?:ok|okay|hmm|oh|acch?a) )*(?:y|ya|yes|yeah|yep|yup|sure|no|nope|nah|k|right|correct|exactly|haan?|ji|nahi|nahin|theek hai|thik hai|theek|thik|sahi|done|both|first|second|dono|ठीक|सही|हां|हा|हाँ|नहीं|नही|जी)(?= )/;

// last = OP's last line { text, light, at } (or a job's). Says "light" or "full".
function route(text, last) {
  const raw = String(text || ""); if (raw.length > 220 || /[\d₹$%@#\/\\<>{}[\]`]|\p{Nd}/u.test(raw)) return "full";
  const t = clean(raw), n = words(t).length; if (!n || n > 28) return "full";
  if (YESNO.test(t)) return "full";
  const soft = t.replace(CLEAR, " ").replace(/ +/g, " "), clear = soft !== t;
  const bare = soft.replace(SOFT, " ").replace(/ +/g, " "), feels = bare !== soft;
  // The phrases themselves may hold a listed word ("neend nahi aa rahi"), so only the rest of the message is checked.
  if (WORK.test(" " + bare.replace(FINE, " ").trim() + " ")) return "full";
  const left = words(bare).filter(w => !FILLER.has(w)).length, open = !!last && OPEN.test(last.text || "");
  if (clear || feels) return left <= 1 && (clear || !open || last.light) ? "light" : "full";
  // A reply to a question from the light lane itself, like "Long day?". The small model hands it over if it's more than that.
  return last?.light && /[?？]/.test(last.text) && Date.now() - last.at < 5 * 60e3 && n >= 3 && n <= 14 && !/^ (?:ok|okay|k) /.test(t) ? "light" : "full";
}

// Nothing in it but small talk. The small model is told so, because it's sometimes too quick to hand over a plain "how are you".
const plain = text => { const t = clean(text), bare = t.replace(CLEAR, " ").replace(SOFT, " "); return bare !== t && words(bare).every(w => FILLER.has(w)); };

/* ---------- the reply ---------- */
const CLAIM = new RegExp([
  "\\b(?:ive|i have|i just|ive just|i already|i) (?:\\w+ )?(?:added|saved|set|started|sent|checked|noted|updated|fixed|deleted|removed|created|scheduled|booked|opened|turned|changed|finished|remembered|reminded|made|wrote)\\b",
  "\\b(?:ill|i will|i can|let me|im going to|want me to|shall i|should i) (?:\\w+ )?(?:add|save|set|start|send|check|note|update|fix|delete|remove|create|schedule|book|open|turn|change|finish|remember|remind|make|write|look|find|search|handle|do it|get (?:it|that|on)|keep track|help you (?:with|plan))\\b",
  "\\b(?:kar|daal|dal|laga|bana|likh|bhej|hata|rakh|khol|chala|badal|bata) (?:diya|di|diye|deti|dungi|doongi|dun|doon|liya|li|lungi|leti)\\b", "\\b(?:karungi|karoongi|yaad dila\\w*|yaad rakh\\w*|shuru kar\\w*|check kar\\w*|dekhti hoon|dekh leti|dhoondh\\w*|bhejti|banati hoon|karun)\\b",
  "(?:कर|डाल|लगा|बना|लिख|भेज|हटा|रख|खोल|चला|बदल) (?:दिया|दी|देती|दूंगी|दूं|लिया|ली|लूंगी)|करूंगी|करूं|याद दिला|याद रख|शुरू कर|चेक कर"].join("|"));
const MALE = /\b(?:\w+ta|raha|gaya|thaka|hua) (?:hoon|hu|hun)\b|\b(?:karunga|dunga|doonga|bataunga|rahunga|lunga|karoonga)\b|(?:करता|रहा|सकता|गया|रहता|सुनता|देता|होता) हूं|(?:करूंगा|दूंगा|बताऊंगा|रहूंगा|लूंगा)/;
const HER = / (?:pyaa?ri|a(?:ch|c)?chh?i|rahi|gayi|gyi|chahti|thaki|अच्छी|प्यारी|रही|गई|गयी) (?:ho|हो) /; // about the user, unless they talk that way themselves
const NOTES = /\b(?:the user|small talk|markdown|hinglish|short sentences?|system prompt)\b/; // the model talking to itself
const DEVA = /[\u0904-\u0939]/;
// The reply, cleaned up for the voice. Empty when the full chat should answer instead.
function check(reply, asked) {
  let s = String(reply || "").replace(/[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}\ufe0f\u200d]/gu, "").replace(/[*_`#]+/g, "").replace(/\s*[—–]\s*/g, ", ").replace(/…|\.{3,}/g, ".").replace(/\s+/g, " ").trim();
  if (!s || s.length > 420 || new RegExp("\\b" + PASS + "\\b").test(s)) return "";
  s = s.replace(/\bkaisi ho\b/g, "kaise ho").replace(/\bKaisi ho\b/g, "Kaise ho").replace(/कैसी हो/g, "कैसे हो");
  const c = clean(s); if (HER.test(c) && !/ (?:rahi|gayi|gyi|thaki|रही|गई|गयी) (?:hoon|hu|hun|हूं) /.test(clean(asked))) return "";
  if (CLAIM.test(c) || MALE.test(c) || NOTES.test(c) || / (?:sir|boss) /.test(c)) return "";
  if (DEVA.test(s) !== DEVA.test(asked)) return "";
  return s;
}
// Which language to answer in, worked out here because the small model tends to follow the earlier lines instead.
const HINDI = any(`kaise|kaisi|kya|hai|hain|ho|hoon|main|mai|mera|meri|tum|tumhara|tumhe|bahut|bohot|aur|batao|sunao|raha|rahi|gaya|gayi|nahi|aaj|haal|shukriya|dhanyawad|namaste|namaskar|suprabhat|shubh|neend|kaafi|kuch|kuchh|theek|din|thoda|thodi`, "g");
const tongue = text => { if (DEVA.test(text)) return "Hindi, in Hindi script only"; const n = (clean(text).match(HINDI) || []).length; return n > 1 || (n && words(clean(text)).length < 4) ? "Hinglish, in English letters only" : "English only"; };
// The last few lines and the new message, as one message. history = [{ who, text }], oldest first. The time only matters for a "good morning".
const compose = (text, history, hour) => (history.length ? "Earlier lines, only for context:\n" + history.map(h => h.who + ": " + h.text).join("\n") + "\n\n" : "")
  + (/ (?:good|gm|gn|suprabhat|shubh) |सुप्रभात|शुभ|गुड/.test(clean(text)) ? "For them it's " + (hour < 4 ? "the middle of the night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night") + " now.\n" : "") + "Answer in: " + tongue(text) + "." + (plain(text) ? " This is plain small talk, so answer it yourself." : "") + "\nTheir new message: " + text;

/* ---------- the small model ---------- */
// Each message gets its own short session. One is opened ahead, so the reply doesn't wait for it to start. An open one costs nothing until used.
// o = { cmd(args) -> [exe, args], env(), dir }
function makeLight(o) {
  let spare = null, restT = 0;
  function open() {
    const c = o.cmd(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", "haiku", "--effort", "low", "--system-prompt", PROMPT,
      "--tools", "", "--disable-slash-commands", "--strict-mcp-config", "--no-session-persistence", "--setting-sources", ""]);
    if (!c) return null;
    const env = { ...o.env(), CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: "1", MAX_THINKING_TOKENS: "1024" };
    const p = spawn(c[0], c[1], { cwd: o.dir, env, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] }), s = { p, dead: false, on: null };
    let buf = ""; p.stdout.setEncoding("utf8"); p.stdin.on("error", () => {});
    p.stdout.on("data", d => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let e; try { e = JSON.parse(l); } catch { continue; } if (e.type === "result") s.on?.(e); } });
    const gone = () => { s.dead = true; if (spare === s) spare = null; s.on?.(null); };
    p.on("error", gone); p.on("close", gone);
    return s;
  }
  const shut = s => { if (!s || s.dead) return; s.on = null; try { s.p.stdin.end(); } catch {} setTimeout(() => { if (s.p.exitCode === null) try { s.p.kill(); } catch {} }, 3000).unref(); };
  function ready() { try { spare ||= open(); } catch {} clearTimeout(restT); restT = setTimeout(close, REST); restT.unref(); }
  function close() { clearTimeout(restT); const s = spare; spare = null; shut(s); }
  // done(reply, usage, raw): reply is "" when the full chat should answer. Returns a function that calls it off.
  function ask(text, asked, done) {
    let s = null, over = false, timer = 0;
    const end = (reply, usage, raw) => { if (over) return; over = true; clearTimeout(timer); shut(s); done(reply, usage, raw); };
    try { s = spare || open(); } catch {} spare = null;
    if (!s) { setImmediate(end, ""); return () => { over = true; }; }
    s.on = e => end(e && !e.is_error && (!e.subtype || e.subtype === "success") ? check(e.result, asked) : "", e?.usage, e?.result);
    timer = setTimeout(end, WAIT, "");
    s.p.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] }, parent_tool_use_id: null }) + "\n");
    return () => { if (over) return; over = true; clearTimeout(timer); shut(s); };
  }
  return { ready, close, ask };
}
module.exports = { route, plain, check, compose, tongue, makeLight, PROMPT };
