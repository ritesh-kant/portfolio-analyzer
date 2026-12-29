/*
 * Keeps the phone app's page on the phone. Opening the app answers from here at once and fetches the current page
 * behind it; the page itself switches to a new version (checkPage). Trade data never passes through: only /m itself is handled.
 */
const CACHE = 'ar-phone-v1';
const PAGE = '/m';

async function refresh() {
  const res = await fetch(PAGE, { cache: 'no-cache' });
  // never keep a redirect, an error page or anything that is not the page
  if (res.ok && !res.redirected && (res.headers.get('content-type') ?? '').includes('text/html')) await (await caches.open(CACHE)).put(PAGE, res.clone());
  return res;
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(refresh());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('ar-phone-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate' || new URL(e.request.url).pathname !== PAGE) return;
  const fresh = refresh();
  e.waitUntil(fresh.catch(() => undefined));
  e.respondWith(caches.match(PAGE).then((hit) => hit ?? fresh));
});

// ---- alerts (ar-trader/push.ts). Every push must show something, or the iPhone takes the permission away.
self.addEventListener('push', (e) => {
  let a = {};
  try { a = e.data.json(); } catch { /* shown as the line below */ }
  e.waitUntil(self.registration.showNotification(a.title || 'AR trades', { body: a.body || 'Open the app for the latest.', icon: '/m/icon-180.png', data: { open: a.open } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // the title of the 8:45 reminder (LOGIN_TITLE in lib/phone/zerodha.ts) opens its own screen, a crypto alert that side
  const open = e.notification.title === 'Log in to Zerodha' ? 'zerodha' : e.notification.data && e.notification.data.open === 'crypto' ? 'crypto' : null;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
      const c = cs.find((x) => new URL(x.url).pathname === PAGE);
      if (!c) return self.clients.openWindow(open ? PAGE + '?open=' + open : PAGE);
      if (open) c.postMessage({ open });
      return c.focus();
    }),
  );
});
