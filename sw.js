self.addEventListener('fetch',e=>{if(e.request.url.includes('egyptian-drugs.json'))e.stopImmediatePropagation()});
;(()=>{const f=self.fetch.bind(self);self.fetch=(u,i)=>{try{if(String(u).includes('remaco-tech.ahmadelnahel98.workers.dev')&&i&&i.body){const b=JSON.parse(i.body);if(b.contents&&!b.agent&&!b.systemInstruction){b.systemInstruction={parts:[{text:'أسلوب الكلام: عامية فصحى خفيفة، أي كلام يومي بسيط وقريب من الفصحى يفهمه أي عربي، وليس فصحى رسمية ولا عامية مغرقة في المحلية. يلغي هذا أي تعليمات أخرى عن اللهجة.'}]};i={...i,body:JSON.stringify(b)}}}}catch(e){}return f(u,i)}})();
/* NABD FIT — Service Worker v12 (حدّ الردود بعد «شوية وراجعلك»: رد واحد ثم تحويل للتطبيق ثم صمت حتى فتح التطبيق)
   NABD FIT — Service Worker v11
   - كاش للتطبيق (يعمل بدون نت)
   - الرد على سينباي من الإشعار نفسه (نص أو إملاء الكيبورد) دون فتح التطبيق
   - أي معلومة تُحفظ في طابور (senpai-pending) وتُكتب في السجل أول ما يُفتح التطبيق
   - سينباي يعلّق على الرد ويسأل سؤالاً يكمل به الحوار
*/
const CACHE_NAME = 'nabd-fit-v43';
const KEEP_CACHES = [CACHE_NAME, 'nv-drugdb', 'senpai-ctx', 'senpai-pending'];
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './nabd-fit-192.png',
  './nabd-fit-512.png'
];

const SENPAI_WORKER = 'https://remaco-tech.ahmadelnahel98.workers.dev/';
const SENPAI_MODEL = 'gemini-3.5-flash-lite';
const SENPAI_ICON = './nabd-fit-192.png';
const SENPAI_TAG = 'senpai-persistent-bar';
const SENPAI_TITLE = 'سينباي 💬 | نبض فيت';
const QUIET_FROM = 23; // لا إشعارات تلقائية من 11م
const QUIET_TO = 7;    // حتى 7ص (الردود اليدوية تعمل دائماً)
const PULSE_GAP_MS = 55 * 60 * 1000; // نبضة كل ساعة تقريباً
const PULSE_USE_AI = false; // false: رسائل النبضة من بنك الرسائل حسب حالة المريض (بدون توليد). true: العودة للتوليد بالذكاء الاصطناعي

let SW_LIMIT = null;   // null | 'once' | 'redirect' | 'silent' — حالة الحوار بعد وعد «شوية وراجعلك»
const SW_REDIRECT_TEXT = 'لو عندك كلام أو سؤال مهم، تقدر تكمّل معايا جوا التطبيق 🤍';

const SENPAI_ACTIONS = [
  { action: 'reply-senpai', type: 'text', title: '🎤 رد على سينباي', placeholder: 'اكتب أو اضغط الميكروفون في الكيبورد واحكي…' },
  { action: 'voice-now', title: '🎙️ أمر صوتي' }
];

const ALLOWED_ACTIONS = [
  'record_glucose', 'record_bp', 'record_weight', 'record_waist', 'record_neck', 'record_hip',
  'record_symptom', 'record_drop', 'record_meal_note', 'record_workout', 'record_note', 'set_meal_time'
];
const ROUTES = ['Home', 'Meals', 'Supplements', 'Clinic', 'Logs', 'Support'];

/* ---------- تخزين مساعد ---------- */
async function senpaiReadJSON(cacheName, key, fallback) {
  try {
    const r = await (await caches.open(cacheName)).match(key);
    return r ? await r.json() : fallback;
  } catch (e) { return fallback; }
}
async function senpaiWriteJSON(cacheName, key, value) {
  try {
    const c = await caches.open(cacheName);
    await c.put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }));
  } catch (e) {}
}
async function queuePending(item) {
  const list = await senpaiReadJSON('senpai-pending', '/__pending', []);
  const arr = Array.isArray(list) ? list : [];
  arr.push(item);
  await senpaiWriteJSON('senpai-pending', '/__pending', arr.slice(-50));
}

/* ---------- ذاكرة الحوار (آخر رسائل بين سينباي والعميل) ---------- */
async function pushConvo(role, text) {
  const list = await senpaiReadJSON('senpai-ctx', '/__convo', []);
  const arr = Array.isArray(list) ? list : [];
  arr.push({ role, text: String(text || '').slice(0, 300), ts: Date.now() });
  await senpaiWriteJSON('senpai-ctx', '/__convo', arr.slice(-8));
}
function convoBlock(list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => Date.now() - (x.ts || 0) < 6 * 3600 * 1000)
    .slice(-6)
    .map((x) => (x.role === 'user' ? 'العميل: ' : 'سينباي: ') + x.text)
    .join('\n');
}

