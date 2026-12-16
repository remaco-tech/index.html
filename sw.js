/* NABD FIT — Service Worker v10
   - كاش للتطبيق (يعمل بدون نت)
   - الرد على سينباي من الإشعار نفسه (نص أو إملاء الكيبورد) دون فتح التطبيق
   - أي معلومة تُحفظ في طابور (senpai-pending) وتُكتب في السجل أول ما يُفتح التطبيق
   - سينباي يعلّق على الرد ويسأل سؤالاً يكمل به الحوار
*/
const CACHE_NAME = 'nabd-fit-v11';
const KEEP_CACHES = [CACHE_NAME, 'senpai-ctx', 'senpai-pending'];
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
const SENPAI_TITLE = 'سينباي 🔥 | نبض فيت';
const QUIET_FROM = 23; // لا إشعارات تلقائية من 11م
const QUIET_TO = 7;    // حتى 7ص (الردود اليدوية تعمل دائماً)
const PULSE_GAP_MS = 55 * 60 * 1000; // نبضة كل ساعة تقريباً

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
  const timer = setTimeout(() => ctl.abort(), 14000);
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
    return JSON.parse(cleanJSON(txt));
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
  return `أنت سينباي، مدرب تغذية ودود وخفيف الدم داخل تطبيق نبض فيت، وبتكلم بالعامية المصرية الخفيفة. العميل بيرد عليك من الإشعار وهو برّه التطبيق، فاعتبر كلامه ردّاً على آخر رسالة منك.
مهمتك:
1) علّق على رسالته في جملة أو جملتين بدفء ومناغشة لطيفة وتشجيع. لا تشخّص ولا تعد بنتائج ولا تذكر رقماً لم يقله أو لم يرد في السياق. لا تذكر أبداً أنك سجّلت أو حفظت أي شيء.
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
حقل note: أعد صياغة الحقيقة بجملة عربية فصحى مبسطة موجزة ودقيقة ومحايدة بصيغة الغائب (أمثلة: «تناول العميل وجبة فول في الإفطار»، «يشكو من صداع منذ الصباح»، «نام حوالي خمس ساعات ليلة أمس»)، بحد أقصى 140 حرفاً. ممنوع نقل كلام العميل حرفياً أو بالعامية أو بضمير المتكلم، وممنوع إضافة معلومة غير مذكورة.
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
  const actions = SENPAI_ACTIONS.slice();
  if (opts.route && ROUTES.includes(opts.route)) {
    actions[1] = { action: 'open-route', title: '🚀 افتح القسم' };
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
    requireInteraction: true,
    data: { route: opts.route || '' },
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

  // بدون موافقة على الذكاء الاصطناعي: لا نسجّل كلام العميل حرفياً (التسجيل يتطلب صياغة دقيقة بالذكاء الاصطناعي)
  if (!ctx.consent) {
    await showSenpai('وصلتني يا بطل ✅ فعّل المساعد الذكي من داخل التطبيق عشان أفهم كلامك وأسجّل المعلومات المهمة بصياغة دقيقة.');
    return;
  }
  try { await processRetries(ctx); } catch (e) {}

  const engaged = convo.filter((x) => x.role === 'user' && Date.now() - (x.ts || 0) < 20 * 60 * 1000).length >= 2;   // الرسالة الحالية هي الثالثة خلال 20 دقيقة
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
  let others = all.filter((a) => !MEAS_TYPES.includes(a.type));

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
  if (engaged) { try { const m1 = await senpaiReadJSON('senpai-ctx', '/__meta', {}); m1.returnAt = Date.now() + (20 + Math.floor(Math.random() * 21)) * 60000; await senpaiWriteJSON('senpai-ctx', '/__meta', m1); } catch (e) {} }
}

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  const route = (n.data && n.data.route) || '';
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
    event.waitUntil(openApp(r ? '?senpai_route=' + r : '', r ? { type: 'SENPAI_ROUTE', route: r } : { type: 'SENPAI_PENDING_READY' }));
  }
});

/* ---------- نبضة سينباي التلقائية ---------- */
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

async function runPulse(mode) {
  // mode 'open': المستخدم فتح التطبيق الآن → بدون ساعات هدوء (فاصل 20 دقيقة فقط)
  // mode 'periodic': مزامنة الخلفية → ساعات هدوء + فاصل 90 دقيقة
  const periodic = mode === 'periodic';
  const h = new Date().getHours();
  if (periodic && (h >= QUIET_FROM || h < QUIET_TO)) return;
  const meta = await senpaiReadJSON('senpai-ctx', '/__meta', {});
  const gap = periodic ? PULSE_GAP_MS : 20 * 60 * 1000;
  const dueReturn = !!(meta.returnAt && Date.now() >= meta.returnAt);   // وعد «شوية وراجعلك»
  if (!dueReturn && Date.now() - (meta.lastPulse || 0) < gap) return;

  const ctx = await senpaiReadJSON('senpai-ctx', '/__ctx', {});
  let body = '';
  const convo = await senpaiReadJSON('senpai-ctx', '/__convo', []);
  if (ctx.consent) {
    const r = await askSenpai(`${dueReturn ? 'أنت وعدت العميل منذ قليل بأنك سترجع له، فابدأ برجوع لطيف بصياغة جديدة (مثل «رجعتلك زي ما وعدتك») ثم اسأل عن أهم معلومة ناقصة في يومه بسؤال واحد، وركّز على جمع المعلومات.\n' : ''}أنت سينباي، مدرب تغذية خفيف الدم بتكلم بالعامية المصرية، وبتبعت للعميل رسالة إشعار كل ساعة تقريباً عشان تناغشه وتفتح معاه كلام ودّي مش تحقيق.
اكتب جملة أو جملتين بالكتير: ناغشه بلُطف (دعابة خفيفة غير جارحة) ثم اختم بسؤال واحد قصير يخليه يرد ويحكي.
اختار السؤال من أهم ما ينقص يومه حسب السياق: loggedTodayTypes وmealsLoggedToday وglucoseLoggedToday وbpLoggedToday وmealSchedule والوقت الحالي (وجبات، مية، سكر/ضغط، أعراض أو دوخة، أدوية ومكملات، نشاط وحركة، نوم، مزاج وطاقة).
لا تكرر صياغة ولا سؤالاً ظهر في آخر الرسائل، ولا تذكر أرقاماً صحية غير موجودة في السياق، ولا تشخّص ولا تعد بنتائج.
آخر كلام بينكما:
${convoBlock(convo) || '(لا يوجد)'}
أعد JSON فقط: {"reply":""}. السياق: ${ctxBlock(ctx)}`, 300, 0.9);
    body = r && r.reply ? String(r.reply).trim().slice(0, 300) : '';
  }
  if (!body) body = FALLBACK_PULSES[Math.floor(Date.now() / (60 * 60 * 1000)) % FALLBACK_PULSES.length];

  await showSenpai(body);
  const metaOut = { ...meta, lastPulse: Date.now(), awaiting: { ts: Date.now(), text: body } };
  delete metaOut.returnAt;
  await senpaiWriteJSON('senpai-ctx', '/__meta', metaOut);
  if (ctx.consent) { try { await processRetries(ctx); } catch (e) {} }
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
