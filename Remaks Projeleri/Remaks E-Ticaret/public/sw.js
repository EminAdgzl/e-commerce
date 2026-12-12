// Remaks uygulama arka plan betiği: çevrimdışı sayfası ve bildirimler.
// Bildirim içeriği şifreli gelmez; sinyal gelince içerik siteden çekilir.
const OFFLINE_CACHE = "remaks-cevrimdisi-v1";
const OFFLINE_URL = "/cevrimdisi";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(OFFLINE_CACHE).then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" }))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== OFFLINE_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Yalnızca sayfa açılışlarına dokunur: bağlantı yoksa çevrimdışı sayfası gösterilir. Diğer istekler olduğu gibi geçer.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_URL)));
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let messages = [];
      try {
        const subscription = await self.registration.pushManager.getSubscription();
        if (subscription) {
          const response = await fetch("/api/bildirim/bekleyen", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: subscription.endpoint }),
          });
          if (response.ok) messages = (await response.json()).messages || [];
        }
      } catch {
        messages = [];
      }
      if (!messages.length) messages = [{ title: "Remaks", body: "Sana yeni bir haberimiz var.", url: "/" }];
      await Promise.all(
        messages.map((message, index) =>
          self.registration.showNotification(message.title, {
            body: message.body,
            icon: "/icons/icon-192.png",
            badge: "/icons/icon-192.png",
            tag: `remaks-${Date.now()}-${index}`,
            data: { url: message.url || "/" },
          }),
        ),
      );
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => client.url.startsWith(self.location.origin));
      if (open) {
        await open.focus();
        return open.navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
