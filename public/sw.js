// Service worker: only shows the "your video is ready" notification the server pushes (no caching, no offline mode).
// The push itself carries no words; this asks the server for them, then shows them.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => e.waitUntil((async () => {
  let n = { title: 'VD0', body: 'Your video run has an update.', url: '/story' };
  try { const r = await fetch('/api/push/note', { credentials: 'same-origin', cache: 'no-store' }); if (r.ok) n = Object.assign(n, await r.json()); } catch {}
  await self.registration.showNotification(n.title, { body: n.body, icon: '/icon-192.png', badge: '/favicon-32.png', tag: 'vd0-run', data: { url: n.url } });
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const to = (e.notification.data && e.notification.data.url) || '/story';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if ('focus' in c) { try { await c.focus(); if ('navigate' in c) await c.navigate(to); } catch {} return; } }
    await self.clients.openWindow(to);
  })());
});
