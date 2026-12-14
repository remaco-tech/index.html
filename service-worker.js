const CACHE_NAME = 'nabd-fit-v4';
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
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  e.respondWith(caches.match(e.request).then((res) => res || fetch(e.request)));
});

// استقبال رد العميل المباشر من شاشة الإشعارات بدون فتح التطبيق
self.addEventListener('notificationclick', (event) => {
  const userReply = event.reply; // النص اللي العميل كتبه في الإشعار
  const action = event.action;
  event.notification.close();

  // لو العميل كتب رد مباشر لسينباي من الإشعار
  if (action === 'reply-senpai' && userReply) {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        if (clients.length > 0) {
          // نبعت الرد للتطبيق في الخلفية عشان سينباي يولد رد ذكي ويرده كإشعار
          clients[0].postMessage({ type: 'SENPAI_QUICK_REPLY', text: userReply });
        } else {
          // رد فوري ذكي لو الصفحة مقفولة تماماً
          return self.registration.showNotification('سينباي | NABD FIT', {
            body: `وصلتني رسالتك: "${userReply}" 💪 جاري تسجيلها في متابعتك اليومية!`,
            icon: './nabd-fit-192.png',
            badge: './nabd-fit-192.png',
            dir: 'rtl',
            lang: 'ar'
          });
        }
      })
    );
    return;
  }

  // لو ضغط على الإشعار نفسه يفتح التطبيق
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((clients) => {
      if (clients.length > 0) return clients[0].focus();
      return self.clients.openWindow('./index.html');
    })
  );
});
