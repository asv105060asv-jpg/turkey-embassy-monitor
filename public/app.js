const $ = id => document.getElementById(id);
let previousChanged = null;
let audioContext = null;
let isRunning = true;

function fmt(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("ar", {dateStyle:"short", timeStyle:"medium"});
}
function beep() {
  try {
    audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === "suspended") audioContext.resume();
    const now = audioContext.currentTime;
    [0, .28, .56].forEach((offset, i) => {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.type = "sawtooth";
      osc.frequency.value = i === 1 ? 880 : 660;
      gain.gain.setValueAtTime(.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(.18, now + offset + .02);
      gain.gain.exponentialRampToValueAtTime(.0001, now + offset + .18);
      osc.connect(gain); gain.connect(audioContext.destination);
      osc.start(now + offset); osc.stop(now + offset + .2);
    });
  } catch(e) { console.warn("Audio unavailable", e); }
}
async function notify(title, body) {
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(title, {body, icon:"/icon.svg", tag:"embassy-monitor"});
  }
}
function addLog(text) {
  const line = `${new Date().toLocaleTimeString("ar")} — ${text}`;
  $("log").textContent = line + "\n" + $("log").textContent;
}
async function refresh() {
  try {
    const r = await fetch("/api/status", {cache:"no-store"});
    const s = await r.json();
    isRunning = s.running;
    $("running").textContent = s.running ? "مفعّلة" : "متوقفة";
    $("running").className = s.running ? "pill" : "pill off";
    $("status").textContent = s.status;
    $("details").textContent = s.error ? `${s.error} — ${s.details}` : s.details;
    $("checked").textContent = fmt(s.checkedAt);
    $("changedAt").textContent = fmt(s.lastChangeAt);
    $("toggle").textContent = s.running ? "إيقاف المراقبة" : "تشغيل المراقبة";
    if (s.changed && s.lastChangeAt && s.lastChangeAt !== previousChanged) {
      previousChanged = s.lastChangeAt;
      beep();
      notify("تغيير في تقويم السفارة", "تغيّر محتوى صفحة المواعيد. افتح التقويم للتحقق.");
      addLog("اكتُشف تغيير في صفحة السفارة؛ تحقق يدوياً من المواعيد.");
    }
    if (s.error) addLog("تعذّر الوصول إلى الموقع: " + s.error);
  } catch(e) {
    $("status").textContent = "تعذر الاتصال بخادم المراقبة";
    $("details").textContent = e.message;
  }
}
$("notify").onclick = async () => {
  if (!("Notification" in window)) return alert("هذا المتصفح لا يدعم إشعارات الويب.");
  const p = await Notification.requestPermission();
  alert(p === "granted" ? "تم تفعيل الإشعارات." : "لم يتم السماح بالإشعارات.");
};
$("sound").onclick = () => { beep(); addLog("تم اختبار صوت الإنذار."); };
$("check").onclick = async () => {
  $("check").textContent = "جارٍ الفحص…";
  try { await fetch("/api/check-now", {method:"POST"}); await refresh(); }
  finally { $("check").textContent = "فحص الآن"; }
};
$("toggle").onclick = async () => {
  const r = await fetch("/api/toggle", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({running:!isRunning})});
  await refresh();
};
refresh();
setInterval(refresh, 5000);
