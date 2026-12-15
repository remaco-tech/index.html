const CACHE_NAME = 'nabd-fit-v5';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './nabd-fit-192.png',
  './nabd-fit-512.png',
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
// وكيل الإشعارات الذكي والردود الحية من خارج التطبيق (Senpai 24/7)
// ============================================================================
const SENPAI_WORKER = 'https://remaco-tech.ahmadelnahel98.workers.dev/';
const SENPAI_ICON   = './nabd-fit-192.png';
const SENPAI_ACTIONS = [
  { action: 'reply-senpai', type: 'text', title: 'رد على سينباي 💬', placeholder: 'اكتبله هنا...' },
  { action: 'open-app', title: 'افتح التطبيق 🚀' }
];

async function senpaiReadJSON(cacheName, key, fallback) {
  try {
    const r = await (await caches.open(cacheName)).match(key);
    return r ? await r.json() : fallback;
  } catch (e) {
    return fallback;
  }
}

async function senpaiWriteJSON(cacheName, key, value) {
  const c = await caches.open(cacheName);
  await c.put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }));
}

async function senpaiAskWorker(prompt, ctx) {
  const logs = (ctx && ctx.logs) || [];
  const full = prompt + (logs.length
    ? '\nآخر ' + logs.length + ' ردود كتبها العميل عن حياته (للسياق فقط، لا تكررها حرفياً): ' + JSON.stringify(logs)
    : '');
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(SENPAI_WORKER, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: full, prompt: full, contents: [{ parts: [{ text: full }] }] })
      });
      const d = await res.json();
      const t = d.reply || d.text || d.response || d.message ||
        (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts &&
         d.candidates[0].content.parts[0] && d.candidates[0].content.parts[0].text);
      if (t && String(t).trim().length > 3) return String(t).replace(/[*#"]/g, '').trim();
    } catch (e) { /* retry */ }
  }
  return null;
}

async function senpaiOpenApp() {
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of list) {
    if ('focus' in c) return c.focus();
  }
  return self.clients.openWindow('./index.html');
}

// استقبال رد العميل المباشر من شاشة الإشعارات وتوليد رد AI حقيقي
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'reply-senpai') {
    const userText = String(event.reply || '').trim();
    event.waitUntil((async () => {
      if (!userText) return senpaiOpenApp();
      const ctx = await senpaiReadJSON('senpai-ctx', '/__ctx', { track: 'خسارة الوزن والتنحيف', logs: [] });
      const prompt =
        'أنت "سينباي" الصاحب المقرب للعميل في تطبيق نبض فيت (مسار: ' + (ctx.track || '') + '). ' +
        'العميل رد عليك من الإشعارات وقال: "' + userText + '". ' +
        'رد بالعامية المصرية في سطرين: تفاعل مع كلامه بشكل شخصي، ثم اسأله بفضول سؤالاً واحداً عن تفاصيل حياته وروتينه ' +
        'وإيه المنتجات أو الأكل أو المشروبات اللي استخدمها النهاردة، وفي الآخر اسحبه يفتح التطبيق يكمل معاك. ' +
        '[nonce ' + Date.now() + ']';
      const aiReply = await senpaiAskWorker(prompt, ctx);
      const ts = Date.now();

      // 1) حفظ الرد في طابور معلّق ليفرغ في localStorage عند فتح الصفحة
      const pending = await senpaiReadJSON('senpai-pending', '/__pending', []);
      pending.push({ text: userText, reply: aiReply || '', ts });
      await senpaiWriteJSON('senpai-pending', '/__pending', pending.slice(-50));

      // 2) إبلاغ التطبيق فوراً إذا كان مفتوحاً في الخلفية
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      wins.forEach(c => c.postMessage({ type: 'SENPAI_QUICK_REPLY', text: userText, aiReply: aiReply || '', handledBySW: true, ts }));

      // 3) إظهار إشعار الرد الذكي الجديد
      if (aiReply) {
        await self.registration.showNotification('سينباي 💬 | نبض فيت', {
          body: aiReply,
          icon: SENPAI_ICON,
          badge: SENPAI_ICON,
          dir: 'rtl',
          lang: 'ar',
          vibrate: [200, 100, 200],
          tag: 'senpai-reply',
          renotify: true,
          actions: SENPAI_ACTIONS
        });
      }
    })());
    return;
  }

  event.waitUntil(senpaiOpenApp());
});

// الجدولة الاستباقية 24/7 في الخلفية (Periodic Background Sync)
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== 'senpai-hourly') return;
  event.waitUntil((async () => {
    const now = new Date(), h = now.getHours(), today = now.toDateString();
    const key = h < 8 ? 'night#' + today : 'day#' + today + '#' + h;
    const slot = h < 8 ? 'night' : 'day';
    const st = await senpaiReadJSON('senpai-ctx', '/__sched', {});
    if (st[slot] === key) return;

    const ctx = await senpaiReadJSON('senpai-ctx', '/__ctx', { track: 'خسارة الوزن والتنحيف', logs: [] });
    const prompt = h < 8
      ? 'أنت "سينباي" الصديق الملهم للعميل. اكتب عبارة أدبية أو تحفيزية واحدة فقط (جملة أو جملتان بحد أقصى) جديدة تماماً عن الإرادة وتجدد الأمل والبدايات، بلغة عربية راقية، ليجدها العميل عند استيقاظه صباحاً، بدون أي ذكر للطعام أو الدايت. [nonce ' + Date.now() + ']'
      : 'أنت "سينباي" رفيق التغذية الذكي في تطبيق نبض فيت (مسار العميل: ' + (ctx.track || '') + '، الساعة الآن ' + h + ':00). اكتب إشعار متابعة غذائية قصير في سطرين بالعامية المصرية: اسأله عن آخر حاجة أكلها أو شربها، وبفضول اسأله عن تفاصيل يومه وروتينه والمنتجات اللي استخدمها النهاردة، وغيّر زاوية السؤال، واسحبه يفتح التطبيق. [nonce ' + Date.now() + ']';
    const msg = await senpaiAskWorker(prompt, ctx);
    if (!msg) return;

    st[slot] = key;
    await senpaiWriteJSON('senpai-ctx', '/__sched', st);
    await self.registration.showNotification(h < 8 ? 'رسالة صباحية من سينباي 🌅' : 'سينباي 💬 | نبض فيت', {
      body: msg,
      icon: SENPAI_ICON,
      badge: SENPAI_ICON,
      dir: 'rtl',
      lang: 'ar',
      vibrate: [200, 100, 200],
      tag: 'senpai-proactive',
      renotify: true,
      actions: SENPAI_ACTIONS
    });
  })());
});
