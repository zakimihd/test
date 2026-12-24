const C="busguide-2c57a9b7d6";
self.addEventListener("install",e=>e.waitUntil(caches.open(C).then(c=>c.add(new Request("./",{cache:"reload"}))).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith("busguide-")&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{if(e.request.mode!=="navigate")return;e.respondWith(fetch(e.request).then(r=>{if(r.ok){const k=r.clone();e.waitUntil(caches.open(C).then(c=>c.put("./",k)))}return r}).catch(()=>caches.match("./",{cacheName:C})))});
