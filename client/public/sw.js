const CACHE="mindtrack-shell-v2";
const SHELL=["/offline.html","/manifest.webmanifest","/icon-192.png","/icon-512.png","/apple-touch-icon.png","/favicon.svg"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=="GET"||url.pathname.startsWith("/api/")||e.request.headers.has("authorization"))return;
 if(e.request.mode==="navigate"){
  e.respondWith(fetch(e.request).then(r=>{
   if(r.ok&&(r.headers.get("content-type")||"").includes("text/html")){
    const copy=r.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put("/",copy)));
   }
   return r;
  }).catch(async()=>await caches.match("/")||caches.match("/offline.html")));
  return;
 }
 if(url.origin!==self.location.origin)return;
 const hashed=url.pathname.startsWith("/assets/");
 if(hashed){
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(r=>{
   if(r.ok){const copy=r.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{}))}
   return r;
  })));
  return;
 }
 // Non-hashed shell files: network-first so updates land, cache as fallback.
 e.respondWith(fetch(e.request).then(r=>{
  if(r.ok){const copy=r.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{}))}
  return r;
 }).catch(()=>caches.match(e.request)));
});
