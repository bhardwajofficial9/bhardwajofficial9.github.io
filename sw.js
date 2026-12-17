// Savera service worker: keeps the app opening when offline, and shows reminder notifications.
const CACHE = "hisaab-desk-v2";
const SHELL = ["./", "index.html", "styles.css", "parse.js", "sync.js", "app.js", "icon.svg", "icon-192.png", "manifest.webmanifest"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  const ready = (async () => {
    const old = (await caches.keys()).filter(k => k !== CACHE);
    await Promise.all(old.map(k => caches.delete(k)));
    await self.clients.claim();
    return old.length > 0;
  })();
  e.waitUntil(ready);
  // Coming from an older version: a tab that was left open still runs the code it started with. Code from
  // before sync existed does not sync at all and saves over this device's data. Reload every open tab once.
  // This must not be part of waitUntil: a page cannot load until this worker has finished activating, so
  // waiting here for the pages would wait for ever. The address gets a changed "r" so that the browser
  // really loads it again instead of only moving to the "#".
  ready.then(upgraded => {
    if (!upgraded) return;
    setTimeout(async () => {
      try {
        for (const c of await self.clients.matchAll({type: "window"})) {
          const u = new URL(c.url);
          u.searchParams.set("r", Date.now().toString(36));
          c.navigate(u.href).catch(() => null);
        }
      } catch (err) { /* a tab that cannot be reloaded keeps running; it reloads itself on its next visit */ }
    }, 400);
  }).catch(() => null);
});
// Lets a page ask how many Savera tabs are open on this device.
self.addEventListener("message", e => {
  if (e.data !== "tabs" || !e.source) return;
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(list => e.source.postMessage({tabs: list.length})));
});
// Network first, so a new version shows up at once; the cached copy is the offline fallback.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then(hit => hit || caches.match("index.html")))
  );
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(list => {
    for (const c of list) if ("focus" in c) return c.focus();
    return self.clients.openWindow("./#reminders");
  }));
});
