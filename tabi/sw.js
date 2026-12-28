// 圏外でも開けるように、最後に開いたページと、見た地図を残す。動画と、よそへの問い合わせは残さない
const V="tabi-v2",T="tabi-map-v1",FILES=["./","leaflet.js","leaflet.css","poi.json","car.json","kuruma.js","sando.jpg","sea.jpg","pad.jpg","yomei.jpg","torii.jpg","mito.jpg"];
self.addEventListener("install",e=>e.waitUntil(caches.open(V).then(c=>Promise.all(FILES.map(f=>fetch(f,{cache:"no-cache"}).then(r=>{if(r.ok)return c.put(new URL(f,location).href,r);if(f==="./")throw r.status}).catch(x=>{if(f==="./")throw x})))).then(()=>skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith("tabi-")&&x!==V&&x!==T).map(x=>caches.delete(x)))).then(()=>clients.claim())));
const wait=(p,ms)=>new Promise((ok,ng)=>{const t=setTimeout(()=>ng(1),ms);p.then(v=>{clearTimeout(t);ok(v)},x=>{clearTimeout(t);ng(x)})});
self.addEventListener("fetch",e=>{const q=e.request,u=new URL(q.url);if(q.method!=="GET")return;
 if(u.host==="cyberjapandata.gsi.go.jp"){e.respondWith(caches.open(T).then(async c=>{const h=await c.match(u.href);if(h)return h;const r=await fetch(u.href,{mode:"cors"});if(r.ok){const k=r.clone();e.waitUntil(c.put(u.href,k).then(async()=>{const a=await c.keys();if(a.length>1500)await Promise.all(a.slice(0,200).map(x=>c.delete(x)))}).catch(()=>{}))}return r}));return}
 if(u.origin!==location.origin||!u.pathname.startsWith(new URL("./",location).pathname)||/\.(mp4|bin)$/.test(u.pathname))return;
 const page=q.mode==="navigate",key=page?new URL("./",location).href:u.origin+u.pathname;
 e.respondWith(caches.open(V).then(async c=>{const net=fetch(page?key:q,{cache:"no-cache"}).then(r=>{if(r.ok){const k=r.clone();e.waitUntil(c.put(key,k).catch(()=>{}))}return r});net.catch(()=>{});e.waitUntil(net.catch(()=>{}));const h=await c.match(key);if(!h)return net;try{const r=await wait(net,page?4000:3000);return r.ok?r:h}catch{return h}}))});
