/*!
 * 서울대학교병원 응급구조사 근무표 — GitHub Pages PWA 서비스 워커
 * ---------------------------------------------------------------------------
 * 앱 셸(HTML · offline-shim.js · manifest · 아이콘)만 캐시한다.
 * Firebase RTDB · Firebase Auth · securetoken 등 외부(다른 origin) 요청과
 * 클라이언트가 가로채는 /api/* 경로는 절대 캐시하지 않는다(브라우저가 바로 network-only).
 * 앱을 새 버전으로 올릴 때는 CACHE_VERSION 을 올린다(예: v1.6.20-pwa-1).
 */
const CACHE_VERSION = 'v1.7.10-pwa-1';
const CACHE_NAME = 'snuh-roster-' + CACHE_VERSION;
const SCOPE_URL = new URL('./', self.location.href).href;
const INDEX_URL = new URL('./index.html', self.location.href).href;
const APP_SHELL = [
  './',
  './index.html',
  './offline-shim.js',
  './scheduler-engine.js',
  './scheduler-worker.js',
  './scheduler-ui.js',
  './holidays.json',
  './manifest.webmanifest',
  './splash.jpg',
  './favicon.png',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k.indexOf('snuh-roster-') === 0 && k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isApiPath(url) {
  return url.pathname.indexOf('/api/') !== -1;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;             /* POST(로그인·가입 등)는 캐시 대상 아님 */

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;   /* Firebase·Google API = network-only */
  if (isApiPath(url)) return;                        /* api/* = shim 이 직접 처리 */

  /* 화면 이동(HTML): 네트워크 우선 → 실패(오프라인) 시 캐시된 index.html */
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(INDEX_URL, copy)).catch(() => {});
        }
        return res;
      }).catch(() =>
        caches.match(INDEX_URL).then(hit => hit || caches.match(SCOPE_URL)).then(hit => hit || Response.error())
      )
    );
    return;
  }

  /* 정적 자산(JS·CSS·아이콘·manifest): 캐시 우선 + 뒤에서 조용히 갱신(stale-while-revalidate) */
  event.respondWith(
    caches.match(req).then(hit => {
      const network = fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => hit || Response.error());
      return hit || network;
    })
  );
});
