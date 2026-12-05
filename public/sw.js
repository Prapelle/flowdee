// flowdee service worker: รับแจ้งเตือน (Web Push) และเปิดหน้าที่เกี่ยวข้องเมื่อแตะ
const VERSION = 'fd-sw-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'flowdee';
  const opts = {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-72.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || '/' },
    lang: 'th',
  };
  const jobs = [self.registration.showNotification(title, opts)];
  if (typeof d.count === 'number' && self.navigator && 'setAppBadge' in self.navigator) {
    jobs.push(d.count > 0 ? self.navigator.setAppBadge(d.count) : self.navigator.clearAppBadge());
  }
  e.waitUntil(Promise.all(jobs).catch(() => {}));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.location.origin) && 'focus' in w) {
        try { await w.navigate(url); } catch { /* บางเบราว์เซอร์ไม่ให้ navigate */ }
        return w.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});

// สมัครใหม่อัตโนมัติเมื่อเบราว์เซอร์เปลี่ยน subscription
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    try {
      const key = await (await fetch('/api/push/key')).json();
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key.publicKey });
      await fetch('/api/push/subscribe', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', 'x-flowdee': '1' }, body: JSON.stringify({ subscription: sub.toJSON(), old: e.oldSubscription && e.oldSubscription.endpoint }) });
    } catch { /* ignore */ }
  })());
});
self.VERSION = VERSION;
