self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true })
      .then((list) => list.length ? list[0].focus() : clients.openWindow("index.html"))
  );
});

// push message from the server, also when the site is closed
self.addEventListener("push", (event) => {
  const data = event.data?.json().data || {};
  event.waitUntil(self.registration.showNotification(data.title || "New pickup", {
    body: data.body || "",
    tag: data.tag
  }));
});