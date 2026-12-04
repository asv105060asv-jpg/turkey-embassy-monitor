const express = require("express");
const cheerio = require("cheerio");
const crypto = require("crypto");
const path = require("path");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const TARGET = "https://appointment.visafg.com/calendar/7?month=2026-12";
const INTERVAL_MS = 60 * 1000;

let state = {
  running: true,
  checkedAt: null,
  status: "لم يتم الفحص بعد",
  error: null,
  changed: false,
  likelySlots: [],
  lastChangeAt: null,
  baselineReady: false,
  pageTitle: "",
  details: "سيتم أخذ أول قراءة كخط أساس، ولن يصدر تنبيه بسببها."
};
let previousHash = null;
let previousSlotSignature = null;
let hadFailure = false;
let lastHtml = "";
let lastText = "";

function normalizeText($) {
  $("script, style, noscript, svg").remove();
  return $("body").text().replace(/\s+/g, " ").trim();
}

// Heuristic only: the appointment provider may change its page structure.
// The app also alerts on any meaningful page change so a new calendar state is not missed.
function detectPotentialSlots(html, text) {
  const $ = cheerio.load(html);
  const hits = [];
  const keywords = /(available|availability|book now|select date|choose date|available date|متاح|متاحة|احجز)/i;

  $("a, button, td, li, div, span").each((_, el) => {
    const node = $(el);
    const t = node.text().replace(/\s+/g, " ").trim();
    const cls = (node.attr("class") || "").toLowerCase();
    const aria = (node.attr("aria-label") || "").toLowerCase();
    const title = (node.attr("title") || "").toLowerCase();
    const href = node.attr("href") || "";
    const signal = keywords.test([t, cls, aria, title, href].join(" "));
    const dateLike = /(?:\d{1,2}\s+[A-Za-z]+\s+20\d{2}|20\d{2}-\d{2}-\d{2})/.test(t);
    const unavailable = /(reserved\s*0|fully booked|unavailable|disabled|ممتلئ|غير متاح)/i.test([t, cls, aria, title].join(" "));
    if (signal && !unavailable && (dateLike || href || t.length < 100)) {
      const label = t || aria || title || href;
      if (label && !hits.includes(label)) hits.push(label.slice(0, 120));
    }
  });
  return hits.slice(0, 30);
}

async function checkPage() {
  if (!state.running) return;
  try {
    const response = await fetch(TARGET, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; AppointmentChangeMonitor/1.0)",
        "Accept": "text/html,application/xhtml+xml"
      },
      redirect: "follow",
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error(`استجاب الموقع برمز HTTP ${response.status}`);
    const html = await response.text();
    const $ = cheerio.load(html);
    const title = $("title").text().trim();
    const text = normalizeText($);
    if (!text || text.length < 100) throw new Error("وصلت صفحة فارغة أو غير مكتملة.");

    const hash = crypto.createHash("sha256").update(text).digest("hex");
    const slots = detectPotentialSlots(html, text);
    const slotSignature = slots.join("|");
    const first = !state.baselineReady;
    const recovered = hadFailure;
    const changed = (!first && hash !== previousHash) || recovered;
    const slotChange = !first && slotSignature !== previousSlotSignature;
    hadFailure = false;

    state.checkedAt = new Date().toISOString();
    state.error = null;
    state.pageTitle = title;
    state.changed = changed || slotChange;
    state.likelySlots = slots;
    state.status = state.changed ? "تم اكتشاف تغيير في صفحة السفارة" : "الموقع يستجيب؛ لا يوجد تغيير مكتشف";
    state.details = first
      ? "تم حفظ القراءة الأولى كخط أساس. ستظهر التنبيهات عند حدوث تغيير لاحق."
      : state.changed
        ? "تغيّر محتوى الصفحة مقارنة بالفحص السابق. افتح الموقع للتحقق من توفر المواعيد."
        : "لم يُكتشف تغيير منذ آخر فحص.";
    if (state.changed) state.lastChangeAt = state.checkedAt;

    previousHash = hash;
    previousSlotSignature = slotSignature;
    lastHtml = html;
    lastText = text;
    state.baselineReady = true;
  } catch (err) {
    state.checkedAt = new Date().toISOString();
    state.error = err.message || "تعذر الوصول إلى الموقع";
    hadFailure = true;
    state.status = "تعذر فحص الموقع";
    state.details = "قد يكون الموقع متوقفاً أو يمنع الطلبات الآلية أو يتطلب جلسة متصفح.";
  }
}

setInterval(checkPage, INTERVAL_MS);
checkPage();

app.get("/api/status", (_req, res) => {
  res.json({
    ...state,
    target: TARGET,
    intervalSeconds: INTERVAL_MS / 1000,
    lastTextPreview: lastText.slice(0, 1200)
  });
});

app.post("/api/check-now", async (_req, res) => {
  await checkPage();
  res.json(state);
});

app.post("/api/toggle", (req, res) => {
  state.running = Boolean(req.body.running);
  state.status = state.running ? "المراقبة مفعّلة" : "المراقبة متوقفة";
  if (state.running) checkPage();
  res.json(state);
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Monitor running on port ${port}`)); 
async function sendTelegram(message) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    console.log("Telegram settings missing");
    return;
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: message
        }),
        signal: AbortSignal.timeout(15000)
      }
    );

    const result = await response.json();
    console.log("Telegram:", result.ok ? "Sent" : "Failed " + result.error_code);
  } catch {
    console.log("Telegram connection failed");
  }
}

sendTelegram(
  "✅ تم تشغيل مراقب مواعيد السفارة التركية بنجاح"
);

let telegramLastChange = state.lastChangeAt;

setInterval(() => {
  if (
    state.lastChangeAt &&
    state.lastChangeAt !== telegramLastChange
  ) {
    telegramLastChange = state.lastChangeAt;

    sendTelegram(
      "🚨 تنبيه عاجل 🚨\n" +
      "تم اكتشاف تغيير في صفحة مواعيد السفارة التركية.\n" +
      "تحقق من توفر المواعيد الآن:\n" +
      TARGET
    );
  }
}, 1000);

