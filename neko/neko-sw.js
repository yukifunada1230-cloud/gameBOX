'use strict';
// Only the public shell, its icons and the pinned 3D library belong in this cache.
const ROOT = new URL('./', self.location.href).href;
const INDEX = ROOT + 'index.html';
const CACHE = 'gamebox-neko-pokapoka-shell-v1';
const ART = ['neko.webmanifest', 'neko-face-192.png', 'neko-face-512.png', 'neko-face-180.png'].map(file => ROOT + file);
const THREE_URLS = [
  'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.min.js',
  'https://unpkg.com/three@0.160.1/build/three.min.js'
];
const THREE_SHA256 = '170c6789f43217c96b3170f4b42fafe135de7f7cd48497a4218f9757ee1d49fa';

async function cached(key) {
  try {
    const cache = await caches.open(CACHE);
    return await cache.match(key, {ignoreVary:true});
  } catch { return undefined; }
}

async function storeIfPublic(key, response) {
  if (response.status !== 200 || response.redirected ||
      /(?:private|no-store)/i.test(response.headers.get('Cache-Control') || '')) return;
  const type = response.headers.get('Content-Type') || '';
  const copy = response.clone();
  if (key === ROOT) {
    if (!/^text\/html\b/i.test(type)) return;
    const text = await copy.clone().text();
    if (!text.includes('neko-osewa-v2') || !text.includes('function world(T)') ||
        !text.includes('</html>')) return;
  } else if (THREE_URLS.includes(key)) {
    if (copy.type !== 'cors' || !/javascript/i.test(type)) return;
    const hash = await crypto.subtle.digest('SHA-256', await copy.clone().arrayBuffer());
    const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    if (hex !== THREE_SHA256) return;
  } else if (key.endsWith('.png') ? !/^image\/png/i.test(type) : !/json/i.test(type)) return;
  const cache = await caches.open(CACHE);
  await cache.put(key, copy);
}

async function serve(url, request) {
  const engine = THREE_URLS.includes(url);
  const key = url === INDEX ? ROOT : url;
  if (engine) {
    const hit = await cached(key);
    if (hit) return hit;
  }
  let response;
  try {
    response = await fetch(request, {
      credentials:'omit',
      referrerPolicy:'no-referrer',
      cache:key === ROOT ? 'no-cache' : 'default'
    });
  } catch (err) {
    const hit = await cached(key);
    if (hit) return hit;
    throw err;
  }
  // A network error can use the previous shell. Never cover up a server error.
  try { await storeIfPublic(key, response); } catch { /* storage may be unavailable */ }
  return response;
}

async function primeEngine() {
  for (const url of THREE_URLS) {
    if (await cached(url)) return;
    try {
      const request = new Request(url, {mode:'cors', signal:AbortSignal.timeout(7000)});
      await serve(url, request);
      if (await cached(url)) return;
    } catch { /* The game also falls back to the other CDN. */ }
  }
}

self.addEventListener('install', event => {
  // The first page load predates control by this worker.
  event.waitUntil(Promise.allSettled([
    ...[ROOT, ...ART].map(url => serve(url, new Request(url, {mode:'same-origin'}))),
    primeEngine()
  ]));
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = request.url;
  if (request.method !== 'GET' || request.headers.has('Range') || request.headers.has('Authorization')) return;
  const local = url === ROOT || url === INDEX || ART.includes(url);
  const engine = request.mode === 'cors' && THREE_URLS.includes(url);
  if (!local && !engine) return;
  event.respondWith(serve(url, request));
});
