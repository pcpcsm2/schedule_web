// 앱 파일을 폰에 저장해 두고 인터넷 없이도 열리게 함.
// 인터넷이 되면 항상 새 버전을 먼저 받아오고, 안 되면 저장해 둔 버전을 씀.
const CACHE = 'my-calendar-v31';
const FILES = ['./', 'index.html', 'supabase.js', 'marked.js', 'purify.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // GitHub Pages 앞단(CDN)은 파일을 최대 10분 동안 예전 것으로 줄 수 있음.
  // 앱 화면(index.html)과 version.txt 는 주소 뒤에 시각을 붙여 CDN을 건너뛰고 항상 최신을 받음.
  const p = url.pathname;
  const bust = e.request.mode === 'navigate' || p.endsWith('/') || p.endsWith('/index.html') || p.endsWith('/version.txt');
  const net = bust
    ? fetch(url.origin + p + (url.search ? url.search + '&' : '?') + '_=' + Date.now(), { cache: 'no-store' })
    : fetch(e.request, { cache: 'no-cache' });   // 브라우저 캐시를 건너뛰고 서버에 새 버전이 있는지 확인
  e.respondWith(
    net.then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