/* ---------- دورة الحياة والكاش ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // allSettled: غياب ملف واحد (مثل أيقونة 512) لا يُفشل التثبيت
    await Promise.allSettled(ASSETS.map((a) => cache.add(a)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !KEEP_CACHES.includes(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // لا نتدخل في طلبات سينباي/الخارج

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const c = await caches.open(CACHE_NAME);
        c.put('./index.html', fresh.clone()).catch(() => {});
        return fresh;
      } catch (e) {
        return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req);
    const network = fetch(req).then(async (res) => {
      if (res && res.ok) (await caches.open(CACHE_NAME)).put(req, res.clone()).catch(() => {});
      return res;
    }).catch(() => null);
    return cached || (await network) || Response.error();
  })());
});

/* ---------- أدوات النص ---------- */
const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
function norm(s) {
  return String(s || '')
    .replace(/[٠-٩]/g, (d) => AR_DIGITS[d])
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/\s+/g, '').toLowerCase();
}
function cleanJSON(t) {
  return String(t || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

/* ---------- الاتصال بسينباي ---------- */
async function askSenpai(prompt, maxTokens, temp) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const res = await fetch(SENPAI_WORKER, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctl.signal,
      body: JSON.stringify({
        model: SENPAI_MODEL,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: typeof temp === 'number' ? temp : 0.35, topP: 0.9, maxOutputTokens: maxTokens || 500, responseMimeType: 'application/json' }
      })
    });
    if (!res.ok) return null;
    const d = await res.json();
    const txt = (d?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    try { return JSON.parse(cleanJSON(txt)); } catch (_) { const m = String(txt).match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; }
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function ctxBlock(ctx) {
  const now = new Date();
  return JSON.stringify({
    nowLocal: now.toLocaleString('ar-EG'),
    goal: ctx.track || '',
    goalKey: ctx.goalKey || '',
    mealSchedule: ctx.mealSchedule || null,
    mealsLoggedToday: ctx.todayMeals ?? null,
    loggedTodayTypes: ctx.todayKinds || [],
    glucoseLoggedToday: !!ctx.glucoseToday,
    bpLoggedToday: !!ctx.bpToday,
    recentNotes: (ctx.behaviors || []).slice(-5).map((b) => b.text)
  });
}

function buildReplyPrompt(text, ctx, convo, engaged) {
  const talk = convoBlock(convo);
  const wrap = engaged ? '\n[تعليمات الجلسة — أولوية قصوى لهذا الرد]: العميل في قمة اندماجه معك الآن. أجب بإيجاز ثم اختم بخاتمة احترافية جذابة بصياغتك (جديدة في كل مرة) تخبره فيها بخفة ظل أنك ستتركه يكمل يومه وترجع له بعد قليل بسؤال مهم (مثل «شوية وراجعلك») كي يبقى متعلقاً بك ولا يمل. اجعل question فارغاً في هذا الرد ولا تذكر هذه التعليمات.' : '';
  return `أنت سينباي، مدرب تغذية ودود وخفيف الدم داخل تطبيق نبض فيت، وبتكلم بعامية فصحى خفيفة وبسيطة. العميل بيرد عليك من الإشعار وهو برّه التطبيق، فاعتبر كلامه ردّاً على آخر رسالة منك. دقة الكلام أهم من الإسهاب: كل جملة لازم تحمل معلومة أو فكرة محددة مرتبطة بكلامه، وممنوع العبارات العامة والمجاملات الفارغة والحشو، ولا تخترع أرقاماً أو وقائع، ولو مش متأكد اسأل سؤالاً محدداً.
مهمتك:
1) علّق على رسالته في جملة أو جملتين بدفء ومناغشة لطيفة وتشجيع. لا تشخّص ولا تعد بنتائج ولا تذكر رقماً لم يقله أو لم يرد في السياق. لا تذكر أبداً أنك سجّلت أو حفظت أي شيء. لا تذكر وزنه ولا أي رقم صحي إلا لو ورد في رسالته، ونوّع افتتاحيتك ولا تكرر صياغة أو خاتمة وردت في «آخر كلام بينكما».
2) تركيزك الأهم جمع المعلومات: اختم بسؤال واحد قصير يكمّل الحوار ويجيب منه معلومة مهمة ناقصة (حسب loggedTodayTypes وglucoseLoggedToday وbpLoggedToday: وجبات، سكر/ضغط، مية، أعراض، أدوية، نشاط، نوم، مزاج). لا تكرر سؤالاً سبق.
أعد JSON صالحاً فقط بهذا الشكل: {"reply":"","question":"","route":""}
route (اختياري) واحد من Home|Meals|Supplements|Clinic|Logs|Support لو محتاج يفتح شاشة لإكمال تسجيل مفصّل، وإلا اتركه فارغاً.
آخر كلام بينكما:
${talk || '(لا يوجد)'}
سياق العميل: ${ctxBlock(ctx)}
رسالة العميل الجديدة: """${text}"""${wrap}`;
}

/* استخراج المعلومات: تمريرة ذكاء اصطناعي مستقلة، دقيقة، تعيد صياغة كل معلومة (لا تنقل كلام العميل حرفياً) */
function buildExtractPrompt(text, ctx, convo) {
  const talk = convoBlock(convo);
  return `أنت محلل بيانات صحية دقيق لتطبيق تغذية، ومهمتك استخراج المعلومات من رسالة العميل الجديدة فقط ليراها الأخصائي في سجله.
استخرج الحقائق الصريحة عن حالته الآن أو عما حدث فعلاً: أكل أو شرب فعلي، عرض صحي، نوم، ماء، نشاط أو تمرين، دواء أو مكمل أخذه، قراءة سكر أو ضغط، قياس جسدي (وزن/خصر/رقبة/حوض)، موعد وجبة.
لا تستخرج أبداً: الطلبات والأوامر (مثل «عايز أحدّث الأرقام»)، الأسئلة، المجاملات، النوايا والخطط المستقبلية، الانزعاج من الرسائل أو طلب عدم الإزعاج، ردود «تمام/هههه»، تعليقات سينباي، أو أي شيء لم يقله العميل صراحةً. إن لم توجد حقيقة واضحة فأعد facts فارغة.
حقل note: أعد صياغة الحقيقة بجملة عامية فصحى خفيفة موجزة ودقيقة ومحايدة بصيغة الغائب (أمثلة: «تناول العميل وجبة فول في الإفطار»، «يشكو من صداع منذ الصباح»، «نام حوالي خمس ساعات ليلة أمس»)، بحد أقصى 140 حرفاً. ممنوع نقل كلام العميل حرفياً أو بالعامية أو بضمير المتكلم، وممنوع إضافة معلومة غير مذكورة.
حقل evidence: اقتباس حرفي قصير من رسالة العميل يُستخدم للتحقق فقط ولا يُعرض.
importance: "high" للأعراض والهبوط والدوخة والأدوية والمكملات والقراءات غير الطبيعية، "medium" للأكل والشرب والنشاط والنوم والماء. لا تُدرج ما أهميته منخفضة.
أعد JSON صالحاً فقط: {"facts":[{"type":"","evidence":"","confidence":0.0,"importance":"medium","data":{}}]}
الأنواع وحقول data: record_glucose{value,timing} | record_bp{systolic,diastolic} | record_weight{value} | record_waist{value} | record_neck{value} | record_hip{value} | record_symptom{note,category} | record_drop{note} | record_meal_note{note,category:"أكل|شرب"} | record_workout{note,minutes} | record_note{note,category} | set_meal_time{slot:1-3,time:"HH:MM"}.
آخر كلام بينكما (للفهم فقط):
${talk || '(لا يوجد)'}
سياق العميل: ${ctxBlock(ctx)}
رسالة العميل الجديدة: """${text}"""`;
}

async function addRetry(text) {
  const l = await senpaiReadJSON('senpai-ctx', '/__retry', []);
  const arr = Array.isArray(l) ? l : [];
  arr.push({ text: String(text || '').slice(0, 600), ts: Date.now() });
  await senpaiWriteJSON('senpai-ctx', '/__retry', arr.slice(-10));
}
async function processRetries(ctx) {
  const l = await senpaiReadJSON('senpai-ctx', '/__retry', []);
  if (!Array.isArray(l) || !l.length) return;
  const keep = []; let did = false;
  for (const it of l.slice(0, 3)) {
    if (Date.now() - (it.ts || 0) > 24 * 3600 * 1000) continue;
    const ex = await askSenpai(buildExtractPrompt(it.text, ctx, []), 700, 0.1);
    if (!ex) { keep.push(it); continue; }
    const acts = sanitizeActions(it.text, ex.facts).filter((a) => !MEAS_TYPES.includes(a.type));
    if (acts.length) { await queuePending({ id: 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), ts: it.ts, text: it.text, reply: '', question: '', actions: acts }); did = true; }
  }
  await senpaiWriteJSON('senpai-ctx', '/__retry', keep.concat(l.slice(3)));
  if (did) await notifyClients({ type: 'SENPAI_PENDING_READY' });
}

