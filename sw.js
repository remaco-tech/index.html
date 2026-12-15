/* NABD FIT — Service Worker v9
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
