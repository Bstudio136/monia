// DeepChat · service worker (cache d'exécution)
// - Bibliothèques CDN (marked, DOMPurify, highlight.js, Puter, polices) : servies depuis le cache, mises à jour en arrière-plan
// - Fichiers de l'appli : le réseau d'abord (3 s max), sinon le cache -> l'appli s'ouvre aussi hors ligne
// - Les appels aux API d'IA ne sont JAMAIS mis en cache (autres domaines + requêtes POST ignorés)

const VERSION = 'deepchat-v2';
const CDN_HOSTS = [
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
  'js.puter.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

// Fichiers de base mis en cache dès l'installation (comme ton ancien sw.js).
// Chaque fichier est ajouté séparément : s'il en manque un (ex. ./index.html absent), l'installation ne plante pas.
const PRECACHE = ['./', './index.html', './manifest.json', './icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(PRECACHE.map((u) => cache.add(u).catch(() => {})));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));   // supprime aussi l'ancien cache « b-ai-chat-v1 »
    await self.clients.claim();
  })());
});

function cacheable(res) {
  return res && (res.ok || res.type === 'opaque');
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(req);
  const refresh = fetch(req).then((res) => {
    if (cacheable(res)) cache.put(req, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  if (cached) { refresh.catch(() => {}); return cached; }
  const res = await refresh;
  return res || Response.error();
}

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000))
    ]);
    if (cacheable(res)) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    const cached = (await cache.match(req, { ignoreSearch: true })) || (await cache.match('./'));
    return cached || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  const isCdn = CDN_HOSTS.indexOf(url.hostname) !== -1;
  const isSameOrigin = url.origin === self.location.origin;
  if (!isCdn && !isSameOrigin) return;            // API d'IA, etc. : réseau direct, jamais de cache

  if (isSameOrigin && req.mode === 'navigate') {
    event.respondWith(networkFirst(req));
  } else {
    event.respondWith(staleWhileRevalidate(req));
  }
});