const NOTE_TYPES = ['record_symptom', 'record_drop', 'record_meal_note', 'record_workout', 'record_note'];
function sanitizeActions(text, actions) {
  const nt = norm(text);
  return (Array.isArray(actions) ? actions : []).filter((a) => {
    if (!a || !ALLOWED_ACTIONS.includes(a.type) || !a.data || typeof a.data !== 'object') return false;
    if (Number(a.confidence) < 0.72) return false;
    const q = norm(a.source_quote || a.evidence);
    if (!(q.length >= 2 && nt.includes(q))) return false;
    if (NOTE_TYPES.includes(a.type)) { const nn = norm(a.data.note); if (nn.length < 6 || nt.includes(nn) || nn.includes(nt)) return false; }   // ملاحظة منسوخة من كلام العميل = مرفوضة
    return true;
  }).map((a) => ({ ...a, importance: ['high', 'medium', 'low'].includes(a.importance) ? a.importance : 'medium' }))
    .filter((a) => a.importance !== 'low')
    .slice(0, 6);
}

const ACTION_LABELS = {
  record_glucose: (d) => `قراءة السكر ${d.value}`,
  record_bp: (d) => `الضغط ${d.systolic}/${d.diastolic}`,
  record_weight: (d) => `الوزن ${d.value} كجم (محتاج تأكيدك جوّه التطبيق)`,
  record_waist: (d) => `محيط الخصر ${d.value} سم (محتاج تأكيدك جوّه التطبيق)`,
  record_neck: (d) => `محيط الرقبة ${d.value} سم (محتاج تأكيدك جوّه التطبيق)`,
  record_hip: (d) => `محيط الحوض ${d.value} سم (محتاج تأكيدك جوّه التطبيق)`,
  record_symptom: () => 'العرض الصحي',
  record_drop: () => 'حدث هبوط/دوخة',
  record_meal_note: () => 'الأكل/الشرب',
  record_workout: () => 'التمرين',
  record_note: () => 'ملاحظتك',
  set_meal_time: (d) => `ميعاد الوجبة ${d.slot} ← ${d.time}`
};

/* ---------- عرض الإشعار ---------- */
async function showSenpai(body, opts) {
  opts = opts || {};
  if (SW_LIMIT === 'redirect') { body = SW_REDIRECT_TEXT; opts = {}; }
  else if (SW_LIMIT === 'silent') return;
  else {
    try { const mm = await senpaiReadJSON('senpai-ctx', '/__meta', {}); if (mm && mm.silent) return; } catch (e) {}   // صمت حتى يفتح العميل التطبيق
  }
  const actions = SENPAI_ACTIONS.map((a) => ({ ...a }));
  if (opts.placeholder) actions[0].placeholder = opts.placeholder;
  if (opts.route && ROUTES.includes(opts.route)) {
    actions[1] = { action: 'open-route', title: '🚀 افتح القسم' };
  } else if (opts.open) {
    actions[1] = { action: 'open-route', title: '🚀 افتح الآن' };
  }
  await self.registration.showNotification(opts.title || SENPAI_TITLE, {
    body,
    icon: SENPAI_ICON,
    badge: SENPAI_ICON,
    dir: 'rtl',
    lang: 'ar',
    vibrate: [120, 60, 120],
    tag: SENPAI_TAG,
    renotify: true,
    requireInteraction: false,
    data: { route: opts.route || '', open: opts.open || '' },
    actions
  });
  try { await pushConvo('senpai', body); } catch (e) {}
}

async function notifyClients(msg) {
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  list.forEach((c) => { try { c.postMessage(msg); } catch (e) {} });
  return list;
}

async function openApp(search, msg) {
  const base = new URL('./', self.registration.scope).href;
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of list) {
    if (c.url.startsWith(base)) {
      try { await c.focus(); } catch (e) {}
      if (msg) { try { c.postMessage(msg); } catch (e) {} }
      return;
    }
  }
  return self.clients.openWindow(base + (search || ''));
}

