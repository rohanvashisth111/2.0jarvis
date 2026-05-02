/* ─── JARVIS — AI-Powered Voice Engine (Claude API) ─── */

// ================= DOM =================
const chat           = document.getElementById("chat");
const statusDot      = document.getElementById("statusDot");
const statusText     = document.getElementById("statusText");
const clockEl        = document.getElementById("clock");
const orb            = document.getElementById("orb");
const waveform       = document.getElementById("waveform");
const transcriptBox  = document.getElementById("transcriptBox");
const transcriptText = document.getElementById("transcriptText");

// ================= CLOCK =================
function updateClock() {
  const now = new Date();
  clockEl.textContent =
    String(now.getHours()).padStart(2,"0") + ":" +
    String(now.getMinutes()).padStart(2,"0") + ":" +
    String(now.getSeconds()).padStart(2,"0");
}
updateClock();
setInterval(updateClock, 1000);

// ================= DEVICE =================
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

// ================= STATE =================
let isListening   = false;
let isSpeaking    = false;
let recognition   = null;
let sessionActive = false;
let finalBuffer   = "";
let commitTimer   = null;

// ================= UI =================
function setStatus(mode) {
  statusDot.className     = "status-dot";
  statusText.className    = "status-text";
  orb.className           = "orb";
  waveform.className      = "waveform";
  transcriptBox.className = "transcript-box";

  if (mode === "listening") {
    statusDot.classList.add("active");
    statusText.classList.add("active");
    statusText.textContent = "LISTENING";
    orb.classList.add("listening");
    waveform.classList.add("active");
    transcriptBox.classList.add("active");
  } else if (mode === "speaking") {
    statusDot.classList.add("speaking");
    statusText.classList.add("speaking");
    statusText.textContent = "SPEAKING";
    orb.classList.add("speaking");
  } else if (mode === "thinking") {
    statusText.textContent = "THINKING...";
    orb.classList.add("speaking");
  } else {
    statusText.textContent     = "TAP ORB TO START";
    transcriptText.textContent = "—";
  }
}

function addMessage(text, type) {
  const time = new Date().toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" });
  const div    = document.createElement("div");
  div.className = "msg " + type;
  const avatar = document.createElement("div");
  avatar.className   = "msg-avatar";
  avatar.textContent = type === "user" ? "YOU" : "AI";
  const wrap   = document.createElement("div");
  wrap.className = "msg-wrap";
  const bubble = document.createElement("div");
  bubble.className   = "msg-bubble";
  bubble.textContent = text;
  const ts = document.createElement("div");
  ts.className   = "msg-time";
  ts.textContent = time;
  wrap.appendChild(bubble);
  wrap.appendChild(ts);
  div.appendChild(avatar);
  div.appendChild(wrap);
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
}

// ================= SPEECH SYNTHESIS =================
const synth = window.speechSynthesis;

function getVoice() {
  const voices = synth.getVoices();
  return voices.find(v => v.lang === "en-US" && /google/i.test(v.name))
      || voices.find(v => v.lang === "en-US")
      || voices.find(v => v.lang.startsWith("en"))
      || null;
}
if (speechSynthesis.onvoiceschanged !== undefined) speechSynthesis.onvoiceschanged = getVoice;

function speak(text) {
  synth.cancel();
  addMessage(text, "bot");
  setStatus("speaking");
  isSpeaking = true;

  const utter = new SpeechSynthesisUtterance(text);
  const voice = getVoice();
  if (voice) utter.voice = voice;
  utter.rate  = 1.05;
  utter.pitch = 1;

  const done = () => {
    isSpeaking = false;
    if (isListening) setTimeout(() => startSession(), isMobile ? 700 : 250);
  };
  utter.onend   = done;
  utter.onerror = done;

  // Safety: mobile onend sometimes never fires
  setTimeout(() => { if (isSpeaking) done(); }, text.length * 70 + 1200);
  synth.speak(utter);
}

// ================= NAVIGATION =================
function navigate(url) {
  stopSession();
  isListening = false;
  setTimeout(() => { window.location.href = url; }, 350);
}

// ================= COMMIT LOGIC =================
function scheduleCommit(text) {
  clearTimeout(commitTimer);
  commitTimer = setTimeout(() => {
    if (text.trim() && !isSpeaking) {
      const cmd = text.trim();
      finalBuffer = "";
      stopSession();
      processCommand(cmd);
    }
  }, isMobile ? 600 : 900);
}

function clearBuffer() {
  finalBuffer = "";
  clearTimeout(commitTimer);
  commitTimer = null;
}

// ================= RECOGNITION =================
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

