const C='kasya-v10',F=['.','index.html','app.js','logic.js','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png','assets/sunrise.webp','assets/night.webp','assets/gcash-qr.png'];
addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>clients.claim())));
addEventListener('fetch',e=>e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request))));
