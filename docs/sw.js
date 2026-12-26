const C='kasya-v12',F=['.','index.html','app.js?v=12','logic.js?v=12','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png','assets/sunrise.webp','assets/night.webp','assets/gcash-qr.png'];
addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>clients.claim())));
/* Network-first for page/code so a fixed gate never stays stuck on a
   stale cached app.js; cache fallback keeps offline working. */
addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url);
 const fresh=e.request.mode==='navigate'||/\.(html|js|webmanifest)$/.test(u.pathname);
 if(fresh){e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(C).then(k=>k.put(e.request,c));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})));return}
 e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));
});
