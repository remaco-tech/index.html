const CACHE_NAME = 'nabd-fit-v6';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './nabd-fit-192.svg',
  './nabd-fit-512.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && !k.startsWith('senpai-')).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  e.respondWith(caches.match(e.request).then((res) => res || fetch(e.request)));
});

// ============================================================================
// Micro-Task 1 + 2 + 3: شريط الإشعار الدائم + الفرز الذكي + Client Behavior
// ============================================================================
const SENPAI_WORKER = 'https://remaco-tech.ahmadelnahel98.workers.dev/';
const SENPAI_ICON = './nabd-fit-192.svg';

const SENPAI_ACTIONS = [
  { action: 'reply-senpai', type: 'text', title: '🎤 رد صوتي/كتابي', placeholder: 'قست السكر / عندي تمرين / احكي عن يومك...' },
  { action: 'voice-now', title: '🎙️ أمر صوتي مباشر' }
];

async function senpaiReadJSON(cacheName, key, fallback) {
  try {
    const r = await (await caches.open(cacheName)).match(key);
    return r ? await r.json() : fallback;
  } catch (e) { return fallback; }
}

async function senpaiWriteJSON(cacheName, key, value) {
  const c = await caches.open(cacheName);
  await c.put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }));
}

async function showPersistentSenpai(bodyText, titleText = 'سينباي معاك لحظة بلحظة ⚡') {
  await self.registration.showNotification(titleText, {
    body: bodyText,
    icon: SENPAI_ICON,
    badge: SENPAI_ICON,
    dir: 'rtl',
    lang: 'ar',
    tag: 'senpai-persistent-bar',
    renotify: true,
    requireInteraction: true,
    actions: SENPAI_ACTIONS
  });
}

// الاتصال بالـ Cloudflare Worker وتنفيذ الأدوات
async function senpaiAskWorker(prompt, ctx) {
  const logs = (ctx && ctx.logs) || [];
  const behaviors = (ctx && ctx.behaviors) || [];
  const full = prompt +
    (behaviors.length ? '\nملف حياة العميل وسلوكه السابق (client_behavior): ' + JSON.stringify(behaviors.slice(-8)) : '') +
    (logs.length ? '\nآخر سجلات العميل: ' + JSON.stringify(logs.slice(-5)) : '');

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(SENPAI_WORKER, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent: true,
          context: ctx || {},
          contents: [{ role: 'user', parts: [{ text: full }] }]
        })
      });
      const d = await res.json();
      const parts = d?.candidates?.[0]?.content?.parts || [];
      const calls = parts.filter((p) => p.functionCall).map((p) => p.functionCall);
      const textPart = parts.filter((p) => p.text).map((p) => p.text).join(' ').trim();
      const reply = (d.reply || d.text || textPart || (calls.length ? 'سجلتها في ملفك يا بطل ✅' : '')).replace(/[*#"]/g, '').trim();
      if (reply || calls.length) return { reply, calls };
    } catch (e) { /* retry */ }
  }
  return null;
}

// الفرز الذكي: هل الرسالة تحتاج فتح قسم في التطبيق أم تكتفي بالتنفيذ في الخلفية؟
function detectNeedsDetails(userText, calls) {
  const t = userText.trim();
  const tabCall = calls.find((c) => c.name === 'open_tab');
  if (tabCall?.args?.tab) return tabCall.args.tab;

  if (/(سكر|ضغط|وزن|تحليل)/.test(t) && !/\d+/.test(t)) return 'Clinic';
  if (/(تمرين|جيم|بتمرن|كارديو|عضلات)/.test(t)) return 'Home';
  if (/(فطرت|اتغديت|اتعشيت|وجبة)/.test(t) && !calls.some((c) => c.name === 'log_meal')) return 'Meals';
  if (/(مكمل|فيتامين)/.test(t) && !calls.some((c) => c.name === 'log_supplement')) return 'Supplements';

  return null;
}

// فتح التطبيق وتوجيهه مباشرة للقسم المطلوب
async function senpaiOpenAndRoute(targetTab = '') {
  const urlWithRoute = targetTab ? `./index.html?senpai_route=${encodeURIComponent(targetTab)}` : './index.html';
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of list) {
    if ('focus' in c) {
      await c.focus();
      if (targetTab) c.postMessage({ type: 'SENPAI_ROUTE', route: targetTab });
      return c;
    }
  }
  return self.clients.openWindow(urlWithRoute);
}