/* ---------- رد العميل من الإشعار ---------- */
const SN_VERBS=new Set(['عايز','عاوز','عايزه','اريد','ابغي','ابي','نفسي','محتاج','سجل','اسجل','سجلي','سجللي','تسجيل','اضيف','ضيف','ضيفلي','اضف','افتح','فتح','افتحلي','وريني','دخلني','روحني','حدث','احدث','تحديث']);
const SN_REC=new Set(['سجل','اسجل','سجلي','سجللي','تسجيل','اضيف','ضيف','ضيفلي','اضف','افتح','فتح','افتحلي','وريني','دخلني','روحني','حدث','احدث','تحديث']);
const SN_OPENV=new Set(['افتح','فتح','افتحلي','وريني','دخلني','روحني']);
const SN_STOP=new Set(['ازاي','كيف','ليه','لماذا','هل','مش','لا','ما','بدون','مفيش','امتي','مين']);
const SN_INT=[
 {k:'note',w:['ملاحظه','ملاحظات','ملاحظتي']},
 {k:'symptom',w:['عرض','اعراض']},
 {k:'medication',w:['دواء','ادويه','دوايا']},
 {k:'drop',w:['هبوط','دوخه','دوخات']},
 {k:'dayplan',n:['خطط','اخطط','تخطيط']},
 {k:'meal',w:['وجبه','وجبتي','وجبات','اكلي']},
 {k:'workout',w:['نشاط','نشاطي','تمرين','تمرينه','تمريني','تمارين','رياضه'],b:['اتمرن']},
 {k:'drink',w:['مشروب','مشروبات','مشروبي','شاي','قهوه','عصير','زنجبيل','ينسون','كركديه','حلبه','قرفه'],b:['اشرب']},
 {k:'measures',w:['وزن','وزني','خصر','قياس','قياسات','قياساتي','محيط']},
 {k:'glucose',w:['سكر','ضغط','قراءه']},
 {k:'labs',w:['تحاليل','تحليل','مختبر','معمل']},
 {k:'supplements',w:['مكملات','مكمل','فيتامينات']},
 {k:'grocery',w:['مشتريات','بقاله']},
 {k:'session',w:['سيشن','session','سؤال','استشاره']},
 {k:'goal',w:['هدف'],o:1},
 {k:'calorie',w:['خطه','خطتي']},
 {k:'craving',w:['بروتوكول','جرس']},
 {k:'home',w:['رئيسيه','هوم'],o:1},{k:'clinic',w:['عياده'],o:1},{k:'logs',w:['سجل','سجلي'],o:1},{k:'support',w:['دعم'],o:1}
];
const SN_LABEL={drop:'نافذة تسجيل الهبوط',note:'نافذة الملاحظة',symptom:'نافذة العرض الصحي',medication:'نافذة الدواء',dayplan:'تخطيط وجبات اليوم',meal:'تسجيل الوجبة',workout:'كارت النشاط',drink:'قايمة المشروبات',measures:'قياساتي (الوزن والخصر)',glucose:'تسجيل السكر والضغط',labs:'التحاليل الطبية',supplements:'دليل المكملات',grocery:'قائمة المشتريات',session:'سؤال الـ Session',goal:'قائمة الهدف',calorie:'تحديث الخطة العلاجية',craving:'بروتوكول الجوع قبل الجرس',home:'الرئيسية',clinic:'المتابعة',logs:'السجل',support:'الدعم الفني'};
function snTokens(t){return String(t||'').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\u0621-\u064Aa-z\s]/g,' ').split(/\s+/).filter(Boolean).map(x=>x.length>3&&x.startsWith('ال')?x.slice(2):x);}
function snDetectIntent(t){
 t=String(t||'');if(/[0-9\u0660-\u0669]/.test(t))return '';
 const w=snTokens(t);
 if(!w.length||w.length>8||w.some(x=>SN_STOP.has(x)))return '';
 const hasV=w.some(x=>SN_VERBS.has(x)),hasR=w.some(x=>SN_REC.has(x)),hasO=w.some(x=>SN_OPENV.has(x));
 for(const e of SN_INT){
  if(e.n&&w.some(x=>e.n.includes(x)))return e.k;
  if(!hasV)continue;
  if(e.b&&w.some(x=>e.b.includes(x)))return e.k;
  if(e.w&&(e.o?hasO:hasR)&&w.some(x=>e.w.includes(x)))return e.k;
 }
 return '';
}
const SN_DROPW=['هبوط','هبطت','دايخ','دوخه','رعشه','ارتجاف'];
const SN_SELF=new Set(['حاسس','حاسه','حسيت','عندي','جالي','جاني','حصلي','حصل','جاتلي','تعبان','تعبانه','انا','عمال','اخدني']);
function snCapture(t){
 t=String(t||'');
 const m=t.match(/^\s*(?:سجّ?ل|اسجّ?ل|ضيف|أضيف|اضيف|اضف|أضف)(?:\s*(?:لي|لى))?\s+(?:ملاحظ[ةه]|ملاحظتي)\s*[:：\-–،]?\s*([\s\S]{4,600})$/)||t.match(/^\s*ملاحظ[ةه]\s*[:：]\s*([\s\S]{4,600})$/);
 if(m)return {kind:'note',content:m[1].trim()};
 const w=snTokens(t);
 if(w.length&&w.length<=30&&!w.some(x=>SN_STOP.has(x)||['ايه','يعني','امبارح','امس','زمان'].includes(x))&&w.some(x=>SN_DROPW.some(d=>x.includes(d)))&&w.some(x=>SN_SELF.has(x)))return {kind:'drop'};
 return null;
}
const MEAS_TYPES = ['record_weight', 'record_waist', 'record_neck', 'record_hip'];
const MEAS_INFO = {
  record_weight: { name: 'وزنك', unit: 'كجم', key: 'weight', range: [20, 300], big: (d, p) => d >= 3 || d / p >= 0.05 },
  record_waist: { name: 'محيط خصرك', unit: 'سم', key: 'waist', range: [30, 250], big: (d, p) => d >= 8 || d / p >= 0.07 },
  record_neck: { name: 'محيط رقبتك', unit: 'سم', key: 'neck', range: [20, 80], big: (d, p) => d >= 4 || d / p >= 0.10 },
  record_hip: { name: 'محيط حوضك', unit: 'سم', key: 'hip', range: [40, 250], big: (d, p) => d >= 8 || d / p >= 0.07 }
};
const YES_RE = /^(نعم|ايوه|اه|تمام|صحيح|موافق|اكد|احفظ|سجل|قستها|قسته|حصل|yes|ok|confirm)/;
const NO_RE = /^(لا|الغاء|كنسل|مش|no|cancel)/;
const CONFIRM_TTL = 30 * 60 * 1000;

async function handleBackgroundMessage(text) {
  let lim = null;
  try {
    const mm = await senpaiReadJSON('senpai-ctx', '/__meta', {});
    if (mm && mm.silent) lim = 'silent';
    else if (mm && mm.after) {
      mm.after.n = (Number(mm.after.n) || 0) + 1;
      lim = mm.after.n === 1 ? 'once' : 'redirect';
      await senpaiWriteJSON('senpai-ctx', '/__meta', mm);
    }
  } catch (e) {}
  SW_LIMIT = lim;
  try {
    await handleBackgroundMessageCore(text);   // التقاط الملاحظات يعمل في كل الحالات حتى في الصمت
  } finally {
    if (lim === 'redirect') {
      try { const m2 = await senpaiReadJSON('senpai-ctx', '/__meta', {}); m2.silent = true; m2.silentTs = Date.now(); delete m2.returnAt; await senpaiWriteJSON('senpai-ctx', '/__meta', m2); } catch (e) {}
    }
    SW_LIMIT = null;
  }
}

