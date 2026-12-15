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
// Micro-Task 1: شريط الإشعار الدائم والاستقبال الصوتي السريع
// ============================================================================
const SENPAI_WORKER = 'https://remaco-tech.ahmadelnahel98.workers.dev/';
const SENPAI_ICON = './nabd-fit-192.svg';

const SENPAI_ACTIONS = [
  { action: 'reply-senpai', type: 'text', title: '🎤 رد صوتي/كتابي', placeholder: 'اضغط على الميكروفون في الكيبورد واحكي...' },
  { action: 'voice-now', title: '🎙️ أمر صوتي مباشر' }
];

// إظهار وتثبيت إشعار سينباي الدائم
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

// استقبال الضغط على الإشعار أو أزراره
self.addEventListener('notificationclick', (event) => {
  // 1. زر الأمر الصوتي المباشر (يفتح التطبيق في وضع الاستماع الصوتي فوراً)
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

  // 2. زر الرد الصوتي/الكتابي السريع من الإشعار
  if (event.action === 'reply-senpai') {
    const userText = String(event.reply || '').trim();
    event.waitUntil((async () => {
      if (!userText) return;
      // تحديث الشريط الدائم مبدئياً لتأكيد الاستلام (سنربط ذكاء الـ Worker في المهمة 2)
      await showPersistentSenpai(`جاري معالجة: "${userText}"... ⏳`, 'سينباي 💬');
    })());
    return;
  }

  // 3. الضغط على جسم الإشعار نفسه -> يفتح التطبيق
  event.waitUntil(self.clients.openWindow('./index.html'));
});

// إعادة تثبيت الإشعار تلقائياً إذا قام المستخدم بمسحه بالخطأ
self.addEventListener('notificationclose', (event) => {
  if (event.notification.tag === 'senpai-persistent-bar') {
    event.waitUntil(showPersistentSenpai('أنا هنا في الإشعارات لأي قياس، وجبة، أو فضفضة.. دوس ورد بصوتك 🎤'));
  }
});

// استقبال أمر التفعيل من صفحة index.html عند فتح التطبيق
self.addEventListener('message', (event) => {
  if (event.data?.type === 'INIT_PERSISTENT_SENPAI') {
    event.waitUntil(showPersistentSenpai(event.data.text || 'جاهز أتابع معاك يومك.. دوس ورد بصوتك في أي وقت 🎤'));
  }
});