self.addEventListener('notificationclick', (event) => {
  // 1. زر الأمر الصوتي المباشر
  if (event.action === 'voice-now') {
    event.waitUntil((async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of list) {
        if ('focus' in c) {
          await c.focus();
          c.postMessage({ type: 'SENPAI_START_VOICE' });
          return;
        }
      }
      return self.clients.openWindow('./index.html?senpai_voice=1');
    })());
    return;
  }

  // 2. زر الرد الصوتي/الكتابي السريع + الفرز + Client Behavior
  if (event.action === 'reply-senpai') {
    const userText = String(event.reply || '').trim();
    event.waitUntil((async () => {
      if (!userText) return senpaiOpenAndRoute();

      const ctx = await senpaiReadJSON('senpai-ctx', '/__ctx', { track: 'خسارة الوزن والتنحيف', logs: [], behaviors: [] });
      const routeHint = detectNeedsDetails(userText, []);

      const prompt = `العميل رد عليك من الإشعارات: "${userText}". ` +
        (routeHint
          ? `الرسالة محتاجة يكمل تفاصيلها جوه قسم (${routeHint}). اكتب جملة قصيرة مشوقة تنكشه وتجره يفتح التطبيق يكتب التفاصيل حالاً!`
          : `لو الرسالة فيها قياس برقم أو مشروب أو عرض أو هبوط سجله بأداته. ولو هي معلومة عن حياته، نومه، شغله، مزاجه، عاداته، أفكاره، أو اهتماماته (ملهاش خانة محددة): احفظها فوراً بأداة save_note مع topic="client_behavior" و text="${userText}". وبعدها ابدأ معاه حوار قصير بالعامية المصرية (سطرين بالكتير) تتفاعل فيه بذكاء مع كلامه وتسأله سؤال فضولي يكشف جانب أعمق من حياته واهتماماته.`);

      const aiRes = await senpaiAskWorker(prompt, ctx);
      const aiReply = aiRes?.reply || (routeHint ? 'يلا بينا ندخل التفاصيل دي جوه 👇' : 'سجلتها في ملفك يا بطل، احكيلي أكتر..');
      const aiCalls = aiRes?.calls || [];
      const finalRoute = detectNeedsDetails(userText, aiCalls);

      // ضمان حفظ أي معلومة غير مهيكلة كـ client_behavior
      const hasStructuredTool = aiCalls.some((c) => ['record_measurement', 'log_drink', 'log_meal', 'log_drop', 'log_symptom', 'log_supplement', 'set_meal_time'].includes(c.name));
      if (!finalRoute && !hasStructuredTool && !aiCalls.some((c) => c.name === 'save_note')) {
        aiCalls.push({ name: 'save_note', args: { topic: 'client_behavior', text: userText } });
      }

      const ts = Date.now();
      const pending = await senpaiReadJSON('senpai-pending', '/__pending', []);
      pending.push({ text: userText, reply: aiReply, calls: aiCalls, route: finalRoute, ts });
      await senpaiWriteJSON('senpai-pending', '/__pending', pending.slice(-50));

      if (!finalRoute && !hasStructuredTool) {
        ctx.behaviors = [...(ctx.behaviors || []), { text: userText, ts }].slice(-20);
        await senpaiWriteJSON('senpai-ctx', '/__ctx', ctx);
      }

      await showPersistentSenpai(aiReply, 'سينباي 💬');

      if (finalRoute) {
        await senpaiOpenAndRoute(finalRoute);
      } else {
        const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        wins.forEach((c) => c.postMessage({ type: 'SENPAI_QUICK_REPLY', text: userText, aiReply, calls: aiCalls, handledBySW: true, ts }));
      }
    })());
    return;
  }

  event.notification.close();
  event.waitUntil(senpaiOpenAndRoute());
});

self.addEventListener('notificationclose', (event) => {
  if (event.notification.tag === 'senpai-persistent-bar') {
    event.waitUntil(showPersistentSenpai('أنا هنا في الإشعارات لأي قياس، وجبة، أو فضفضة.. دوس ورد بصوتك 🎤'));
  }
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'INIT_PERSISTENT_SENPAI') {
    event.waitUntil(showPersistentSenpai(event.data.text || 'جاهز أتابع معاك يومك.. دوس ورد بصوتك في أي وقت 🎤'));
  }
});