async function handleBackgroundMessageCore(text) {
  const ctx = await senpaiReadJSON('senpai-ctx', '/__ctx', {});
  const itemBase = { id: 'n_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), ts: Date.now(), text };
  const convo = await senpaiReadJSON('senpai-ctx', '/__convo', []);   // السياق قبل رسالة العميل الحالية
  try { await pushConvo('user', text); } catch (e) {}
  try { const m0 = await senpaiReadJSON('senpai-ctx', '/__meta', {}); if (m0 && m0.awaiting) { delete m0.awaiting; await senpaiWriteJSON('senpai-ctx', '/__meta', m0); } } catch (e) {}   // العميل ردّ: لا نكش

  // ---- ردّ على سؤال تأكيد قياس سابق (حوار التحقق داخل الإشعار نفسه) ----
  const conf = await senpaiReadJSON('senpai-ctx', '/__confirm', null);
  if (conf && Date.now() - (conf.ts || 0) < CONFIRM_TTL) {
    const n = norm(text);
    if (YES_RE.test(n)) {
      await senpaiWriteJSON('senpai-ctx', '/__confirm', null);
      const acts = conf.actions.map((a) => ({ ...a, confirmed: true }));
      await queuePending({ ...itemBase, text: conf.text, reply: '', question: '', actions: acts });
      await notifyClients({ type: 'SENPAI_PENDING_READY' });
      const lbl = acts.map((a) => `${MEAS_INFO[a.type].name} ${a.data.value} ${MEAS_INFO[a.type].unit}`).join('، ');
      await showSenpai(`✅ اتسجّل بعد تأكيدك: ${lbl}\nواحتفظنا بالقراءات القديمة للمقارنة. القياس ده اتعمل في أي وقت واليوم عامل إزاي؟`);
      return;
    }
    if (NO_RE.test(n)) {
      await senpaiWriteJSON('senpai-ctx', '/__confirm', null);
      await showSenpai('تمام يا بطل، مش هسجّل أي تغيير والقراءة القديمة زي ما هي 👍 لما تقيس فعلاً ابعتلي الرقم.');
      return;
    }
    await senpaiWriteJSON('senpai-ctx', '/__confirm', null); // كلام جديد: نتجاوز التأكيد المعلّق
  }

  // أمر فتح صريح (مشروب/نشاط/وجبة): زر يفتح الكارت مباشرة بدل رد عام
  const sOpen = snDetectIntent(text);
  if (sOpen) { await showSenpai('تمام يا بطل 👌 دوس «افتح الآن» وأنا أفتحلك ' + SN_LABEL[sOpen] + '.', { open: sOpen }); return; }

  // التقاط مباشر بلا ذكاء اصطناعي: أمر «سجل ملاحظة …» أو جملة هبوط/دوخة تُضاف لسجل المريض
  const bgCap = snCapture(text);
  const bgAct = bgCap ? (bgCap.kind === 'note'
    ? { type: 'record_note', importance: 'medium', confidence: 1, data: { note: bgCap.content, category: 'ملاحظة العميل' }, source_quote: text }
    : { type: 'record_drop', importance: 'high', confidence: 1, data: { note: 'أبلغ العميل عن شعور بهبوط أو دوخة عبر رد الإشعار' }, source_quote: text }) : null;
  if (bgAct) { await queuePending({ ...itemBase, reply: '', question: '', actions: [bgAct] }); await notifyClients({ type: 'SENPAI_PENDING_READY' }); }

  // بدون موافقة على الذكاء الاصطناعي: لا نسجّل كلام العميل حرفياً (التسجيل يتطلب صياغة دقيقة بالذكاء الاصطناعي)
  if (!ctx.consent) {
    await showSenpai('وصلتني يا بطل ✅ فعّل المساعد الذكي من داخل التطبيق عشان أفهم كلامك وأسجّل المعلومات المهمة بصياغة دقيقة.');
    return;
  }
  try { await processRetries(ctx); } catch (e) {}

  const engaged = !SW_LIMIT && convo.filter((x) => x.role === 'user' && Date.now() - (x.ts || 0) < 20 * 60 * 1000).length >= 2;   // الرسالة الحالية هي الثالثة خلال 20 دقيقة
  const [result, ex] = await Promise.all([
    askSenpai(buildReplyPrompt(text, ctx, convo, engaged), 500),
    askSenpai(buildExtractPrompt(text, ctx, convo), 700, 0.1)
  ]);
  if (!ex) { try { await addRetry(text); } catch (e) {} }   // فشل الاستخراج: نعيد المحاولة لاحقاً بدل تسجيل الكلام حرفياً
  if (!result) {
    await showSenpai('وصلتني يا بطل 📝 وأرد عليك أول ما النت يرجع.');
    return;
  }

  const all = sanitizeActions(text, ex && ex.facts);
  const meas = all.filter((a) => MEAS_TYPES.includes(a.type));
  let others = all.filter((a) => !MEAS_TYPES.includes(a.type) && !(bgAct && a.type === bgAct.type));

  const reply = String(result.reply || '').trim().slice(0, 400);
  let question = String(result.question || '').trim().slice(0, 200);
  const route = ROUTES.includes(result.route) ? result.route : '';

  if (others.length) {
    await queuePending({ ...itemBase, reply, question, route, actions: others });
    await notifyClients({ type: 'SENPAI_PENDING_READY' });
  }

  // ---- قياسات جسدية: حوار تحقق قصير داخل الإشعار قبل الحفظ ----
  let confirmLine = '';
  if (meas.length) {
    const valid = [];
    const notes = [];
    for (const a of meas) {
      const info = MEAS_INFO[a.type];
      const v = Number(a.data.value);
      if (!(v >= info.range[0] && v <= info.range[1])) { notes.push(`الرقم ${a.data.value} مش منطقي لـ${info.name}، اكتبه تاني بعد ما تقيسه.`); continue; }
      const prev = Number(ctx.lastMeasures && ctx.lastMeasures[info.key]);
      if (prev > 0 && info.big(Math.abs(v - prev), prev)) notes.push(`الفرق كبير عن آخر قراءة (${prev} ${info.unit}).`);
      valid.push({ ...a, data: { ...a.data, value: v } });
    }
    if (valid.length) {
      await senpaiWriteJSON('senpai-ctx', '/__confirm', { ts: Date.now(), text, actions: valid });
      const lbl = valid.map((a) => `${MEAS_INFO[a.type].name} ${a.data.value} ${MEAS_INFO[a.type].unit}`).join('، ');
      confirmLine = `⚠️ قبل ما أسجّل ${lbl}: هل دي قراءة قستها بنفسك الآن (مش تقدير أو هدف)؟ ${notes.join(' ')}\nرد «أيوه» للتأكيد أو «لا» للإلغاء.`;
      question = '';
    } else if (notes.length) {
      confirmLine = notes.join(' ');
    }
  }

  const parts = [reply || (meas.length ? '' : 'تمام يا بطل 💪'), confirmLine, question].filter(Boolean);
  await showSenpai(parts.join('\n'), { route });
  if (engaged) { try { const m1 = await senpaiReadJSON('senpai-ctx', '/__meta', {}); m1.returnAt = Date.now() + (20 + Math.floor(Math.random() * 21)) * 60000; m1.after = { n: 0, ts: Date.now() }; await senpaiWriteJSON('senpai-ctx', '/__meta', m1); } catch (e) {} }
}

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  const route = (n.data && n.data.route) || '';
  const openK = (n.data && n.data.open) || '';
  n.close();

  if (event.action === 'reply-senpai') {
    const text = String(event.reply || '').trim();
    if (text) {
      event.waitUntil(handleBackgroundMessage(text));
    } else {
      event.waitUntil(openApp('?senpai_voice=1', { type: 'SENPAI_START_VOICE' }));
    }
    return;
  }
  if (event.action === 'voice-now') {
    event.waitUntil(openApp('?senpai_voice=1', { type: 'SENPAI_START_VOICE' }));
    return;
  }
  if (event.action === 'open-route' || event.action === 'open-app' || !event.action) {
    const r = ROUTES.includes(route) ? route : '';
    if (openK) { event.waitUntil(openApp('?senpai_open=' + openK, { type: 'SENPAI_OPEN', open: openK })); return; }
    event.waitUntil(openApp(r ? '?senpai_route=' + r : '?senpai_chat=1', r ? { type: 'SENPAI_ROUTE', route: r } : { type: 'SENPAI_OPEN_CHAT' }));
  }
});