function buildRecognition() {
  if (!SR) return null;
  const r = new SR();
  r.continuous      = !isMobile;
  r.interimResults  = true;
  r.lang            = "en-US";
  r.maxAlternatives = 3;

  r.onstart = () => {
    sessionActive = true;
    setStatus("listening");
    transcriptText.textContent = "—";
  };

  r.onresult = (event) => {
    let interim = "";
    let final   = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const text = pickBest(event.results[i]);
      if (event.results[i].isFinal) final += text + " ";
      else interim = text;
    }
    if (final) {
      finalBuffer += final;
      transcriptText.textContent = finalBuffer.trim();
      scheduleCommit(finalBuffer.trim());
    } else if (interim) {
      transcriptText.textContent = (finalBuffer + interim).trim();
      scheduleCommit((finalBuffer + interim).trim());
    }
  };

  r.onspeechend = () => {
    clearTimeout(commitTimer);
    const text = finalBuffer.trim();
    if (text && !isSpeaking) {
      finalBuffer = "";
      stopSession();
      processCommand(text);
    }
  };

  r.onerror = (e) => {
    sessionActive = false;
    if (["no-speech","aborted"].includes(e.error)) {
      if (isListening && !isSpeaking) setTimeout(() => startSession(), 400);
      return;
    }
    if (e.error === "not-allowed") {
      isListening = false;
      addMessage("Mic blocked. Allow microphone in browser settings then refresh.", "bot");
      setStatus("standby");
      return;
    }
    if (isListening && !isSpeaking) setTimeout(() => startSession(), 1000);
  };

  r.onend = () => {
    sessionActive = false;
    if (isListening && !isSpeaking) setTimeout(() => startSession(), 300);
  };

  return r;
}

function startSession() {
  if (!isListening || isSpeaking || sessionActive) return;
  clearBuffer();
  recognition = buildRecognition();
  if (!recognition) return;
  try { recognition.start(); }
  catch (e) { sessionActive = false; setTimeout(() => startSession(), 500); }
}

function stopSession() {
  clearBuffer();
  sessionActive = false;
  if (recognition) {
    try { recognition.abort(); } catch (_) {}
    recognition = null;
  }
}

function pickBest(result) {
  const alts = Array.from({length: result.length}, (_, i) =>
    result[i].transcript.toLowerCase().trim()
  );
  const kw = ["open","launch","search","find","go","play","what","tell","weather","joke","help","bye","hi","hello","time","date","day","calculate"];
  for (const alt of alts) {
    if (kw.some(k => alt.includes(k))) return alt;
  }
  return alts[0] || "";
}

// ================= SITE MAP =================
const SITE_MAP = {
  youtube:"https://youtube.com","you tube":"https://youtube.com",
  instagram:"https://instagram.com",insta:"https://instagram.com",
  facebook:"https://facebook.com",fb:"https://facebook.com",
  twitter:"https://twitter.com",
  tiktok:"https://tiktok.com","tik tok":"https://tiktok.com",
  snapchat:"https://snapchat.com",snap:"https://snapchat.com",
  linkedin:"https://linkedin.com",pinterest:"https://pinterest.com",
  reddit:"https://reddit.com",discord:"https://discord.com",
  telegram:"https://web.telegram.org",whatsapp:"https://web.whatsapp.com",
  threads:"https://threads.net",
  google:"https://google.com",bing:"https://bing.com",
  gmail:"https://mail.google.com",
  drive:"https://drive.google.com","google drive":"https://drive.google.com",
  docs:"https://docs.google.com","google docs":"https://docs.google.com",
  sheets:"https://sheets.google.com",calendar:"https://calendar.google.com",
  notion:"https://notion.so",slack:"https://slack.com",
  figma:"https://figma.com",github:"https://github.com",
  amazon:"https://amazon.in",flipkart:"https://flipkart.com",
  myntra:"https://myntra.com",meesho:"https://meesho.com",
  nykaa:"https://nykaa.com",ebay:"https://ebay.com",
  etsy:"https://etsy.com",ajio:"https://ajio.com",
  netflix:"https://netflix.com",spotify:"https://open.spotify.com",
  prime:"https://primevideo.com","prime video":"https://primevideo.com",
  hotstar:"https://hotstar.com",
  "disney plus":"https://disneyplus.com",disneyplus:"https://disneyplus.com",
  twitch:"https://twitch.tv",
  bbc:"https://bbc.com",cnn:"https://cnn.com",ndtv:"https://ndtv.com",
  "times of india":"https://timesofindia.com",toi:"https://timesofindia.com",
  "the hindu":"https://thehindu.com",
  maps:"https://maps.google.com","google maps":"https://maps.google.com",
  makemytrip:"https://makemytrip.com",irctc:"https://irctc.co.in",
  paytm:"https://paytm.com",phonepe:"https://phonepe.com",
  gpay:"https://pay.google.com","google pay":"https://pay.google.com",
  claude:"https://claude.ai",chatgpt:"https://chat.openai.com",
  openai:"https://openai.com",perplexity:"https://perplexity.ai",
};

