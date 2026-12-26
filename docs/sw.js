const C='kasya-v1',F=['.','index.html','app.js','logic.js','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png'];
addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F))));
addEventListener('fetch',e=>e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request))));