/* ---------- نبضة سينباي التلقائية ---------- */
/* محرك رسائل سينباي: يختار رسالة حسب حالة المريض (نسخة واحدة تُستخدم في الصفحة والـ Service Worker) */
function senpaiPickMsg(ctx, meta, now, opts) {
  ctx = ctx || {}; meta = meta || {}; now = now || new Date(); opts = opts || {};
  const h = now.getHours();
  const away = ctx.lastLogTs ? Math.floor((now.getTime() - ctx.lastLogTs) / 864e5) : 0;
  let cat = 'companion';
  if (opts.dueReturn) cat = 'promise';
  else if (ctx.safety) cat = 'care';
  else if (away >= 3) cat = 'return';
  else if (ctx.glucoseFollow && ctx.todayMeals > 0 && !ctx.glucoseToday && h >= 10) cat = 'reading';
  else if (ctx.todayMeals > 0 && ctx.lastMealTs && now.getTime() - ctx.lastMealTs < 3 * 36e5) cat = 'meal_follow';
  else if (ctx.streak >= 3) cat = 'committed';
  else if (!ctx.todayLogs && h >= 12) cat = 'gentle';
  // l:1 = رسالة استماع فقط | h:[من،إلى) = تناسب وقتاً من اليوم | لا تذكر الوزن أو أي رقم صحي في أي رسالة
  const B = {
    companion: [
      { id: 'c1', l: 1, t: 'إيه أخبارك النهارده؟ 💬 احكيلي حاسس بإيه، وأنا أساعدك تتابع يومك خطوة بخطوة 🤝' },
      { id: 'c2', t: 'أنا معاك في رحلتك 💚 لو هتسجّل أي حاجة، أو رايح تتمرن، أو حابب تشرب حاجة.. قولي.' },
      { id: 'c3', t: 'عامل إيه دلوقتي؟ 😊 لو عندك وجبة أو مشروب أو تمرين أو ملاحظة تحب تسجّلها، أنا سامعك.' },
      { id: 'c4', l: 1, t: 'قبل ما تكمل يومك، طمني عليك 😊 إيه آخر حاجة عملتها لصحتك النهارده؟' },
      { id: 'c5', l: 1, t: 'مش لازم يكون يومك مثالي علشان تتقدّم 💚 احكيلي ماشي إزاي.' },
      { id: 'c6', l: 1, t: 'احكيلي حاسس بإيه دلوقتي 😊' },
      { id: 'c7', l: 1, t: 'عندي فضول أعرف أخبارك 😃 إيه اللي حصل معاك من آخر مرة اتكلمنا؟' },
      { id: 'c8', h: [5, 12], l: 1, t: 'صباح الخير ☀️ نمت كويس؟ وبداية يومك عاملة إزاي؟' },
      { id: 'c9', h: [5, 12], t: 'يوم جديد وفرصة جديدة 🌱 لو فطرت أو شربت حاجة، قولي وأنا معاك.' },
      { id: 'c10', h: [12, 17], l: 1, t: 'نص اليوم عدّى 😊 طاقتك عاملة إيه دلوقتي؟' },
      { id: 'c11', h: [17, 24], l: 1, t: 'مساء الخير 🌙 يومك عدّى إزاي؟ احكيلي أكتر حاجة عجبتك فيه.' },
      { id: 'c12', t: 'لو عندك سؤال عن أكلك أو تمرينك، اسألني وأنا أجاوبك 💬' },
      { id: 'c13', l: 1, t: 'إيه أكتر حاجة خلّتك مبسوط النهارده؟ 😄' }
    ],
    care: [
      { id: 'a1', l: 1, t: 'طمني عليك 💚 إيه أخبار يومك؟' },
      { id: 'a2', l: 1, t: 'أنا هنا لو حابب تحكيلي حاسس بإيه النهارده 💬' },
      { id: 'a3', l: 1, t: 'لو في حاجة شاغلاك أو تعبانك، احكيلي وأنا سامعك 🤝' },
      { id: 'a4', l: 1, t: 'خد وقتك النهارده 💚 وأنا معاك لو احتجت أي حاجة.' },
      { id: 'a5', l: 1, t: 'مفيش استعجال 💚 لو حابب تحكي، أنا سامعك.' }
    ],
    return: [
      { id: 'r1', l: 1, t: 'وحشتنا يا بطل 💚 مفيش لوم، المهم إنك هنا.. إيه أخبارك؟' },
      { id: 'r2', l: 1, t: 'حمد لله على السلامة 😊 احكيلي كنت فين وإيه اللي حصل، ونكمل من مكان ما وقفنا.' },
      { id: 'r3', t: 'رجوعك خطوة حلوة 🌱 نبدأ بإيه النهارده؟' },
      { id: 'r4', l: 1, t: 'الغياب مش مشكلة 💚 تحب نرجع بخطوة صغيرة النهارده؟' }
    ],
    gentle: [
      { id: 'g1', t: 'إيه أخبارك النهارده؟ 💬 لو عندك وجبة أو مشروب أو تمرين تحب تسجّله، أنا معاك.' },
      { id: 'g2', l: 1, t: 'يومك ماشي إزاي؟ 😊 احكيلي بكلمتين.' },
      { id: 'g3', t: 'أنا هنا.. عندك حاجة تحب تسجّلها؟ 💬' },
      { id: 'g4', l: 1, t: 'كل خطوة صغيرة بتفرق 🌱 احكيلي عملت إيه النهارده.' },
      { id: 'g5', t: 'لسه ماسجّلتش حاجة النهارده؟ ولا يهمك 😊 ابدأ بأي خطوة صغيرة وأنا معاك.' },
      { id: 'g6', l: 1, t: 'مية ولا أكل ولا حركة.. إيه أول حاجة تحب نبدأ بيها؟ 💬' }
    ],
    reading: [
      { id: 'd1', t: 'قِست السكر النهارده؟ 🩸 ابعتلي الرقم وقولي قبل ولا بعد الوجبة بساعتين.' },
      { id: 'd2', t: 'وجبتك عدّت.. لو معاك الجهاز قِس السكر وسجّله، نعرف جسمك بيستجيب إزاي 🩸' },
      { id: 'd3', t: 'سجّلنا وجبتك 👌 قِس السكر بعدها بساعتين لو معاك الجهاز، وابعتلي الرقم.' }
    ],
    meal_follow: [
      { id: 'm1', l: 1, t: 'سجّلت وجبتك 👌 حاسس بإيه بعدها؟ شبعان ولا لسه؟' },
      { id: 'm2', l: 1, t: 'إيه رأيك في وجبتك؟ كانت مشبعة؟ 😊' },
      { id: 'm3', t: 'وجبتك الجاية نسجّلها سوا؟ 🍽️' },
      { id: 'm4', l: 1, t: 'بعد وجبتك، حاسس بخفة ولا تقل؟ 🍽️' },
      { id: 'm5', t: 'لو شربت حاجة مع الوجبة قولي نسجّلها 🥤' }
    ],
    committed: [
      { id: 'k1', l: 1, t: 'ماشي كويس يا بطل 💪 {n} أيام ملتزم ورا بعض! حاسس بإيه؟' },
      { id: 'k2', l: 1, t: 'كل خطوة صغيرة بتفرق 🌱 احكيلي عملت إيه النهارده، وخلينا نبني عليه.' },
      { id: 'k3', t: 'جاهز نكمل خطوتنا الصغيرة النهارده؟ 🔥' },
      { id: 'k4', l: 1, t: 'ثباتك ده حلو 💪 إيه اللي بيساعدك تكمّل؟' }
    ],
    promise: [
      { id: 'p1', l: 1, t: 'رجعتلك زي ما وعدتك 😊 إيه الجديد من وقت ما اتكلمنا؟' },
      { id: 'p2', l: 1, t: 'أنا رجعت 👋 حصل إيه من بعد آخر كلامنا؟' },
      { id: 'p3', l: 1, t: 'زي ما قلتلك، رجعتلك 💚 احكيلي أخبارك.' },
      { id: 'p4', l: 1, t: 'اتأخرت عليك؟ 😄 رجعتلك.. حصل إيه؟' }
    ]
  };
  const PH = ['وصفلي إحساسك…', 'احكيلي أخبارك…', 'حاسس بإيه دلوقتي؟', 'عايز تسجّل إيه؟', 'خلينا نبدأ…'];
  const hist = Array.isArray(meta.msgHist) ? meta.msgHist : [], n = Number(meta.msgN) || 0;
  const inTime = (x) => !x.h || (h >= x.h[0] && h < x.h[1]);
  let pool = B[cat].filter((x) => hist.indexOf(x.id) < 0 && inTime(x));
  if (!pool.length) pool = B[cat].filter(inTime);
  if (!pool.length) pool = B[cat];
  if (n % 4 === 3 && cat !== 'reading') { const L = pool.filter((x) => x.l); if (L.length) pool = L; }   // كل رابع رسالة: استماع فقط
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return { id: pick.id, cat: cat, text: pick.t.replace('{n}', String(ctx.streak || '')), ph: PH[n % PH.length] };
}

