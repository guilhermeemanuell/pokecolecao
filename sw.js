// PokéColeção — service worker (a versão vem de version.js, fonte única)
// prices.json entra no cache inicial (ele é publicado junto com o app), mas é
// buscado com prioridade de rede: assim o levantamento mais recente do GitHub
// Actions chega ao PWA sem esperar o cache expirar. Se a rede falhar, usa o
// prices.json em cache. collection.json NÃO entra no cache: o PWA não o lê em
// runtime — ele é só a entrada do robô de preços no repositório.
importScripts("./version.js");
const CACHE_NAME=`pokecolecao-shell-${APP_VERSION}`;
const APP_SHELL=["./","./index.html","./style.css","./version.js","./app.js","./manifest.webmanifest","./favicon.ico","./icon-76x76.png","./icon-192x192.png","./icon-512x512.png","./prices.json","./modelo-importacao.csv"];
self.addEventListener("install",event=>event.waitUntil(caches.open(CACHE_NAME).then(cache=>Promise.allSettled(APP_SHELL.map(u=>cache.add(u)))).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=="GET"||url.origin!==location.origin)return;
  // prices.json e version.js: network-first (preço atualizado / checagem de
  // versão de verdade) com fallback para o cache.
  if(url.pathname.endsWith("/prices.json")||url.pathname.endsWith("/version.js")){
    event.respondWith(fetch(event.request).then(response=>{
      if(response.ok){const copy=response.clone();caches.open(CACHE_NAME).then(cache=>cache.put(event.request,copy))}
      return response;
    }).catch(()=>caches.match(event.request)));
    return;
  }
  event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request).then(response=>{
    if(response.ok){const copy=response.clone();caches.open(CACHE_NAME).then(cache=>cache.put(event.request,copy))}
    return response;
  }).catch(()=>cached||caches.match("./index.html"))));
});
