/* Train With Panda · service worker: shows notifications and opens the right page when one is tapped.
   Nothing else. There is deliberately no fetch handler and no cache, so every page load comes from the server,
   a deploy shows at once, and no portal page or client data is kept on the device. */
'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// Only a page inside the portal, for example #/messages?peer=<id> or #/nutrition?meal=2.
const page = url => /^#\/[a-z-]*(\?(peer=[0-9a-f-]{36}|meal=\d{1,2}))?$/.test(url || '') ? url : '#/';

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data.json() || {}; } catch { /* an unreadable message still shows: iPhone ends a subscription whose pushes show nothing */ }
  event.waitUntil(self.registration.showNotification(data.title || 'Train With Panda', {
    body: data.body || 'You have an update in your portal.',
    lang: data.lang === 'ar' ? 'ar' : 'en',
    dir: data.lang === 'ar' ? 'rtl' : 'ltr',
    tag: data.tag || 'update',
    renotify: true,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    data: {url: page(data.url)}
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = page(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const tab = open.find(c => c.focused) || open.find(c => c.visibilityState === 'visible') || open[0];
    if (tab) {
      tab.postMessage({type: 'panda-open', url});
      try { await tab.focus(); return; } catch { /* the browser refused to focus it: open a new one */ }
    }
    // The portal reads ?open= once and removes it, so it survives a sign-in (src/js/23-push.js).
    await self.clients.openWindow('/?open=' + encodeURIComponent(url));
  })());
});
