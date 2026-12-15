const CACHE_NAME = 'nabd-fit-v8';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './nabd-fit-192.png',
  './nabd-fit-512.png'
];

const SENPAI_WORKER = 'https://remaco-tech.ahmadelnahel98.workers.dev/';
const SENPAI_ICON = './nabd-fit-192.png';
const SENPAI_ACTIONS = [
  { action: 'reply-senpai', type: 'text', title: '🎤 رد صوتي/كتابي', placeholder: 'اضغط الميكروفون في الكيبورد واحكي...' },
  { action: 'voice-now', title: '🎙️ أمر صوتي مباشر' }
];

async function senpaiReadJSON(cacheName, key, fallback) {
  try {
    const r = await (await caches.open(cacheName)).match(key);
    return r ? await r.json() : fallback;
  } catch (e) { return fallback; }
}
