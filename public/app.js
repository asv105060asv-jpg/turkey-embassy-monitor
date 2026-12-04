const $ = id => document.getElementById(id);
let ctx, timer, active=false, running=true, seen=null, registration;
const stop=document.createElement('button'); stop.textContent='إيقاف الزمور فقط'; stop.style.cssText='display:none;background:#a61b1b;color:white;width:100%;margin-top:12px';
const banner=document.createElement('div'); banner.style.cssText='display:none;background:#a61b1b;color:white;padding:16px;border-radius:12px;margin:12px 0;font-weight:bold';
$('sound').parentElement.after(banner,stop);
function log(t){$('log').textContent=(new Date().toLocaleTimeString('ar')+' — '+t+'\n'+$('log').textContent).slice(0,6000)}
async function unlock(){ctx ||= new (window.AudioContext||window.webkitAudioContext)(); await ctx.resume()}
function pulse(){if(!active||!ctx||ctx.state!=='running')return; const t=ctx.currentTime; const o=ctx.createOscillator(),g=ctx.createGain(); o.type='triangle'; o.frequency.setValueAtTime(650,t);o.frequency.exponentialRampToValueAtTime(1550,t+.65);o.frequency.exponentialRampToValueAtTime(650,t+1.3);g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(.65,t+.06);g.gain.setValueAtTime(.65,t+1.2);g.gain.linearRampToValueAtTime(.001,t+1.35);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+1.4);}
function alarm(message){banner.textContent=message;banner.style.display='block';stop.style.display='block';if(active)return;active=true;pulse();timer=setInterval(()=>{pulse();navigator.vibrate?.([400,150,400]);},1600);navigator.vibrate?.([400,150,400]);}
stop.onclick=()=>{active=false;clearInterval(timer);navigator.vibrate?.(0);banner.style.display=stop.style.display='none';};
async function notify(message){try{if(Notification.permission==='granted'&&registration)await registration.showNotification('مراقب السفارة التركية',{body:message,icon:'/icon.svg',tag:'embassy-monitor',vibrate:[400,150,400],requireInteraction:true});}catch(e){log('تعذر إرسال الإشعار: '+e.message)}}
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready).then(r=>registration=r).catch(e=>log('تعذر إعداد الإشعارات: '+e.message));
$('notify').onclick=async()=>{try{await unlock();if(!('Notification' in window))throw Error('المتصفح لا يدعم الإشعارات');const p=await Notification.requestPermission();if(p==='granted'){registration=await navigator.serviceWorker.ready;await notify('إشعار تجريبي — تم تفعيل التنبيهات');log('تم طلب إشعار تجريبي');}else log('لم يتم السماح بالإشعارات');}catch(e){log(e.message)}};
$('sound').onclick=async()=>{try{await unlock();alarm('اختبار صفارة الطوارئ — اضغط إيقاف الزمور');log('اختبار الصفارة');}catch(e){log(e.message)}};
const fmt=v=>v?new Date(v).toLocaleString('ar'):'—';
let initialized=false,busy=false;
async function refresh(){if(busy)return;busy=true;try{const r=await fetch('/api/status',{cache:'no-store'});if(!r.ok)throw Error(r.status);const s=await r.json();running=s.running;$('running').textContent=running?'مفعّلة':'متوقفة';$('running').className=running?'pill':'pill off';$('status').textContent=s.status;$('details').textContent=s.error?s.error+' — '+s.details:s.details;$('checked').textContent=fmt(s.checkedAt);$('changedAt').textContent=fmt(s.lastChangeAt);$('toggle').textContent=running?'إيقاف المراقبة':'تشغيل المراقبة';if(initialized&&s.lastChangeAt&&s.lastChangeAt!==seen){const msg='تغيّر تقويم السفارة أو عاد للاستجابة. تحقق من المواعيد.';alarm(msg);notify(msg);log(msg);}seen=s.lastChangeAt;initialized=true;}catch(e){$('status').textContent='تعذر الاتصال بخادم المراقبة';}finally{busy=false}}
$('check').onclick=async()=>{try{await fetch('/api/check-now',{method:'POST'});await refresh()}catch(e){log(e.message)}};
$('toggle').onclick=async()=>{try{await fetch('/api/toggle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({running:!running})});await refresh()}catch(e){log(e.message)}};
refresh();setInterval(refresh,5000);
