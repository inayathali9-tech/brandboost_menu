// Service worker: shows staff alerts even when the POS page is closed. Does nothing else, never caches pages.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "New alert", body: "Open the POS" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Brand Boost POS", {
    body: d.body || "", icon: new URL("icon-192.png", self.registration.scope).href, tag: d.tag || "bb", renotify: true, requireInteraction: true,
    vibrate: [400, 200, 400, 200, 400], data: { url: d.url || "pos.html" }
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || "pos.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if (list[i].url.indexOf("pos.html") >= 0 && "focus" in list[i]) return list[i].focus(); }
    return self.clients.openWindow(url);
  }));
});