function resolveUrl(siteName) {
  const key = siteName.trim().toLowerCase().replace(/[^\w\s]/g,"").trim();
  if (SITE_MAP[key]) return { url: SITE_MAP[key], name: key };
  for (const [alias, url] of Object.entries(SITE_MAP)) {
    const a = alias.replace(/[^\w\s]/g,"");
    if (key.includes(a) || a.includes(key)) return { url, name: alias };
  }
  return { url: `https://www.${key.replace(/\s+/g,"")}.com`, name: siteName };
}

// ================= CLAUDE AI BRAIN =================
// The SYSTEM PROMPT tells Claude exactly what JSON to return
const SYSTEM_PROMPT = `You are JARVIS, a voice assistant. The user speaks a command and you must understand it — regardless of accent, phrasing, or grammar errors — and return ONLY a JSON object. No explanation, no markdown, no extra text. Just raw JSON.

Possible intents and their JSON format:

1. Open a website:
{"intent":"open","site":"youtube","reply":"Opening YouTube"}

2. Search the web:
{"intent":"search","query":"cricket score","reply":"Searching for cricket score"}

3. Tell the time:
{"intent":"time","reply":"It's 3:45 PM"}  ← fill in real current time

4. Tell the date:
{"intent":"date","reply":"Today is Saturday, May 2nd 2026"}  ← fill in real date

5. Tell the day:
{"intent":"day","reply":"Today is Saturday"}

6. Calculate math:
{"intent":"calc","expression":"45+55","result":100,"reply":"That equals 100"}

7. Check weather:
{"intent":"weather","location":"Delhi","reply":"Checking weather for Delhi"}

8. Tell a joke:
{"intent":"joke","reply":"Why don't scientists trust atoms? Because they make up everything."}

9. Greet:
{"intent":"greet","reply":"Hello! How can I help you?"}

10. Help:
{"intent":"help","reply":"You can say: open YouTube, search for something, what time is it, weather in Delhi, calculate 5 plus 3, or tell me a joke."}

11. Stop/exit:
{"intent":"bye","reply":"Goodbye!"}

12. General question (answer it conversationally in 1-2 sentences):
{"intent":"answer","reply":"The Eiffel Tower is 330 metres tall."}

13. Unknown:
{"intent":"unknown","reply":"I didn't catch that. Try: open YouTube, or search for something."}

Rules:
- "open jio" → open jio.com
- "you tube" / "utube" / accent variants → youtube
- For math, calculate the result yourself and put it in reply
- For time/date, use the current date: Saturday May 2 2026, time is approximate
- Always respond with ONLY the JSON object, nothing else`;

async function askClaude(userText) {
  setStatus("thinking");

  const response = await fetch("/api/claude", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001", // fastest - lowest latency for voice
      max_tokens: 200,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userText }]
    })
  });

  if (!response.ok) throw new Error("API error " + response.status);
  const data = await response.json();
  const raw = data.content.map(b => b.text || "").join("").trim();

  // Strip markdown fences if model adds them
  const clean = raw.replace(/```json|```/gi,"").trim();
  return JSON.parse(clean);
}

// ================= EXECUTE INTENT =================
function executeIntent(intent) {
  const reply = intent.reply || "Done.";

  switch (intent.intent) {

    case "open": {
      const { url, name } = resolveUrl(intent.site || "google");
      speak(`Opening ${name}`);
      navigate(url);
      break;
    }

    case "search": {
      const q = intent.query || "";
      speak(reply);
      navigate(`https://www.google.com/search?q=${encodeURIComponent(q)}`);
      break;
    }

    case "weather": {
      const loc = intent.location || "";
      speak(reply);
      navigate(`https://www.google.com/search?q=weather+${encodeURIComponent(loc)}`);
      break;
    }

    case "time":
    case "date":
    case "day":
    case "calc":
    case "joke":
    case "greet":
    case "help":
    case "answer":
    case "unknown":
      speak(reply);
      break;

    case "bye":
      speak(reply);
      isListening = false;
      stopSession();
      setTimeout(() => setStatus("standby"), 1500);
      break;

    default:
      speak(reply || "I'm not sure how to help with that.");
  }
}

// ================= PROCESS =================
async function processCommand(text) {
  if (!text.trim()) return;
  addMessage(text, "user");

  try {
    const intent = await askClaude(text);
    executeIntent(intent);
  } catch (err) {
    console.error("Claude API error:", err);
    // Fallback: at least try to be helpful
    speak("I had trouble understanding that. Please try again.");
    if (isListening) setTimeout(() => startSession(), 1500);
  }
}

// ================= ORB =================
orb.addEventListener("click", () => {
  if (!SR) {
    addMessage("Voice not supported. Use Chrome on Android or Safari on iOS.", "bot");
    return;
  }

  if (isListening) {
    isListening = false;
    stopSession();
    synth.cancel();
    isSpeaking = false;
    setStatus("standby");
  } else {
    isListening = true;
    startSession(); // start mic immediately on tap gesture
    setTimeout(() => speak("Listening. What can I do for you?"), 150);
  }
});

// ================= VISIBILITY =================
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopSession();
  else if (isListening && !isSpeaking) setTimeout(() => startSession(), 600);
});