const FALLBACK_PULSES = [
  'يا بطل، اختفيت عليا! 😄 عملت إيه آخر ساعة؟ احكيلي أكلك أو شربك وأنا أسجّله 🎤',
  'مين ده اللي واعد نفسه يشرب مية النهاردة؟ 💧 شربت كام كوباية لحد دلوقتي؟',
  'حاسس بإيه دلوقتي؟ طاقة ولا دوخة ولا جوع؟ قولّي وأنا أسجّلها لك 😉',
  'قِست السكر أو الضغط النهاردة؟ ردّ بالرقم وأنا أسجّله 🩸',
  'اتحركت شوية النهاردة ولا لسه قاعد؟ 😏 قولّي عملت إيه وأضيفه لسجلك 💪',
  'أخدت أدويتك ومكملاتك في ميعادها؟ طمّني 💊',
  'نمت كويس إمبارح؟ حكيلي عن نومك وأنا أسجّله 😴',
  'أكلت إيه آخر وجبة؟ ابعتلي وأنا أحسبها معاك 🍽️'
];

/* ---------- أسئلة اليوم التثقيفية (تتجدد كل 24 ساعة الساعة 9 مساءً) ---------- */
function eduPeriod() { const x = new Date(Date.now() - 21 * 36e5); return x.getFullYear() + '-' + (x.getMonth() + 1) + '-' + x.getDate(); }
async function eduNotify() {
  if (new Date().getHours() < 21) return false;
  const ctx = await senpaiReadJSON('senpai-ctx', '/__ctx', {});
  const k = ctx.goalKey;
  if (!k || !ctx.consent) return false;
  const p = eduPeriod();
  let ed = await senpaiReadJSON('senpai-ctx', '/__edu', null);
  if (ed && ed.notified === p && ed.period === p) return false;
  if (!(ed && ed.period === p && ed.goalKey === k && Array.isArray(ed.qs) && ed.qs.length)) {
    const hist = (ed && ed.hist) || [];
    const T = [['🌱', 'اكتشاف الذات: يخلّيني أحس إني أقرب لهدفي مما أتخيل'], ['😎', 'فضول: «فاجئني» بحاجة حلوة وحقيقية عن جسمي'], ['🤔', 'توقع قريب: تغيير ممكن ألاحظه قريب (بصيغة حذرة وبدون وعد)'], ['🚀', 'تحفيز: أكمل حتى لو مش شايف نتيجة'], ['💚', 'معلومة صحية مدهشة تخليني أفكر'], ['🏆', 'فخر: إيه اللي أقدر أفتخر إني حققته النهارده']];
    const types = T.slice().sort(() => Math.random() - 0.5).slice(0, 5);
    const r = await askSenpai('أنت سينباي، مدرب تغذية ودود داخل تطبيق نبض فيت، وبتكلم بعامية فصحى خفيفة وبسيطة.\nولّد 5 أسئلة يسألها العميل لنفسه (بصيغة المتكلم) لمساره: «' + (ctx.track || k) + '».\nكل سؤال من نوع مختلف وبالترتيب:\n' + types.map((t, i) => (i + 1) + ') يبدأ بالإيموجي ' + t[0] + ' — ' + t[1]).join('\n') + '\nالقواعد: مش كلها عن الوزن أو الأكل (سؤال واحد فقط على الأكثر)، يثير الفضول من أول كلمة، جملة قصيرة طبيعية زي كلام الناس، أقل من 60 حرفاً، بدون ترقيم، ولا تبدأ أكتر من سؤالين بـ«إزاي» أو «ليه»، ولا وعود علاجية ولا تشخيص ولا أرقام طبية.\nأمثلة على النبرة فقط (لا تكررها): «فاجئني بحاجة حلوة عن جسمي!» «حفّزني أكمل حتى لو مش شايف نتيجة!»\nممنوع تكرار أو تقليد: ' + JSON.stringify(hist.slice(-40)) + '\nأعد JSON فقط: {"qs":["","","","",""]}', 600, 0.95);
    const old = new Set(hist);
    const qs = ((r && Array.isArray(r.qs)) ? r.qs : []).map((q, i) => { q = String(q || '').trim(); const em = types[i] && types[i][0]; return em && q && !q.startsWith(em) ? em + ' ' + q : q; }).filter((q) => q.length > 5 && q.length <= 120 && !old.has(q));
    if (qs.length < 3) return false;
    ed = { period: p, goalKey: k, qs: qs.slice(0, 5), ts: Date.now(), hist: hist.concat(qs.slice(0, 5)).slice(-60) };
  }
  ed.notified = p; ed.notifQ = ed.qs[0];
  await senpaiWriteJSON('senpai-ctx', '/__edu', ed);
  await showSenpai((/^[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(ed.notifQ) ? '' : '💡 ') + ed.notifQ + '\nاضغط وهجاوبك في حوار ملهم.', { title: 'سينباي 💡 | أسئلة اليوم الجديدة', open: 'edu' });
  try { const m = await senpaiReadJSON('senpai-ctx', '/__meta', {}); m.lastPulse = Date.now(); await senpaiWriteJSON('senpai-ctx', '/__meta', m); } catch (e) {}
  return true;
}

/* مخزون رسائل يولّدها الذكاء الاصطناعي مسبقاً، والثابتة آخر احتياط فقط */
const PRO_STYLE = 'أسلوب إشعار احترافي: دافئ ومختصر (أقل من 140 حرفاً)، فكرة واحدة وسؤال أو خطوة واحدة، إيموجي واحد على الأكثر، بدون مبالغة أو لوم أو وعود علاجية أو نصائح دوائية.';
async function bankTake() {
  const b = await senpaiReadJSON('senpai-ctx', '/__bank', {});
  const list = (b.list || []).filter(() => Date.now() - (b.ts || 0) < 7 * 864e5);
  const t = list.shift() || '';
  if (t) await senpaiWriteJSON('senpai-ctx', '/__bank', { ts: b.ts, list });
  return t;
}
async function bankFill(ctx) {
  const b = await senpaiReadJSON('senpai-ctx', '/__bank', {});
  if ((b.list || []).length >= 3 && Date.now() - (b.ts || 0) < 3 * 864e5) return;
  const r = await askSenpai('اكتب 8 إشعارات متنوعة لعميل متابعة تغذية بعامية فصحى خفيفة، صالحة لأي وقت من اليوم ولا تفترض أنه أكل أو فعل شيئاً. ' + PRO_STYLE + ' أعد JSON فقط: {"list":[""]}. هدفه: ' + String(ctx.goalKey || 'صحة عامة'), 1200, 0.9);
  const list = r && Array.isArray(r.list) ? r.list.map(String).filter((x) => x.length > 10 && x.length <= 180) : [];
  if (list.length) await senpaiWriteJSON('senpai-ctx', '/__bank', { ts: Date.now(), list });
}

async function runPulse(mode) {
  // mode 'open': المستخدم فتح التطبيق الآن → بدون ساعات هدوء (فاصل 20 دقيقة فقط)
  // mode 'periodic': مزامنة الخلفية → ساعات هدوء + فاصل 90 دقيقة
  const periodic = mode === 'periodic';
  try { const m0 = await senpaiReadJSON('senpai-ctx', '/__meta', {}); if (m0 && m0.silent) return; } catch (e) {}   // صمت حتى يفتح العميل التطبيق
  const h = new Date().getHours();
  if (periodic && (h >= QUIET_FROM || h < QUIET_TO)) return;
  if (periodic) { try { if (await eduNotify()) return; } catch (e) {} }
  const meta = await senpaiReadJSON('senpai-ctx', '/__meta', {});
  const gap = periodic ? PULSE_GAP_MS : 20 * 60 * 1000;
  const dueReturn = !!(meta.returnAt && Date.now() >= meta.returnAt);   // وعد «شوية وراجعلك»
  if (!dueReturn && Date.now() - (meta.lastPulse || 0) < gap) return;

  const ctx = await senpaiReadJSON('senpai-ctx', '/__ctx', {});
  let body = '';
  const convo = await senpaiReadJSON('senpai-ctx', '/__convo', []);
  if (ctx.consent && PULSE_USE_AI) {
    const r = await askSenpai(`${dueReturn ? 'أنت وعدت العميل منذ قليل بأنك سترجع له، فابدأ برجوع لطيف بصياغة جديدة (مثل «رجعتلك زي ما وعدتك») ثم اسأل عن أهم معلومة ناقصة في يومه بسؤال واحد، وركّز على جمع المعلومات.\n' : ''}أنت سينباي، مدرب تغذية خفيف الدم بتكلم بعامية فصحى خفيفة وبسيطة، وبتبعت للعميل رسالة إشعار كل ساعة تقريباً عشان تناغشه وتفتح معاه كلام ودّي مش تحقيق.
${PRO_STYLE}
اكتب جملة أو جملتين بالكتير: ناغشه بلُطف (دعابة خفيفة غير جارحة) ثم اختم بسؤال واحد قصير يخليه يرد ويحكي.
اختار السؤال من أهم ما ينقص يومه حسب السياق: loggedTodayTypes وmealsLoggedToday وglucoseLoggedToday وbpLoggedToday وmealSchedule والوقت الحالي (وجبات، مية، سكر/ضغط، أعراض أو دوخة، أدوية ومكملات، نشاط وحركة، نوم، مزاج وطاقة).
لا تكرر صياغة ولا سؤالاً ظهر في آخر الرسائل، ولا تذكر أرقاماً صحية غير موجودة في السياق، ولا تشخّص ولا تعد بنتائج.
آخر كلام بينكما:
${convoBlock(convo) || '(لا يوجد)'}
أعد JSON فقط: {"reply":""}. السياق: ${ctxBlock(ctx)}`, 300, 0.9);
    body = r && r.reply ? String(r.reply).trim().slice(0, 300) : '';
  }
  const pk = senpaiPickMsg(ctx, meta, new Date(), { dueReturn });
  if (!body && ctx.consent && !dueReturn && pk.cat !== 'care') body = await bankTake();
  if (!body) body = pk.text;

  await showSenpai(body, { placeholder: pk.ph });
  const hist = (Array.isArray(meta.msgHist) ? meta.msgHist : []).concat([pk.id]).slice(-8);
  const metaOut = { ...meta, lastPulse: Date.now(), msgHist: hist, msgN: (Number(meta.msgN) || 0) + 1, awaiting: { ts: Date.now(), text: body } };
  delete metaOut.returnAt;
  delete metaOut.after;   // الوعد اتنفّذ: الحوار يبدأ من جديد
  await senpaiWriteJSON('senpai-ctx', '/__meta', metaOut);
  if (ctx.consent) { try { await processRetries(ctx); } catch (e) {} }
  if (ctx.consent) { try { await bankFill(ctx); } catch (e) {} }
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'senpai-hourly') event.waitUntil(runPulse('periodic'));
});

self.addEventListener('message', (event) => {
  const t = event.data && event.data.type;
  if (t === 'CHECK_SENPAI_PULSE') event.waitUntil(runPulse('open'));
  if (t === 'CHECK_SENPAI_PULSE_HOURLY') event.waitUntil(runPulse('periodic'));
  if (t === 'SKIP_WAITING') self.skipWaiting();
});

/* ---------- Web Push (للمستقبل: خادم يرسل إشعارات) ---------- */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  const route = ROUTES.includes(data.route) ? data.route : '';
  event.waitUntil(showSenpai(String(data.body || 'سينباي عايز يطمّن عليك 💚'), { title: data.title, route }));
});
