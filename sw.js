// PokéColeção — service worker (a versão vem de version.js, fonte única)
// v28: o shell (index.html, app.js, style.css e os demais arquivos da
// mesma origem) volta a ser buscado com PRIORIDADE DE REDE, com fallback
// para o cache quando offline — é a correção da v21, que se perdeu quando
// a v22 foi refeita a partir de uma base antiga. Até a v27 o shell era
// cache-first: depois de publicar arquivos novos, o PWA podia continuar
// servindo os antigos por horas (o navegador só checa o sw.js sozinho a
// cada 24h), e foi isso que fez o selo de versão e os botões de CSV
// "sumirem" repetidas vezes — os arquivos novos estavam publicados, mas o
// aparelho servia os antigos. Com network-first, basta reabrir o app com
// internet para receber a versão publicada; sem internet, o cache vale.
// prices.json e version.js continuam network-first (preço atualizado /
// checagem de versão de verdade). collection.json NÃO entra no cache: o
// PWA não o lê em runtime — ele é só a entrada do robô de preços no
// repositório. A lista de arquivos do shell é a mesma da v27 (ícones novos
// da Pokébola, sem icon.svg).
importScripts("./js/version.js");
const CACHE_NAME=`pokecolecao-shell-${APP_VERSION}`;
const APP_SHELL=["./","./index.html","./css/style.css","./js/version.js","./js/app.js","./manifest.webmanifest","./icons/favicon.ico","./icons/icon-76x76.png","./icons/icon-192x192.png","./icons/icon-512x512.png","./data/prices.json","./data/modelo-importacao.csv"];
// v46: cache.add e fetch respeitavam o cache HTTP (o GitHub Pages serve
// os arquivos com max-age=600), então o "network-first" devolvia os
// arquivos antigos e o botão de atualizar nunca funcionava de verdade.
// cache:"reload" força a busca na rede e ainda guarda a resposta fresca.
self.addEventListener("install",event=>event.waitUntil(caches.open(CACHE_NAME).then(cache=>Promise.allSettled(APP_SHELL.map(u=>cache.add(new Request(u,{cache:"reload"}))))).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=="GET"||url.origin!==location.origin)return;
  // Nunca guarda o próprio sw.js no cache de runtime: a checagem de
  // versão do app busca o sw.js publicado e precisa ver o arquivo novo.
  const isSw=url.pathname.endsWith("/sw.js");
  event.respondWith(fetch(event.request,{cache:"reload"}).then(response=>{
    if(response.ok&&!isSw){const copy=response.clone();caches.open(CACHE_NAME).then(cache=>cache.put(event.request,copy))}
    return response;
  }).catch(()=>caches.match(event.request).then(cached=>cached||caches.match("./index.html"))));
});
