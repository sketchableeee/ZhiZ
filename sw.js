/* 手机离线用：有网就取最新的，没网就用上次存的。改了代码不用动这里。 */
const FILES = ['./', 'app.js', 'board.js', 'parse.js', 'app.webmanifest', 'icon.png', 'lib/jszip.js', 'lib/pdf.js', 'lib/pdf.worker.js'];
self.addEventListener('install', e => e.waitUntil(caches.open('zhizhi').then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const lib = u.pathname.includes('/lib/'); // 第三方库不会变，直接用存好的
  e.respondWith(caches.open('zhizhi').then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (lib && hit) return hit;
    try { const r = await fetch(e.request); if (r.ok) c.put(u.origin + u.pathname, r.clone()); return r; } catch (x) { return hit || Response.error(); }
  }));
});
