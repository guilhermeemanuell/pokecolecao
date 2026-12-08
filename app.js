// A versão vem de version.js (carregado antes deste arquivo) — FONTE ÚNICA.
// Para subir de versão, edite só version.js: o nome do cache do service
// worker, o chip do topo, o rodapé e o selo do Admin derivam dele.
const APP_CACHE_NAME = `pokecolecao-shell-${APP_VERSION}`;
const API_EN = "https://api.tcgdex.net/v2/en";
// v61: as imagens das cartas passam a vir em português. O TCGdex hospeda a
// imagem PT em assets.tcgdex.net/pt/... — o catálogo pt-BR em JSON é só TCG
// Pocket, mas os ARQUIVOS de imagem PT existem para quase todas as cartas
// (confirmado: Fruta Meraçá, Noêmia, Laboratório Metálico, etc.). A URL EN
// vira PT trocando o segmento de idioma. Nem toda carta tem imagem PT
// (coleções muito antigas, ex.: Base Set, nunca foram impressas em PT);
// nesses casos o fallback abaixo volta para EN.
function toPtImageUrl(url){
  const u=String(url||"");
  return u.includes("assets.tcgdex.net/en/")?u.replace("assets.tcgdex.net/en/","assets.tcgdex.net/pt/"):u;
}
function toEnImageUrl(url){
  const u=String(url||"");
  return u.includes("assets.tcgdex.net/pt/")?u.replace("assets.tcgdex.net/pt/","assets.tcgdex.net/en/"):u;
}
// v61: fallback EN quando a carta não tem imagem PT. O evento error de <img>
// não borbulha, mas é capturável na fase de captura; o stopPropagation impede
// que o onerror inline (que cai para o .png) sobrescreva o EN em alta.
document.addEventListener("error",e=>{
  const t=e.target;
  if(t&&t.tagName==="IMG"&&typeof t.src==="string"&&t.src.includes("assets.tcgdex.net/pt/")&&!t.dataset.ptFallback){
    t.dataset.ptFallback="1";
    t.src=toEnImageUrl(t.src);
    if(t.dataset.zoom)t.dataset.zoom=toEnImageUrl(t.dataset.zoom);
    e.stopPropagation();
  }
},true);
const API_PTBR = "https://api.tcgdex.net/v2/pt-br";
const DB_KEY = "pokecolecao.collection.v1";
let cameraStream = null;
let capturedDataUrl = "";
let scanTimer = null;
let scanBusy = false;
let ocrWorker = null;
let lastLiveText = "";
let lastLiveScanAt = 0;
let liveRecognitionEnabled = false;
let stableLiveText = "";
let stableLiveCount = 0;
let liveVotes = []; // v37: últimas leituras ao vivo {key, card, at} — confirmação por votação, não por 2 leituras idênticas seguidas
let lastAmbiguousKey = ""; // v38: impressões mostradas no momento (evita re-renderizar a lista a cada ciclo)
let liveCandidatesShown = false; // v38: a lista de impressões foi mostrada pela leitura ao vivo
let liveReadCount = 0;
// v33: scan contínuo com fila + borda adaptativa (OpenCV.js).
let scanQueue = []; // {card, qty, queuedAt}
let scanQueueBlockedKey = ""; // id|lang da última carta enfileirada (evita duplicar a mesma carta ainda em quadro)
let cvReady = false, cvLoading = false, cvFailed = false;
let overlayTimer = null, lastQuad = null, quadStableCount = 0, lockedQuad = null, lastQuadAt = 0;
let selectedMypPrice = null;
// v63: estas 3 tabelas PRECISAM ficar aqui no topo, antes de
// "let collection = loadCollection()". A v62 declarou elas no fim do
// arquivo (linha ~2407) e o loadCollection() — que roda na linha 55 e
// chama ptDisplayName() — tentava ler CARD_EN_PT antes dele existir
// (zona morta temporal do const). O erro caía no catch do loadCollection,
// que devolvia [] e a coleção aparecia vazia. As cartas não foram
// apagadas do aparelho; só não estavam carregando.

const CARD_EN_PT={
 "full metal lab":"Laboratório Metálico","haban berry":"Fruta Meraçá","bug catching set":"Kit Caça-inseto","explorer s guidance":"Liderança do Explorador","nemona":"Noêmia","professor s research":"Pesquisa de Professores","larry s skill":"Talento do Lauro","lacey":"Tarsila","black belt s training":"Treino de Faixa Preta","glass trumpet":"Trompete de Vidro","briar":"Urzy","scream tail":"Cauda Brado","alolan geodude":"Geodude de Alola","alolan golem":"Golem de Alola","great tusk":"Presa Grande","galarian stunfisk":"Stunfisk de Galar",
 "fan rotom":"Rotom Ventilador","heat rotom":"Rotom Calor","wash rotom":"Rotom Lavagem","frost rotom":"Rotom Gelo","mow rotom":"Rotom Corte"
};
// Nome do treinador em PT (escrito certo, com acento) + preposição.
// A chave é o nome em inglês normalizado, como sai de normalize().
const TRAINER_EN_PT={
 "team rocket":{pt:"Equipe Rocket",prep:"da"},"misty":{pt:"Misty",prep:"da"},"sabrina":{pt:"Sabrina",prep:"da"},"brock":{pt:"Brock",prep:"do"},"erika":{pt:"Erika",prep:"da"},"giovanni":{pt:"Giovanni",prep:"do"},"koga":{pt:"Koga",prep:"do"},"blaine":{pt:"Blaine",prep:"do"},"lt surge":{pt:"Tenente Surge",prep:"do"},"janine":{pt:"Janine",prep:"da"},"lance":{pt:"Lance",prep:"do"},"bruno":{pt:"Bruno",prep:"do"},"lorelei":{pt:"Lorelei",prep:"da"},"agatha":{pt:"Agatha",prep:"da"},"will":{pt:"Will",prep:"do"},"karen":{pt:"Karen",prep:"da"},"falkner":{pt:"Falkner",prep:"do"},"bugsy":{pt:"Bugsy",prep:"do"},"whitney":{pt:"Whitney",prep:"da"},"morty":{pt:"Morty",prep:"do"},"chuck":{pt:"Chuck",prep:"do"},"jasmine":{pt:"Jasmine",prep:"da"},"pryce":{pt:"Pryce",prep:"do"},"clair":{pt:"Clair",prep:"da"},"roxanne":{pt:"Roxanne",prep:"da"},"brawly":{pt:"Brawly",prep:"do"},"wattson":{pt:"Wattson",prep:"do"},"flannery":{pt:"Flannery",prep:"da"},"norman":{pt:"Norman",prep:"do"},"winona":{pt:"Winona",prep:"da"},"tate":{pt:"Tate",prep:"do"},"liza":{pt:"Liza",prep:"da"},"wallace":{pt:"Wallace",prep:"do"},"sidney":{pt:"Sidney",prep:"do"},"phoebe":{pt:"Phoebe",prep:"da"},"glacia":{pt:"Glacia",prep:"da"},"drake":{pt:"Drake",prep:"do"},"steven":{pt:"Steven",prep:"do"},
 "cynthia":{pt:"Cíntia",prep:"da"},"ethan":{pt:"Ethan",prep:"do"},"arven":{pt:"Arven",prep:"do"},"marnie":{pt:"Marnie",prep:"da"},"n":{pt:"N",prep:"do"},"nemona":{pt:"Noêmia",prep:"da"},"lacey":{pt:"Tarsila",prep:"da"},"larry":{pt:"Lauro",prep:"do"},"briar":{pt:"Urzy",prep:"da"}
};
const REGION_EN_PT={galarian:"Galar",alolan:"Alola",hisuian:"Hisui",paldean:"Paldea"};

let collection = loadCollection();
let toastTimer;
const MYP_LIMIT = 10;
const MYP_WINDOW_MS = 60_000;
const MYP_USAGE_KEY = "pokecolecao.mypcards.requests.v1";
const MYP_API = "https://mypcards.com/api/v1";
let mypTicker = null;

// --- Preço ao vivo via proxy Cloudflare Workers (v11, sem token) ---
// O usuário cola a URL do Worker em Scanner (campo "Proxy Cloudflare") e
// ela fica salva só no navegador dele (localStorage). Sem URL configurada,
// o comportamento continua o da v10: GitHub Actions primeiro, depois a
// tentativa direta no MYP (que pode falhar por CORS/403). Com o proxy, a
// tentativa ao vivo passa pelo Worker — servidor para servidor, sem CORS.
// O GitHub Actions continua como reserva e não muda.
const PROXY_URL_KEY = "pokecolecao.proxy.url.v1";
let proxyUrl = (localStorage.getItem(PROXY_URL_KEY) || "").trim();
let lastMypViaProxy = false;
function getProxyUrl(){ return proxyUrl; }
function setProxyUrl(url){
  proxyUrl = String(url || "").trim().replace(/\/+$/, "");
  if(proxyUrl) localStorage.setItem(PROXY_URL_KEY, proxyUrl);
  else localStorage.removeItem(PROXY_URL_KEY);
  return proxyUrl;
}
function proxyPriceUrl(name){
  if(!proxyUrl) return null;
  return `${proxyUrl}/?nome=${encodeURIComponent(name)}`;
}

// --- Preços via GitHub Actions (v10) ---
// O robô (update-prices.mjs, no GitHub Actions) grava prices.json na raiz do
// repositório. O PWA lê esse arquivo na mesma origem, sem CORS, e usa-o como
// cotação principal. Sem prices.json (ou sem preço nele), o comportamento da
// v9 continua: tentativa ao vivo no MYP + preço manual.
let ghPricesCache = null, ghPricesLoaded = false, ghPricesPromise = null;
async function loadGhPrices(){
  if(ghPricesLoaded)return ghPricesCache;
  if(ghPricesPromise)return ghPricesPromise;
  ghPricesPromise=(async()=>{
    try{
      const r=await fetch("./prices.json",{cache:"no-store"});
      if(!r.ok)throw new Error("prices.json indisponível");
      const data=await r.json();
      const list=Array.isArray(data?.prices)?data.prices:[];
      const byId=new Map(),byName=new Map();
      list.forEach(p=>{
        if(p.id)byId.set(String(p.id),p);
        const k=normalize(p.name||"")+"|"+stripZeros(p.localId||"");
        if(k!=="|"&&!byName.has(k))byName.set(k,p);
      });
      ghPricesCache={updatedAt:data.updatedAt||null,updatedAtMs:data.updatedAt?Date.parse(data.updatedAt):null,byId,byName};
    }catch{ghPricesCache=null}
    ghPricesLoaded=true;
    return ghPricesCache;
  })();
  return ghPricesPromise;
}
function findGhPrice(cache,card){
  if(!cache||!card)return null;
  const entry=(card.id?cache.byId.get(String(card.id)):null)||cache.byName.get(normalize(card.name||"")+"|"+stripZeros(card.localId||""))||null;
  if(!entry)return null;
  return {entry,updatedAt:cache.updatedAt,updatedAtMs:cache.updatedAtMs};
}
function formatGhUpdated(iso){
  if(!iso)return "";
  const d=new Date(iso);if(Number.isNaN(d.getTime()))return "";
  return d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});
}
// Ao iniciar, preenche a cotação das cartas salvas que ainda não têm preço,
// usando o levantamento do GitHub Actions. Preço manual ou já registrado
// nunca é sobrescrito.
async function applyGhPricesToCollection(){
  const cache=await loadGhPrices();if(!cache)return false;
  let changed=false;
  collection.forEach(c=>{
    const hasPrice=c.referencePrice!==null&&c.referencePrice!==undefined&&c.referencePrice!==""&&Number.isFinite(Number(c.referencePrice));
    if(hasPrice)return;
    const found=findGhPrice(cache,c);
    if(found&&found.entry&&(found.entry.min_price!=null||found.entry.avg_price!=null)){
      c.referencePrice=found.entry.min_price??found.entry.avg_price??null;
      c.referenceAvgPrice=found.entry.avg_price??null;
      c.mypInternalCode=found.entry.myp_internal_code??null;
      c.mypCardCode=found.entry.myp_card_code??null;
      c.mypEditionCode=found.entry.myp_edition_code??null;
      c.priceUpdatedAt=found.updatedAtMs||Date.now();
      c.priceSource="MYP Cards (GitHub Actions)";
      changed=true;
    }
  });
  if(changed)saveCollection();
  return changed;
}
// Preço manual da carta (número) ou null. Vai no collection.json para o robô
// saber quais cartas têm preço digitado à mão e conferi-las todo dia.
function manualPriceOf(c){
  if(!c||c.priceSource!=="Manual")return null;
  const n=Number(c.referencePrice);
  return c.referencePrice!==null&&c.referencePrice!==""&&Number.isFinite(n)?n:null;
}
function exportCollection(){
  if(!collection.length){showToast("Nenhuma carta na coleção para exportar.");return}
  const byKey=new Map();
  collection.forEach(c=>{
    const k=`${c.id||""}|${normalize(c.name||"")}|${stripZeros(c.localId||"")}`;
    const manual=manualPriceOf(c);
    const prev=byKey.get(k);
    if(prev){if(prev.manualPrice==null&&manual!=null)prev.manualPrice=manual;return}
    byKey.set(k,{id:c.id||"",name:c.name||"",localId:c.localId||"",setTotal:c.setTotal??null,setName:c.setName||"",lang:c.lang||"pt-br",manualPrice:manual});
  });
  const data=[...byKey.values()];
  const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download="collection.json";document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  const nManual=data.filter(d=>d.manualPrice!=null).length;
  showToast(`collection.json exportado com ${data.length} ${data.length===1?"carta":"cartas"}${nManual?` (${nManual} com preço manual para conferência)`:""}.`);
}

// --- Conferência diária de preços manuais ---
// O robô (update-prices.mjs) consulta TODAS as cartas do collection.json —
// as de preço manual primeiro — e grava prices.json com a data (updatedAt).
// Aqui o app compara: se o catálogo do MYP passou a ter cotação para uma carta
// cujo preço foi digitado à mão ANTES desse levantamento, a cotação do catálogo
// substitui o valor manual (o valor manual antigo fica guardado em
// manualPriceBackup). Se o catálogo ainda não tem preço, o manual é mantido e
// só se registra a data da conferência (manualCheckedAt).
async function reconcileManualPrices(){
  const cache=await loadGhPrices();if(!cache||!cache.updatedAtMs)return 0;
  let replaced=0,checked=0;
  collection.forEach(c=>{
    if(c.priceSource!=="Manual")return;
    if(Number(c.priceUpdatedAt)>=cache.updatedAtMs)return;   // manual mais novo que o levantamento: ainda não foi conferido
    if(c.manualCheckedAt===cache.updatedAtMs)return;          // este levantamento já foi aplicado
    const found=findGhPrice(cache,c);
    if(!found||!found.entry)return;                           // carta fora do collection.json do robô: não conferida
    const e=found.entry,catalog=e.min_price??e.avg_price??null;
    if(catalog!=null&&Number.isFinite(Number(catalog))&&Number(catalog)>0){
      c.manualPriceBackup=Number(c.referencePrice);
      c.referencePrice=Number(catalog);
      c.referenceAvgPrice=e.avg_price??null;
      c.mypInternalCode=e.myp_internal_code??null;
      c.mypCardCode=e.myp_card_code??null;
      c.mypEditionCode=e.myp_edition_code??null;
      c.priceUpdatedAt=cache.updatedAtMs;
      c.priceSource="MYP Cards (GitHub Actions)";
      c.manualCheckedAt=cache.updatedAtMs;
      replaced++;
    }else{
      c.manualCheckedAt=cache.updatedAtMs;                    // conferido: continua sem cotação no catálogo
      checked++;
    }
  });
  if(replaced||checked)saveCollection();
  if(replaced)showToast(`${replaced} ${replaced===1?"preço manual substituído":"preços manuais substituídos"} por cotação do MYP Cards.`);
  return replaced;
}
// Mantém o app aberto por dias em dia com o levantamento diário: ao voltar
// para a aba, relê o prices.json no máximo a cada 6 horas.
const GH_RECHECK_KEY="pokecolecao.prices.recheckAt.v1";
async function refreshGhPricesIfStale(force){
  try{
    const last=Number(localStorage.getItem(GH_RECHECK_KEY))||0;
    if(!force&&Date.now()-last<6*3600*1000)return;
    localStorage.setItem(GH_RECHECK_KEY,String(Date.now()));
    ghPricesLoaded=false;ghPricesPromise=null;ghPricesCache=null;
    await loadGhPrices();
    await applyGhPricesToCollection();
    await reconcileManualPrices();
  }catch{}
}

// ==================== v15: importação de CSV ====================
// O CSV é reconhecido no catálogo TCGdex e cotado nesta ordem:
// (1) prices.json do GitHub Actions; (2) ao vivo via proxy/MYP, com fila
// sequencial e ~7s entre consultas (limite gratuito de 10/min); (3) preço
// manual da linha; (4) "Sem cotação". Nenhum preço é inventado.
const CSV_LIVE_DELAY_MS=7000;
function parseCsvText(text){
  const clean=String(text||"").replace(/^\uFEFF/,"").replace(/\r\n/g,"\n").replace(/\r/g,"\n");
  const lines=clean.split("\n").filter(l=>l.trim()!=="");
  if(!lines.length)return [];
  const countOutsideQuotes=(line,ch)=>{let n=0,inQ=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"')inQ=!inQ;else if(c===ch&&!inQ)n++}return n};
  const delim=countOutsideQuotes(lines[0],";")>countOutsideQuotes(lines[0],",")?";":",";
  const rows=[];let row=[],field="",inQ=false;
  for(let i=0;i<clean.length;i++){
    const c=clean[i];
    if(inQ){
      if(c==='"'){if(clean[i+1]==='"'){field+='"';i++}else inQ=false}
      else field+=c;
    }else if(c==='"'&&field===""){inQ=true}
    else if(c===delim){row.push(field);field=""}
    else if(c==="\n"){row.push(field);rows.push(row);row=[];field=""}
    else field+=c;
  }
  if(field!==""||row.length){row.push(field);rows.push(row)}
  return rows.filter(r=>r.some(v=>String(v||"").trim()!==""));
}
const CSV_HEADER_MAP={nome:"name",name:"name",carta:"name",card:"name",cardname:"name",nomedacarta:"name",pokemon:"name",cartapokemon:"name",nomedocard:"name",namecard:"name",colecao:"setName",set:"setName",setname:"setName",expansao:"setName",expansion:"setName",expansionname:"setName",nomedaexpansao:"setName",edicao:"setName",edition:"setName",serie:"setName",numero:"localId",number:"localId",localid:"localId",numerodacarta:"localId",no:"localId",n:"localId",num:"localId",quantidade:"quantity",quantity:"quantity",qty:"quantity",qtd:"quantity",condicao:"condition",condition:"condition",estado:"condition",idioma:"lang",language:"lang",lang:"lang",preco:"manualPrice",precomanual:"manualPrice",price:"manualPrice",valor:"manualPrice",acabamento:"finish",finish:"finish",foil:"finish",holo:"finish"};
// v18: limpeza do nome da carta vindo do CSV, antes do reconhecimento.
// Remove parênteses no final ("Golduck (SV03.5)", "Mienshao (White
// Flare)"), sufixos comuns separados por " - " (" - Reverse Holo",
// " - Holo", " - Normal", " - Foil", " - 1st Edition") e aspas soltas.
// O nome exibido na coleção continua sendo o do catálogo (displayName).
function cleanCsvName(raw){
  let s=String(raw??"").trim().replace(/^"+|"+$/g,"").trim();
  s=s.replace(/\s*\([^)]*\)\s*$/,"").trim();
  s=s.replace(/\s+-\s+(reverse holo|reverse|holo|foil|non-holo|non holo|normal|1st edition|unlimited)\s*$/i,"").trim();
  return s;
}
function parseCsvRows(text){
  const raw=parseCsvText(text);
  if(!raw.length)return [];
  const headerKey=h=>CSV_HEADER_MAP[normalize(h).replace(/[\s_]+/g,"")]||null;
  const first=raw[0].map(headerKey);
  const hasHeader=first.some(k=>k==="name")||first.filter(Boolean).length>=2;
  const rows=hasHeader?raw.slice(1):raw;
  const colMap=hasHeader?first:null;
  // v18: cabeçalho do nome não reconhecido (ex.: uma coluna estranha que
  // não está no mapa): se a primeira coluna da primeira linha de dados
  // contiver texto não numérico, trate-a como o nome da carta.
  if(hasHeader&&colMap&&!colMap.includes("name")&&rows.length){
    const firstCell=String(rows[0][0]??"").trim();
    if(/[A-Za-zÀ-ÿ]/.test(firstCell))colMap[0]="name";
  }
  // Preço no CSV: aceita "12,50" e "1.234,56" (BR) e "12.5" (decimal com ponto).
  // Ponto só é separador de milhar quando há vírgula, vários pontos, ou
  // exatamente 3 dígitos depois dele ("1.234" = 1234).
  const parsePrice=v=>{const s=String(v??"").trim().replace(/\s/g,"");if(!s)return null;let n;
    if(s.includes(","))n=parseFloat(s.replace(/\./g,"").replace(",","."));
    else if((s.match(/\./g)||[]).length>1)n=parseFloat(s.replace(/\./g,""));
    else if(/^\d+\.\d{3}$/.test(s))n=parseFloat(s.replace(".",""));
    else n=parseFloat(s);
    return Number.isFinite(n)&&n>=0?n:null};
  return rows.map(cells=>{
    const get=f=>{if(!colMap)return "";const i=colMap.indexOf(f);return i>=0?(cells[i]??""):""};
    const pos=hasHeader?null:cells;
    const name=cleanCsvName(hasHeader?get("name"):pos[0]||"");
    const setName=(hasHeader?get("setName"):pos[1]||"").trim();
    // v16: o número aceita "055 / 165", "055/165", "055" ou "55".
    // parseCardNumber separa o número da carta do total da coleção.
    const numParsed=parseCardNumber(hasHeader?get("localId"):pos[2]||"");
    const localId=numParsed.localId;
    const qRaw=hasHeader?get("quantity"):pos[3]||"";
    const q=Math.floor(Number(String(qRaw).replace(",",".")));
    const condRaw=(hasHeader?get("condition"):pos[4]||"").trim().toUpperCase();
    const langRaw=(hasHeader?get("lang"):pos[5]||"").trim().toLowerCase();
    return {name,setName,localId,setTotal:numParsed.total,quantity:Number.isFinite(q)&&q>0?q:1,condition:["NM","LP","MP","HP","DM"].includes(condRaw)?condRaw:"NM",lang:langRaw.startsWith("en")?"en":"pt-br",manualPrice:parsePrice(hasHeader?get("manualPrice"):""),finish:normalizeFinish(hasHeader?get("finish"):pos[6]||"")};
  }).filter(r=>r.name);
}
function buildCsvCatalogIndex(cards){
  const byId=new Map();
  for(const c of cards||[]){
    if(!c||!c.id)continue;
    let e=byId.get(c.id);
    if(!e){e={id:c.id,localIds:new Set(),names:new Map()};byId.set(c.id,e)}
    if(c.localId)e.localIds.add(stripZeros(c.localId));
    if(c.name)e.names.set(c.lang||"en",c.name);
  }
  const byName=new Map();
  for(const e of byId.values()){
    // v53: a mesma carta em EN e pt-BR tem o mesmo nome normalizado —
    // sem dedupar, ela entrava 2x na lista daquele nome (Exeggcute 001
    // tinha 11 candidatas em vez de 9) e empurrava a certa para baixo.
    const keys=new Set([...e.names.values()].map(n=>normalize(n)).filter(Boolean));
    for(const k of keys){
      if(!byName.has(k))byName.set(k,[]);
      byName.get(k).push(e);
    }
  }
  return {byId,byName};
}
function scoreCsvName(entry,nameNorm){
  let best=0;
  for(const n of entry.names.values()){
    // v20: compara o nome da linha com TODAS as variantes do nome do
    // catálogo (PT e EN) — ex.: "houndour da equipe rocket" casa com
    // "team rocket s houndour" via trainerNameVariants.
    for(const nn of nameVariants(n)){
      if(nn===nameNorm)return 100;
      const d=levenshtein(nn,nameNorm);
      if(d===1&&nn.length>=6)best=Math.max(best,80);
      else if(d===2&&nn.length>=9)best=Math.max(best,65);
      const ts=tokenSimilarity(nn,nameNorm);
      if(ts>=67)best=Math.max(best,70);
    }
  }
  return best;
}
// v18: busca de entradas do catálogo por nome (exato ou aproximação
// forte, distância 1 ou 2 com nome longo). Devolve {entries,score}.
function csvFindNameEntries(nameNorm,index){
  // v20: além do nome, busca também cada variante de treinador (PT<->EN);
  // a primeira variante que casar exatamente vale como nome exato (100).
  const variants=nameVariants(nameNorm);
  for(const v of variants){
    const exact=index.byName.get(v)||[];
    if(exact.length)return {entries:exact,score:100};
  }
  let best=null,bestScore=0;
  for(const [k,list] of index.byName){
    for(const v of variants){
      if(k[0]!==v[0]||Math.abs(k.length-v.length)>2)continue;
      const d=levenshtein(k,v);
      const s=d===1&&k.length>=6?80:d===2&&k.length>=9?65:0;
      if(s>bestScore){bestScore=s;best=list}
    }
    // v20: similaridade por tokens como desempate — nomes de treinador
    // invertidos têm Levenshtein enorme, mas compartilham os tokens.
    const ts=tokenSimilarity(k,nameNorm);
    if(ts>=67&&bestScore<70){bestScore=70;best=list}
  }
  return {entries:best||[],score:bestScore};
}
async function recognizeCsvRow(row,index){
  const nameNorm=normalize(cleanCsvName(row.name));
  if(!nameNorm)return null;
  const {entries,score}=csvFindNameEntries(nameNorm,index);
  if(entries.length){
    const rec=await pickCsvEntry(entries,row,score);
    if(rec)return rec;
    // Nome casou mas o número não: tenta o fallback por número+total.
    return recognizeByNumberTotal(row,index);
  }
  // Nome não reconhecido nem por aproximação: tenta pelo número+total.
  return recognizeByNumberTotal(row,index);
}
// v18: fallback por número + total da coleção. Cobre nomes com erro
// forte, nomes em português diferentes do inglês e nomes abreviados,
// desde que o número e o total estejam certos (ex.: "055 / 165").
// Aceita somente se houver EXATAMENTE 1 candidata com esse número e
// esse total; com mais de 1 é ambíguo e não aceita. Máx. 5 candidatas
// consultadas, preferindo as de nome mais parecido com o da linha.
async function recognizeByNumberTotal(row,index){
  if(!row.localId||row.setTotal==null)return null;
  const num=stripZeros(row.localId);
  const nameNorm=normalize(cleanCsvName(row.name));
  const cands=[...index.byId.values()].filter(e=>e.localIds.has(num));
  if(!cands.length)return null;
  // v20: ordena por similaridade por TOKENS (não por Levenshtein puro).
  // "houndour da equipe rocket" vs "team rocket s houndour" tem
  // Levenshtein enorme (a carta certa pontuava 0 e ficava fora das 5
  // primeiras), mas compartilha os tokens {houndour, rocket} e sobe para
  // o topo. Compara todas as variantes (PT e EN) dos dois lados.
  const byNameSim=e=>{
    let best=0;
    const rowVariants=nameVariants(nameNorm);
    for(const n of e.names.values()){
      for(const catVariant of nameVariants(n)){
        for(const rowVariant of rowVariants){
          if(catVariant===rowVariant)return 100;
          best=Math.max(best,tokenSimilarity(catVariant,rowVariant));
        }
      }
    }
    return best;
  };
  cands.sort((a,b)=>byNameSim(b)-byNameSim(a));
  const matches=[];
  for(const e of cands.slice(0,10)){
    const det=await fetchCardDetail(API_EN,e.id);
    if(!det)continue;
    const t=det.set?.printedTotal??det.set?.cardCount?.official;
    if(Number(t)===Number(row.setTotal))matches.push(e);
  }
  if(matches.length!==1)return null;
  return {entry:matches[0],nameScore:40,numberMatch:true,setMismatch:false,ambiguous:false,totalMatch:true,numberFallback:true};
}
// v18: motivo do não reconhecimento, para mostrar por linha no resumo
// e no relatório final (em vez de uma lista sem explicação).
function csvUnrecognizedReason(row,index){
  const nameNorm=normalize(cleanCsvName(row.name));
  if(!nameNorm)return "nome vazio";
  const {entries,score}=csvFindNameEntries(nameNorm,index);
  if(!entries.length||score<65)return "nome não encontrado no catálogo";
  if(row.localId&&!entries.some(e=>e.localIds.has(stripZeros(row.localId))))return "número não encontrado para esse nome";
  return "não reconhecido — confira nome e número";
}
async function pickCsvEntry(entries,row,nameScore){
  const withNum=row.localId?entries.filter(e=>e.localIds.has(stripZeros(row.localId))):entries;
  // v18: número informado mas nenhuma candidata tem esse número — NÃO
  // cai para a primeira entrada (importaria a impressão errada). Retorna
  // null e o reconhecimento tenta o fallback por número+total.
  if(row.localId&&!withNum.length)return null;
  const pool=withNum.length?withNum:entries;
  const sorted=[...pool].sort((a,b)=>a.id.localeCompare(b.id));
  const numberMatch=!!(row.localId&&sorted[0].localIds.has(stripZeros(row.localId)));
  const total=row.setTotal??null;
  // v16: a coleção é OPCIONAL — com ela em branco, o reconhecimento funciona
  // com nome + número e cai no primeiro candidato. O total da coleção
  // (ex.: o 165 de "055 / 165") é usado como desempate: quando há várias
  // impressões com o mesmo nome e número, o detalhe de cada candidata é
  // consultado e a que tiver o total igual ao informado é preferida.
  if(!row.setName&&total==null)return {entry:sorted[0],nameScore,numberMatch,setMismatch:false,ambiguous:sorted.length>1,totalMatch:false};
  let totalOnly=null,setOnly=null;
  // v53: checa TODAS as candidatas com o número, não só as 5 primeiras.
  // Exeggcute 001 tem 9 impressões com esse número; a certa (Prismatic
  // Evolutions, 001/131, sv08.5-001) era a 7ª em ordem de id, fora das 5
  // primeiras — nunca era conferida, e o sistema aplicava a 1ª da lista
  // (30th-001), então "Atualizar imagem" reaplicava a imagem errada e
  // parecia não fazer nada. O detalhe de cada candidata é consultado até
  // achar o total/coleção; sem número, o pool é o nome inteiro, mas o
  // retorno antecipado acima já cobre o caso sem coleção e sem total.
  for(const e of sorted){
    const det=await fetchCardDetail(API_EN,e.id);
    if(!det)continue;
    const detTotal=det.set?.printedTotal??det.set?.cardCount?.official;
    const totalMatch=total!=null&&Number(detTotal)===Number(total);
    // v53: a coleção digitada pode estar em português — compara também
    // com a forma em inglês (ex.: "Evoluções Prismáticas" = "Prismatic
    // Evolutions"). Sem isso, Exeggcute 001/131 caía no total 131 de
    // outra coleção (Forbidden Light, também com 131 cartas).
    const setMatch=!!row.setName&&(normalize(det.set?.name||"")===normalize(row.setName)||normalize(det.set?.name||"")===normalize(setNameEn(row.setName)));
    if(totalMatch&&(!row.setName||setMatch))return {entry:e,nameScore,numberMatch:!!(row.localId&&e.localIds.has(stripZeros(row.localId))),setMismatch:false,ambiguous:false,totalMatch:true};
    if(totalMatch&&!totalOnly)totalOnly=e;
    if(setMatch&&!setOnly)setOnly=e;
  }
  if(totalOnly)return {entry:totalOnly,nameScore,numberMatch:!!(row.localId&&totalOnly.localIds.has(stripZeros(row.localId))),setMismatch:!!row.setName,ambiguous:false,totalMatch:true};
  if(setOnly)return {entry:setOnly,nameScore,numberMatch:!!(row.localId&&setOnly.localIds.has(stripZeros(row.localId))),setMismatch:false,ambiguous:false,totalMatch:false};
  return {entry:sorted[0],nameScore,numberMatch,setMismatch:!!row.setName,ambiguous:sorted.length>1,totalMatch:false};
}
function csvStatus(t){const el=$("csv-status");if(el)el.textContent=t||""}
function openCsvDialog(title,html){
  const t=$("csv-dialog-title");if(t)t.textContent=title;
  const c=$("csv-dialog-content");if(c)c.innerHTML=html;
  const d=$("csv-dialog");if(d){if(d.open)d.close();d.showModal()}
}
async function handleCsvFile(file){
  let text="";try{text=await file.text()}catch{showToast("Não foi possível ler esse arquivo.");return}
  const rows=parseCsvRows(text);
  if(!rows.length){
    // v18: mostra os cabeçalhos lidos, para o usuário ver o que o app
    // entendeu (ou não) do arquivo — em vez de um erro genérico.
    const headers=(parseCsvText(text)[0]||[]).map(h=>String(h??"").trim()).filter(Boolean);
    const msg=headers.length?`Nenhuma linha válida no CSV. Cabeçalhos encontrados: ${headers.join(" | ")} — o nome não foi identificado. Use o modelo (nome,colecao,numero,quantidade,condicao,idioma).`:"Nenhuma linha válida no CSV. Baixe o modelo e confira o formato.";
    showToast(msg);csvStatus(msg);return;
  }
  csvStatus(`Lendo ${rows.length} linhas do CSV…`);
  let catalog=[];
  try{catalog=await getCatalogCards()}catch(err){
    // v18: diz qual catálogo falhou (getCatalogCards inclui o detalhe
    // na mensagem), em vez de deixar o usuário achando que as cartas
    // não existem.
    const msg=err&&err.message?err.message:"Não foi possível carregar o catálogo para reconhecer as cartas. Tente de novo com internet.";
    showToast(msg);csvStatus(msg);return;
  }
  const index=buildCsvCatalogIndex(catalog);
  const recognized=[],unrecognized=[];
  for(let i=0;i<rows.length;i++){
    csvStatus(`Reconhecendo ${i+1}/${rows.length}…`);
    const rec=await recognizeCsvRow(rows[i],index);
    if(!rec){unrecognized.push({...rows[i],_reason:csvUnrecognizedReason(rows[i],index)});continue}
    const display=ptDisplayName(rec.entry.names.get(rows[i].lang)||cleanCsvName(rows[i].name)||rec.entry.names.get("en")||rec.entry.names.get("pt-br"));
    recognized.push({row:rows[i],entry:rec.entry,displayName:display,numberMatch:rec.numberMatch,setMismatch:rec.setMismatch,ambiguous:rec.ambiguous,totalMatch:rec.totalMatch,numberFallback:!!rec.numberFallback});
  }
  csvStatus("");
  if(!recognized.length){
    // v58: as linhas não reconhecidas ficam guardadas em Coleção >
    // Cartas não encontradas, para corrigir depois.
    recordCsvUnrecognized(unrecognized);
    openCsvDialog("Importar CSV",`<p class="hint">Nenhuma das ${rows.length} linhas foi reconhecida com segurança. Confira os nomes (devem ser iguais aos do catálogo) e tente de novo. A coleção em branco não impede a importação — basta nome + número.</p><p class="hint">As ${unrecognized.length} linhas não reconhecidas foram guardadas em <strong>Coleção → Cartas não encontradas</strong> (no fim da visualização Padrão), onde dá para procurar a imagem ou adicionar cada uma à mão.</p><ul class="csv-list">${unrecognized.map(r=>`<li>${escapeHtml(r.name)}${r.localId?` · nº ${escapeHtml(formatCardNumber(r)||"")}`:""}${r._reason?` — <em>${escapeHtml(r._reason)}</em>`:""}</li>`).join("")}</ul><div class="dialog-actions"><button class="primary-btn" id="csv-close" type="button">Fechar</button></div>`);
    $("csv-close").onclick=()=>$("csv-dialog").close();return;
  }
  const overLimit=rows.length>100;
  openCsvDialog("Confirmar importação",`
    <p class="hint">CSV com <strong>${rows.length} linhas</strong>: <strong>${recognized.length} reconhecidas</strong> e <strong>${unrecognized.length} não reconhecidas</strong> (não serão importadas). Cartas que já existem na coleção terão a quantidade somada, em vez de duplicar. <strong>A coleção em branco não impede a importação</strong> — o reconhecimento funciona com nome + número; a coleção e o total (ex.: o 165 de "055 / 165") só servem para confirmar qual impressão é, quando há mais de uma.</p>
    ${overLimit?`<p class="hint admin-warn">CSV grande: a cotação ao vivo respeita o limite de 10 consultas por minuto do MYP, então pode levar vários minutos para cotar todas — o prices.json do GitHub Actions cobre primeiro o que já estiver cotado.</p>`:""}
    <ul class="csv-list">${recognized.slice(0,10).map(r=>`<li>${escapeHtml(r.displayName)} · ${escapeHtml(r.row.setName||"coleção não informada")} · nº ${escapeHtml(formatCardNumber(r.row)||"—")} · ${r.row.quantity}x${r.numberFallback?` · <em>reconhecida pelo número ${escapeHtml(formatCardNumber(r.row)||"")}, nome não conferiu</em>`:""}${r.totalMatch&&!r.numberFallback?" · <em>impressão confirmada pelo total da coleção</em>":""}${r.setMismatch?" · <em>coleção não confirmada no catálogo</em>":""}${r.ambiguous?" · <em>mais de uma impressão com esse nome e número — coleção/total não confirmaram qual é; usando a primeira</em>":""}</li>`).join("")}${recognized.length>10?`<li>…e mais ${recognized.length-10}.</li>`:""}</ul>
    ${unrecognized.length?`<p class="hint">Não reconhecidas:</p><ul class="csv-list">${unrecognized.map(r=>`<li>${escapeHtml(r.name)}${r.localId?` · nº ${escapeHtml(formatCardNumber(r)||"")}`:""}${r._reason?` — <em>${escapeHtml(r._reason)}</em>`:""}</li>`).join("")}</ul>`:""}
    <div class="dialog-actions"><button class="secondary-btn" id="csv-cancel" type="button">Cancelar</button><button class="primary-btn" id="csv-confirm" type="button">Importar ${recognized.length} cartas</button></div>`);
  $("csv-cancel").onclick=()=>$("csv-dialog").close();
  $("csv-confirm").onclick=async()=>{$("csv-dialog").close();await runCsvImport(recognized,unrecognized,rows.length)};
}
// v41: cadastro manual de uma carta (poucas cartas, sem CSV) — usa o mesmo
// reconhecimento do CSV: nome + número (+ coleção e total, quando informados).
// Se encontrar, abre a ficha de confirmação; se não, guarda a linha em
// Coleção > Cartas não encontradas (v58).
async function manualSearchCard(){
  const name=($("manual-name").value||"").trim();
  const setName=($("manual-set").value||"").trim();
  const numParsed=parseCardNumber($("manual-number").value||"");
  const status=$("manual-status");
  const setStatus=t=>{if(status)status.textContent=t||""};
  if(name.length<3){setStatus("Digite ao menos 3 letras do nome da carta.");return}
  const row={name:cleanCsvName(name),setName,localId:numParsed.localId,setTotal:numParsed.total,quantity:Math.max(1,Number($("manual-qty").value)||1),condition:$("manual-condition").value,lang:$("manual-lang").value,manualPrice:null};
  setStatus("Buscando no catálogo…");
  const btn=$("manual-search");if(btn)btn.disabled=true;
  try{
    const catalog=await getCatalogCards();
    const index=buildCsvCatalogIndex(catalog);
    const rec=await recognizeCsvRow(row,index);
    if(!rec){
      recordCsvUnrecognized([{...row,_reason:csvUnrecognizedReason(row,index)}]);
      setStatus(`Não encontramos “${name}” no catálogo. A carta foi guardada em Coleção → Cartas não encontradas (no fim da visualização Padrão) — lá dá para procurar a imagem ou adicionar à mão.`);
      return;
    }
    const display=ptDisplayName(rec.entry.names.get(row.lang)||cleanCsvName(row.name)||rec.entry.names.get("en")||rec.entry.names.get("pt-br"));
    const det=await fetchBestDetail(rec.entry.id);
    const card=det?{...det,lang:row.lang,displayName:display,numberMatch:rec.numberMatch}:{id:rec.entry.id,name:display,set:{name:row.setName},localId:row.localId,setTotal:row.setTotal};
    if(card.displayName)card.name=card.displayName;
    setStatus("");
    $("manual-name").value="";$("manual-number").value="";
    openAddDialog(card,{quantity:row.quantity,condition:row.condition});
  }catch(err){
    setStatus(err&&err.message?err.message:"Não foi possível buscar no catálogo. Tente de novo com internet.");
  }finally{
    if(btn)btn.disabled=false;
  }
}
async function runCsvImport(recognized,unrecognized,totalRows){
  // v40: as linhas não reconhecidas ficam guardadas em Administração >
  // Cartas não reconhecidas, para corrigir depois.
  recordCsvUnrecognized(unrecognized);
  const ghCache=await loadGhPrices().catch(()=>null);
  let newCount=0,mergedCount=0,noPriceCount=0;
  const pendingLive=[];
  csvStatus(`Buscando dados de ${recognized.length} cartas…`);
  const detailed=[];
  for(let i=0;i<recognized.length;i+=4){
    csvStatus(`Buscando dados ${Math.min(i+4,recognized.length)}/${recognized.length}…`);
    const chunk=await Promise.all(recognized.slice(i,i+4).map(async r=>{
      const det=await fetchBestDetail(r.entry.id);
      return {...r,detail:det};
    }));
    detailed.push(...chunk);
  }
  for(const r of detailed){
    const det=r.detail;
    // v16: o total da coleção vem do detalhe do catálogo quando houver
    // (set.printedTotal / cardCount.official); senão, do número do CSV
    // ("055 / 165"). Ele é guardado no item e usado na cotação ao vivo.
    const detTotal=det?.set?.printedTotal??det?.set?.cardCount?.official;
    const setTotal=Number.isFinite(Number(detTotal))&&Number(detTotal)>0?Number(detTotal):(r.row.setTotal??null);
    const cardLike={id:r.entry.id,name:r.displayName,localId:det?.localId||r.row.localId,setName:det?.set?.name||r.row.setName||"",setTotal};
    let price=null,priceSource=null,avg=null,updatedAt=Date.now();
    if(r.row.manualPrice!=null){price=r.row.manualPrice;priceSource="Manual"}
    else if(ghCache){const f=findGhPrice(ghCache,cardLike);if(f&&f.entry&&(f.entry.min_price!=null||f.entry.avg_price!=null)){price=f.entry.min_price??f.entry.avg_price;avg=f.entry.avg_price??null;priceSource="MYP Cards (GitHub Actions)";updatedAt=f.updatedAtMs||Date.now()}}
    const item={id:r.entry.id,lang:r.row.lang,name:r.displayName,setName:cardLike.setName,localId:cardLike.localId,setTotal,image:det?.image?toPtImageUrl(det.image+"/high.webp"):"",quantity:r.row.quantity,condition:r.row.condition,finish:r.row.finish,addedAt:Date.now(),details:det?extractCardDetails(det):null,referencePrice:price,referenceAvgPrice:avg,priceUpdatedAt:updatedAt,priceSource};
    // v20: guarda o nome original da linha do CSV como altName quando ele
    // difere do nome do catálogo (ex.: "Houndour da Equipe Rocket" vs
    // "Team Rocket's Houndour"). O nome exibido continua sendo o do
    // catálogo; o altName só serve para a busca de preço no MYP Cards,
    // que é brasileiro e usa os nomes em português.
    if(r.row.name&&normalize(r.row.name)!==normalize(r.displayName))item.altName=r.row.name;
    const existing=collection.find(c=>itemKey(c)===itemKey(item));
    if(existing){existing.quantity=(Number(existing.quantity)||1)+item.quantity;if(!existing.details&&item.details)existing.details=item.details;if(!existing.image&&item.image)existing.image=item.image;if(!existing.setTotal&&item.setTotal)existing.setTotal=item.setTotal;if(!existing.altName&&item.altName)existing.altName=item.altName;mergedCount++}
    else{collection.push(item);newCount++}
    if(price==null){noPriceCount++;pendingLive.push(collection.find(c=>itemKey(c)===itemKey(item))||item)}
  }
  saveCollection();
  csvStatus("");
  openCsvDialog("Importação concluída",`<p class="hint"><strong>${newCount} cartas novas</strong> importadas e <strong>${mergedCount} quantidades somadas</strong> a cartas que já existiam (de ${totalRows} linhas). ${unrecognized.length?`<strong>${unrecognized.length} não reconhecidas</strong> e não importadas — elas foram guardadas em <strong>Coleção → Cartas não encontradas</strong> (no fim da visualização Padrão), onde dá para procurar a imagem ou adicionar cada uma à mão.`:""}</p><p class="hint">Sem cotação por enquanto: <strong>${noPriceCount}</strong> — ${pendingLive.length?`a cotação ao vivo continua em segundo plano (limite de 10/min do MYP) e o preço aparece quando a consulta retornar.`:"todas já tinham preço do GitHub Actions ou manual."}</p>${unrecognized.length?`<ul class="csv-list">${unrecognized.map(r=>`<li>${escapeHtml(r.name)}${r.localId?` · nº ${escapeHtml(formatCardNumber(r)||"")}`:""}${r._reason?` — <em>${escapeHtml(r._reason)}</em>`:""}</li>`).join("")}</ul>`:""}<div class="dialog-actions"><button class="primary-btn" id="csv-close" type="button">Fechar</button></div>`);
  $("csv-close").onclick=()=>$("csv-dialog").close();
  showToast(`CSV importado: ${newCount} novas, ${mergedCount} somadas.`);
  if(pendingLive.length)runCsvLivePrices(pendingLive);
}
// v42: só uma busca ao vivo por vez (CSV ou Valorização) — as duas usam o
// mesmo limite de 10 consultas/min do MYP.
let liveQuoteRunning=false;
let liveQuoteStop=false;
let autoQuoteDismissed=false;
async function runCsvLivePrices(items,opts={}){
  if(liveQuoteRunning)return;
  liveQuoteRunning=true;liveQuoteStop=false;
  const setStatus=opts.status||csvStatus;
  let done=0,stopped=false;
  for(const item of items){
    if(liveQuoteStop){stopped=true;break}
    if(!collection.includes(item))continue;
    if(item.referencePrice!=null&&item.referencePrice!==""&&Number.isFinite(Number(item.referencePrice))){done++;continue}
    if(!canUseMypRequest()){setStatus("Limite do MYP atingido — as cartas restantes ficam “Sem cotação” até a próxima janela.");break}
    setStatus(`Consultando preço ${done+1}/${items.length}…`);
    try{
      let products=await fetchMypByName(item.name);
      // v20: o MYP Cards é brasileiro e usa os nomes em português. Se a
      // busca pelo nome do catálogo (em inglês) não retornou nada e a
      // carta tem altName (nome original do CSV), tenta por ele.
      if(!products.length&&item.altName&&normalize(item.altName)!==normalize(item.name)){
        const altProducts=await fetchMypByName(item.altName);
        if(altProducts.length)products=altProducts;
      }
      const matches=products.filter(p=>mypNameMatches(p,item.altName&&normalize(item.altName)!==normalize(item.name)?item.altName:item.name));
      const pool=matches.length?matches:products;
      const scored=pool.map(p=>({p,score:mypNumberScore(p,item.localId,String(item.setTotal||""))})).sort((a,b)=>b.score-a.score);
      const best=scored[0]?.p;
      const min=best?best.min??best.avg:null;
      if(best&&min!=null){
        item.referencePrice=Number(min);item.referenceAvgPrice=best.avg??null;
        item.mypInternalCode=best.raw?.internal_code??null;item.mypCardCode=best.raw?.card_code??null;item.mypEditionCode=best.raw?.edition_code??null;
        item.priceUpdatedAt=Date.now();item.priceSource=lastMypViaProxy?"MYP Cards (intermediário Cloudflare)":"MYP Cards";
        saveCollection();
      }
    }catch{/* mantém “Sem cotação”; tente de novo depois */}
    done++;
    if(done<items.length)await new Promise(r=>setTimeout(r,CSV_LIVE_DELAY_MS));
    if(liveQuoteStop){stopped=true;break}
  }
  liveQuoteRunning=false;
  if(stopped){setStatus("Busca interrompida — as cartas já cotadas foram salvas.")}
  else{
    setStatus("");
    if(done>=items.length)showToast(opts.doneToast||"Cotação ao vivo do CSV concluída.");
  }
  renderValue();
}
function valueQuoteStatus(t){const el=$("value-quote-status");if(el)el.textContent=t||""}
// v42: busca a cotação de todas as cartas sem cotação, com a mesma busca do
// "Buscar cotação" (MYP por nome e número, 10 consultas/min, ~7 s entre cartas).
function quoteUnquotedCards(){
  if(liveQuoteRunning)return;
  const withPrice=c=>c.referencePrice!==null&&c.referencePrice!==undefined&&c.referencePrice!==""&&Number.isFinite(Number(c.referencePrice));
  const unquoted=collection.filter(c=>!withPrice(c));
  if(!unquoted.length){valueQuoteStatus("Todas as cartas já têm cotação.");return}
  runCsvLivePrices(unquoted,{status:valueQuoteStatus,doneToast:"Cotação das cartas sem cotação concluída."});
}
// v42: ao abrir a Valorização, se houver cartas sem cotação e nenhuma busca
// estiver rodando, a busca começa sozinha (o botão "Parar" desliga isso
// até a próxima vez que você tocar em "Buscar cotações pendentes").
function maybeAutoQuoteUnquoted(){
  if(liveQuoteRunning||autoQuoteDismissed)return;
  const withPrice=c=>c.referencePrice!==null&&c.referencePrice!==undefined&&c.referencePrice!==""&&Number.isFinite(Number(c.referencePrice));
  if(collection.some(c=>!withPrice(c)))quoteUnquotedCards();
}

const $ = (id) => document.getElementById(id);
const money = (value) => value == null || value === "" ? "—" : Number(value).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
// v64: migração da coleção (imagem PT + nome PT) num só lugar. Antes ela
// só existia dentro do loadCollection() — ou seja, só rodava ao abrir o
// app. Quando a coleção vinha do GitHub (Baixar do GitHub), os nomes em
// inglês ficavam na tela até fechar e abrir o app de novo. Agora a mesma
// migração roda também no applyRemoteSync(), na hora do download.
function migrateCollectionItems(list){
  if(!Array.isArray(list))return list;
  list.forEach(c=>{if(c&&c.image)c.image=toPtImageUrl(c.image);if(c&&c.name){const pt=ptDisplayName(c.name);if(pt&&pt!==c.name)c.name=pt;else if(c.altName&&normalize(c.altName)!==normalize(c.name)){const typed=cleanCsvName(c.altName);if(typed&&normalize(typed)!==normalize(c.name))c.name=typed}}});
  return list;
}
function loadCollection(){try{const list=JSON.parse(localStorage.getItem(DB_KEY)||"[]");return migrateCollectionItems(list)}catch{return []}}
function saveCollection(){localStorage.setItem(DB_KEY,JSON.stringify(collection));if(!window.__pokesyncApplying){try{localStorage.setItem(LOCAL_DIRTY_KEY,String(Date.now()))}catch{};scheduleAutoSync()}renderAll()}
function showToast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2600)}
function readMypUsage(){try{return JSON.parse(localStorage.getItem(MYP_USAGE_KEY)||"[]").filter(t=>Number.isFinite(t)&&Date.now()-t<MYP_WINDOW_MS)}catch{return []}}
function updateMypCounter(){
  const now=Date.now(),usage=readMypUsage(),count=usage.length,oldest=usage.length?Math.max(0,MYP_WINDOW_MS-(now-Math.min(...usage))):0;
  const countEl=$("myp-count"),timerEl=$("myp-countdown"),fill=$("myp-progress-fill"),status=$("myp-limit-status"),panel=document.querySelector(".api-limit-panel");
  if(!countEl)return;
  countEl.textContent=`${count}/${MYP_LIMIT}`;
  timerEl.textContent=count>=MYP_LIMIT?`${Math.ceil(oldest/1000)}s`:count?`${Math.ceil(oldest/1000)}s`:"Livre";
  fill.style.width=`${count/MYP_LIMIT*100}%`;
  panel?.classList.toggle("limit-reached",count>=MYP_LIMIT);
  status.textContent=count>=MYP_LIMIT?"Limite atingido: aguarde a próxima liberação.":`${MYP_LIMIT-count} ${MYP_LIMIT-count===1?"consulta disponível":"consultas disponíveis"} nesta janela`;
}
function canUseMypRequest(){return readMypUsage().length<MYP_LIMIT}
function registerMypRequest(){
  const usage=readMypUsage();
  if(usage.length>=MYP_LIMIT){updateMypCounter();return false}
  usage.push(Date.now());localStorage.setItem(MYP_USAGE_KEY,JSON.stringify(usage));updateMypCounter();return true;
}
// Toda chamada futura ao MYP Cards deve passar por esta função para respeitar a franquia gratuita.
async function requestMyp(url,options={}){
  if(!canUseMypRequest())throw new Error("Limite gratuito do MYP Cards atingido. Aguarde a próxima liberação.");
  if(!registerMypRequest())throw new Error("Limite gratuito do MYP Cards atingido.");
  return fetch(url,options);
}
function navigate(page){
  document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id===`page-${page}`));
  document.querySelectorAll("[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===page));
  const titles={collection:"Minha coleção",scanner:"Leitor de cartas",value:"Valorização",admin:"Administração"};
  $("page-title").textContent=titles[page]||"PokéColeção";
  if(page!=="scanner") stopCamera();
  // v36: entrar no Leitor já abre a câmera sozinha (se a permissão já foi
  // dada, abre direto; se o navegador bloquear sem toque, o botão "Abrir
  // câmera" continua lá e, depois de permitir uma vez, passa a abrir sozinho).
  else if(!cameraStream) startCamera();
  if(page==="collection") renderCollection();
  if(page==="value"){renderValue();maybeAutoQuoteUnquoted()}
  if(page==="admin") refreshAdminFields();
}
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));

function renderAll(){renderStats();renderCollection();renderValue()}
// v31: a tela de início foi removida — os cartões de resumo dela (Cartas
// cadastradas, Valor estimado, Cartas diferentes) saíram junto. O
// renderStats agora só atualiza o subtítulo da Coleção; o resumo de
// valores vive na tela de Valorização (renderValue).
function renderStats(){
  // v55: o subtítulo padrão conta cartas DIFERENTES, não unidades — uma
  // carta 3x conta como 1 carta, não 3. (Os filtros continuam contando
  // unidades, exceto "Cartas repetidas", que já conta diferentes.)
  const count=collection.length;
  $("collection-subtitle").textContent=`${count} ${count===1?"carta":"cartas"} na sua coleção`;
}
function itemKey(c){return `${c.id}|${c.lang||"pt-br"}|${c.condition||""}`}
// v29: o tile da Coleção mostra praticamente só a imagem da carta. Nome,
// coleção, PS, ataque, preço e quantidade saíram do tile e só aparecem na
// ficha, ao tocar na carta. Só fica um selo "×N" quando a quantidade é
// maior que 1. A quantidade continua editável na ficha (botão Editar).
// v65: acabamento da carta — normal, foil (holográfica) ou reverse foil.
// O acabamento é só visual (efeito holográfico por cima da carta) e não
// entra na identidade da carta (itemKey/canonicalCardKey), como o
// favorito — uma carta foil e uma normal do mesmo print compartilham a
// mesma entrada, e o acabamento escolhido vale para ela.
const FINISH_PT={normal:"Normal",foil:"Foil",reverse:"Reverse Foil"};
function normalizeFinish(v){
  const t=normalize(String(v||""));
  if(!t||t==="normal"||t==="comum"||t==="regular")return "normal";
  if(t==="reverse"||t==="reverso"||t==="reverse foil"||t==="reverse holo"||t==="reversa"||t==="rev")return "reverse";
  if(t==="foil"||t==="holo"||t==="holografica"||t==="holofoil"||t==="holographic")return "foil";
  return "normal";
}
function finishClass(c){const f=normalizeFinish(c&&c.finish);return f==="foil"?"tile-foil":f==="reverse"?"tile-reverse":""}
function finishBadge(c){const f=normalizeFinish(c&&c.finish);return f==="foil"?`<span class="tile-finish-badge is-foil">Foil</span>`:f==="reverse"?`<span class="tile-finish-badge is-reverse">Rev</span>`:""}
// v67: a borda holo (.borda-holo) só existe no FOIL. Na reverse ela também
// aparecia, e a carta ficava com efeito na borda E na moldura ao mesmo
// tempo — parecia dois efeitos juntos. Agora a reverse é o contrário
// exato da foil: onde a foil tem efeito (borda e arte), a reverse não
// tem; onde a foil não tem (moldura), a reverse tem.
function holoBorder(c){return normalizeFinish(c&&c.finish)==="foil"?`<span class="borda-holo"></span>`:""}
// v66: efeito holo trazido pelo usuário (substitui o efeito da v65).
// recortarHolo calcula os clip-paths da carta a partir do tamanho real do
// elemento: --recorte = onde o arco-íris e a luz aparecem; --anel = só a
// borda (para o .borda-holo, que só existe no foil). No foil o arco-íris
// cobre a borda e a arte; no reverse cobre SÓ a moldura, não a arte nem a
// borda — é o contrário exato da foil. A janela da arte (--art-*) segue
// o layout da carta Pokémon (arte no topo, ~11% a ~47%).
function recortarHolo(card){
  if(!card||typeof getComputedStyle!=="function")return;
  const css=getComputedStyle(card);
  const v=n=>parseFloat(css.getPropertyValue(n))||0;
  const w=card.clientWidth,h=card.clientHeight;
  if(!w||!h)return;
  const i=v('--borda'),r=v('--raio');
  const fora=`M0 0H${w}V${h}H0Z`;
  const dentro=`M${i+r} ${i}H${w-i-r}A${r} ${r} 0 0 1 ${w-i} ${i+r}`+
    `V${h-i-r}A${r} ${r} 0 0 1 ${w-i-r} ${h-i}`+
    `H${i+r}A${r} ${r} 0 0 1 ${i} ${h-i-r}`+
    `V${i+r}A${r} ${r} 0 0 1 ${i+r} ${i}Z`;
  const r1=n=>Math.round(n*10)/10;
  const arte=`M${r1(w*v('--art-left')/100)} ${r1(h*v('--art-top')/100)}`+
    `H${r1(w*(1-v('--art-right')/100))}V${r1(h*(1-v('--art-bottom')/100))}`+
    `H${r1(w*v('--art-left')/100)}Z`;
  const caminho=d=>`path(evenodd, "${d}")`;
  const isFoil=card.classList.contains('tile-foil');
  card.style.setProperty('--recorte',caminho((isFoil?fora:'')+dentro+arte));
  card.style.setProperty('--anel',caminho(fora+dentro));
}
let holoObserver=null;
function initHoloCards(){
  // (re)liga o efeito holo às cartas foil/reverse na tela. O ResizeObserver
  // recalcula o recorte quando a carta muda de tamanho (ex.: ao trocar de
  // aba ou girar o celular). A inclinação e a luz seguem o ponteiro só no
  // computador (mouse) — no celular o efeito fica estático para não
  // atrapalhar a rolagem e o toque.
  if(typeof document==="undefined")return;
  if(holoObserver)holoObserver.disconnect();
  if(typeof ResizeObserver!=="undefined"){
    if(!holoObserver)holoObserver=new ResizeObserver(es=>es.forEach(e=>recortarHolo(e.target)));
  }else holoObserver=null;
  const els=document.querySelectorAll('.tile-image.tile-foil,.tile-image.tile-reverse,.details-hero-img.tile-foil,.details-hero-img.tile-reverse');
  els.forEach(el=>{
    recortarHolo(el);
    if(holoObserver)holoObserver.observe(el);
    if(el.__holoBound)return;
    el.__holoBound=true;
    el.addEventListener('pointermove',e=>{
      if(e.pointerType&&e.pointerType!=='mouse')return;
      const r=el.getBoundingClientRect();
      if(!r.width||!r.height)return;
      const px=(e.clientX-r.left)/r.width,py=(e.clientY-r.top)/r.height;
      el.style.setProperty('--x',`${px*100}%`);
      el.style.setProperty('--y',`${py*100}%`);
      el.style.setProperty('--rx',`${(0.5-py)*16}deg`);
      el.style.setProperty('--ry',`${(px-0.5)*16}deg`);
    });
    const reset=()=>{['--x','--y','--rx','--ry'].forEach(p=>el.style.removeProperty(p))};
    el.addEventListener('pointerleave',reset);
    el.addEventListener('pointercancel',reset);
  });
}
function tile(c){
  const qty=(Number(c.quantity)||1)>1?`<span class="tile-qty-badge">×${Number(c.quantity)||1}</span>`:"";
  const fav=c.favorite?`<span class="tile-fav-badge" aria-label="Favorita">★</span>`:"";
  if(!c.image){
    // v59: carta sem imagem mostra o nome e o número em texto (mesmo
    // padrão das cartas não encontradas).
    const numText=formatCardNumber(c)||"";
    return `<article class="card-tile" data-key="${escapeAttr(itemKey(c))}" tabindex="0" role="button" aria-label="Ver detalhes de ${escapeAttr(c.name)}"><div class="tile-image tile-unrec${finishClass(c)?` ${finishClass(c)}`:""}">${holoBorder(c)}<div class="tile-unrec-name"><strong>${escapeHtml(c.name)}</strong>${numText?`<span>nº ${escapeHtml(numText)}</span>`:""}</div>${qty}${fav}${finishBadge(c)}</div></article>`;
  }
  return `<article class="card-tile" data-key="${escapeAttr(itemKey(c))}" tabindex="0" role="button" aria-label="Ver detalhes de ${escapeAttr(c.name)}"><div class="tile-image${finishClass(c)?` ${finishClass(c)}`:""}">${holoBorder(c)}<img src="${escapeAttr(c.image)}" alt="${escapeAttr(c.name)}" loading="lazy">${qty}${fav}${finishBadge(c)}</div></article>`;
}

// v22 — Tradução e classificação das cartas -----------------------------------
// Os dados do catálogo (TCGdex) vêm em inglês para quase todas as cartas. Aqui os
// rótulos são traduzidos; nomes/efeitos só aparecem em português quando o
// catálogo pt-BR tiver a carta (ver mergePtText).
const TYPE_PT={grass:"Planta",fire:"Fogo",water:"Água",lightning:"Raios",electric:"Raios",psychic:"Psíquico",fighting:"Lutador",darkness:"Escuridão",dark:"Escuridão",metal:"Metálico",steel:"Metálico",dragon:"Dragão",colorless:"Incolor",fairy:"Fada",bug:"Inseto",ice:"Gelo",ghost:"Fantasma",rock:"Pedra",ground:"Terra",poison:"Venenoso",normal:"Normal",flying:"Voador"};
// Grupos de tipo usados na organização da coleção (ordem fixa).
const TYPE_GROUPS=[
  {key:"grass",label:"Planta",note:"inclui Inseto",members:["grass","bug"]},
  {key:"fire",label:"Fogo",members:["fire"]},
  {key:"water",label:"Água",note:"inclui Gelo",members:["water","ice"]},
  {key:"lightning",label:"Raios",members:["lightning","electric"]},
  {key:"psychic",label:"Psíquico",note:"inclui Fantasma e Fada",members:["psychic","ghost","fairy"]},
  {key:"fighting",label:"Lutador",note:"inclui Pedra e Terra",members:["fighting","rock","ground"]},
  {key:"darkness",label:"Escuridão",note:"inclui Venenoso",members:["darkness","dark","poison"]},
  {key:"metal",label:"Metálico",members:["metal","steel"]},
  {key:"dragon",label:"Dragão",members:["dragon"]},
  {key:"colorless",label:"Incolor",note:"inclui Normal e Voador",members:["colorless","normal","flying"]}
];
const STAGE_PT={basic:"Básico",baby:"Básico",restored:"Básico",stage1:"Estágio 1",stage2:"Estágio 2",break:"BREAK",levelup:"Nível Up",mega:"Megaevolução",vmax:"VMAX",vstar:"V-ASTRO",vunion:"V-UNIÃO"};
const CATEGORY_PT={pokemon:"Pokémon",trainer:"Treinador",energy:"Energia"};
const TRAINER_PT={item:"Item",supporter:"Apoiador",tool:"Ferramenta Pokémon",pokemontool:"Ferramenta Pokémon",stadium:"Estádio"};
const ENERGY_PT={basic:"Básica",special:"Especial",normal:"Básica"};
const ABILITY_TYPE_PT={ability:"Habilidade","poke-power":"Poké-Poder","poke-body":"Poké-Corpo",pokepower:"Poké-Poder",pokebody:"Poké-Corpo"};
const RARITY_PT={"none":"Sem raridade","common":"Comum","uncommon":"Incomum","rare":"Rara","holo rare":"Rara Holográfica","rare holo":"Rara Holográfica","double rare":"Dupla Rara","ultra rare":"Ultra Rara","illustration rare":"Raridade Ilustração","special illustration rare":"Raridade Ilustração Especial","hyper rare":"Hiper Rara","secret rare":"Rara Secreta","rare secret":"Rara Secreta","shiny rare":"Rara Brilhante","shiny ultra rare":"Ultra Rara Brilhante","ace spec rare":"Rara ACE SPEC","amazing rare":"Rara Incrível","radiant rare":"Rara Radiante","rare holo ex":"Rara Holográfica ex","rare holo gx":"Rara Holográfica GX","rare holo v":"Rara Holográfica V","rare holo vmax":"Rara Holográfica VMAX","rare holo vstar":"Rara Holográfica V-ASTRO","rare ultra":"Ultra Rara","rare rainbow":"Rara Arco-íris","rare prime":"Rara Prime","rare break":"Rara BREAK","rare prism star":"Rara Prisma","rare ace":"Rara ACE SPEC","rare shiny":"Rara Brilhante","rare shiny gx":"Rara Brilhante GX","classic collection":"Coleção Clássica","one diamond":"1 diamante","two diamond":"2 diamantes","three diamond":"3 diamantes","four diamond":"4 diamantes","one star":"1 estrela","two star":"2 estrelas","three star":"3 estrelas","one shiny":"1 brilhante","two shiny":"2 brilhantes","crown":"Coroa","legend":"Lenda","promo":"Promocional"};
const CONDITION_PT={NM:"Praticamente nova",LP:"Pouco usada",MP:"Moderadamente usada",HP:"Muito usada",DM:"Danificada"};
const conditionLabel=c=>c?`${c} — ${CONDITION_PT[c]||c}`:"—";
const nkey=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9-]/g,"");
function trType(t){const k=nkey(t);return TYPE_PT[k]||String(t||"")}
function trStage(t){const k=nkey(t).replace(/-/g,"");return STAGE_PT[k]||String(t||"")}
function trCategory(t){const k=nkey(t);return CATEGORY_PT[k]||(k==="treinador"?"Treinador":k==="energia"?"Energia":String(t||""))}
function trRarity(t){const k=String(t||"").trim().toLowerCase();return RARITY_PT[k]||String(t||"")}
function trAbilityType(t){const k=String(t||"").trim().toLowerCase();return ABILITY_TYPE_PT[k]||ABILITY_TYPE_PT[nkey(t)]||String(t||"")}
function trCost(list){return (list||[]).map(trType).join(" · ")}
// v30: ícone de tipo de energia para os custos de ataque e as linhas de
// características — círculo colorido com a letra oficial do TCG (a mesma
// usada no texto das cartas: W = Água, R = Fogo, L = Raios etc.). O
// Incolor usa a estrela, que é o próprio símbolo da energia Incolor.
const TYPE_ICON_LETTER={grass:"G",fire:"R",water:"W",lightning:"L",psychic:"P",fighting:"F",darkness:"D",metal:"M",dragon:"N",colorless:"★"};
const TYPE_ICON_COLOR={grass:"#16a34a",fire:"#ea580c",water:"#2563eb",lightning:"#ca8a04",psychic:"#db2777",fighting:"#b91c1c",darkness:"#475569",metal:"#64748b",dragon:"#7c3aed",colorless:"#9ca3af"};
function typeIcon(t){const k=nkey(t);const l=TYPE_ICON_LETTER[k]||"?";const c=TYPE_ICON_COLOR[k]||"#9ca3af";return `<span class="type-icon" style="background:${c}" title="${escapeAttr(trType(t))}">${l}</span>`}
// Mescla textos (nome, ataques, habilidades, descrição) do catálogo pt-BR sobre o detalhe EN, quando existirem.
function mergePtText(en,pt){
  if(!en||!pt)return en||pt||null;
  const out={...en};
  if(pt.name)out.name=pt.name;
  if(pt.description)out.description=pt.description;
  if(pt.effect)out.effect=pt.effect;
  if(Array.isArray(en.attacks)&&Array.isArray(pt.attacks)){out.attacks=en.attacks.map((a,i)=>{const p=pt.attacks[i];return p?{...a,name:p.name||a.name,effect:p.effect||a.effect}:a})}
  if(Array.isArray(en.abilities)&&Array.isArray(pt.abilities)){out.abilities=en.abilities.map((a,i)=>{const p=pt.abilities[i];return p?{...a,name:p.name||a.name,effect:p.effect||a.effect}:a})}
  out._ptText=true;
  return out;
}
// Busca o detalhe EN (dados completos) e tenta sobrepor o texto pt-BR.
async function fetchBestDetail(id){
  const [en,pt]=await Promise.all([fetchCardDetail(API_EN,id),fetchCardDetail(API_PTBR,id)]);
  return mergePtText(en,pt);
}
// Mecânica especial: devolve o rótulo (ex.: "ex", "Tera", "V", "VMAX", "V-ASTRO", "GX", "Megaevolução") ou null.
function specialMechanic(name,d){
  const n=String(name||"").trim();
  const stage=nkey(d?.stage).replace(/-/g,"");
  const suffix=String(d?.suffix||"").trim();
  const blob=[d?.description,d?.effect,...(d?.abilities||[]).map(a=>a.effect),...(d?.attacks||[]).map(a=>a.effect)].join(" ");
  if(stage==="mega"||/^(mega|m)\s.+/i.test(n)&&/\bex\b/i.test(n)||/^mega\s/i.test(n))return "Megaevolução";
  if(stage==="vmax"||/\bVMAX\b/.test(n)||/^VMAX$/i.test(suffix))return "VMAX";
  if(stage==="vstar"||/\bV-?(STAR|ASTRO)\b/i.test(n)||/^V-?(STAR|ASTRO)$/i.test(suffix))return "V-ASTRO";
  if(stage==="vunion"||/V-?UNI(ON|ÃO)/i.test(n)||/^V-?UNION$/i.test(suffix))return "V-UNIÃO";
  if(/\bTAG TEAM\b/i.test(n)||/TAG TEAM/i.test(suffix))return "TAG TEAM";
  if(/\bGX\b/.test(n)||/^GX$/i.test(suffix))return "GX";
  if(/\bV$/.test(n)||/\bV\b(?!-)/.test(n)&&/^V$/i.test(suffix)||/^V$/i.test(suffix))return "V";
  if(/(^|\s|-)ex$/.test(n)||/\bex\b/.test(n)){
    return (/\bTera\b/i.test(blob)||/^Tera/i.test(suffix)||/\bTera\b/i.test(n))?"Tera":"ex";
  }
  if(/\bTera\b/i.test(n)||/^Tera/i.test(suffix))return "Tera";
  if(/(^|\s|-)EX$/.test(n)||/^EX$/i.test(suffix))return "EX (antiga)";
  if(stage==="break"||/\bBREAK\b/.test(n))return "BREAK";
  if(stage==="levelup"||/\bLV\.?X\b/i.test(n))return "LV.X";
  if(/◇|prism star|prisma/i.test(n+" "+suffix))return "Prisma";
  if(/\bRadiant\b|\bRadiante\b/i.test(n))return "Radiante";
  return null;
}
// Classificação usada para organizar a coleção. Retorna null em cartas ainda sem dados.
function classifyCard(c){
  const d=c.details;
  if(!d)return null;
  const cat=nkey(d.category);
  let kind=null;
  if(cat.includes("pokemon"))kind="pokemon";
  else if(cat.includes("trainer")||cat.includes("treinador"))kind="trainer";
  else if(cat.includes("energy")||cat.includes("energia"))kind="energy";
  else if(d.hp!=null||(d.types&&d.types.length&&d.stage))kind="pokemon";
  else if(d.trainerType)kind="trainer";
  else if(d.energyType)kind="energy";
  if(!kind)return null;
  if(kind==="pokemon"){
    const first=nkey((d.types||[])[0]);
    const group=TYPE_GROUPS.find(g=>g.members.includes(first))||null;
    const mech=specialMechanic(c.name,d);
    const st=nkey(d.stage).replace(/-/g,"");
    let sub;
    if(mech)sub="special";
    else if(st==="stage1")sub="stage1";
    else if(st==="stage2")sub="stage2";
    else sub="basic";
    return {kind,type:group?group.key:"other",sub,mech};
  }
  if(kind==="trainer"){
    const t=nkey(d.trainerType);
    let sub="other";
    if(t.includes("item")||t==="item")sub="item";
    else if(t.includes("supporter")||t.includes("apoiador"))sub="supporter";
    else if(t.includes("tool")||t.includes("ferramenta"))sub="tool";
    else if(t.includes("stadium")||t.includes("estadio"))sub="stadium";
    return {kind,sub};
  }
  const e=nkey(d.energyType);
  return {kind,sub:(e.includes("special")||e.includes("especial"))?"special":"basic"};
}
// v23: a coleção NÃO tem mais separação visual por categoria (sem grupos
// recolhíveis). A hierarquia de classificação continua existindo, mas só
// como ORDEM das cartas numa grade única e plana: Pokémon (por tipo, na
// ordem de TYPE_GROUPS; dentro do tipo, Básico, Estágio 1, Estágio 2 e
// Mecânicas Especiais), depois Treinador (Itens, Apoiadores, Ferramentas,
// Estádios, Outros), depois Energia (Básicas, Especiais) e, por último,
// as cartas ainda sem dados do catálogo. A classificação (classifyCard,
// specialMechanic) foi mantida — só a exibição em grupos foi removida.
// Estrutura da organização (a ordem aqui é a ordem na tela).
const POKEMON_SUBS=[["basic","Básico"],["stage1","Estágio 1"],["stage2","Estágio 2"],["special","Mecânicas Especiais"]];
const TRAINER_SUBS=[["item","Itens"],["supporter","Apoiadores"],["tool","Ferramentas Pokémon"],["stadium","Estádios"],["other","Outros Treinadores"]];
const ENERGY_SUBS=[["basic","Básicas"],["special","Especiais"]];
// Chave de ordenação da hierarquia: [grupo, tipo, ...]. Cartas sem
// classificação vão para o fim ([3,...]).
// v46: dentro do mesmo nível, ordem alfabética de A a Z pelo nome da carta
// (pt-BR, com números no lugar certo: "Carta 2" antes de "Carta 10").
// Desempate: coleção, depois número.
// v48: a ordem alfabética é PURA dentro de cada tipo/categoria — o estágio
// (Básico/Estágio 1/Estágio 2/Mecânicas Especiais) e o subtipo de
// Treinador/Energia NÃO separam mais a ordem. Antes, um Arcanine
// (Estágio 1) ficava depois de um Charmander (Básico) só por ser Estágio 1,
// mesmo sendo "A" < "C". O estágio continua disponível como filtro.
function hierarchyKey(c){
  const k=classifyCard(c);
  if(!k)return [3,0,0];
  if(k.kind==="pokemon"){
    const ti=TYPE_GROUPS.findIndex(g=>g.key===k.type);
    return [0,ti<0?TYPE_GROUPS.length:ti,0];
  }
  if(k.kind==="trainer")return [1,0,0];
  return [2,0,0];
}
function nameCompare(a,b){return String(a||"").localeCompare(String(b||""),"pt-BR",{numeric:true,sensitivity:"base"})}
function renderGroupedCollection(items){
  const ordered=[...items].sort((a,b)=>{
    const ka=hierarchyKey(a),kb=hierarchyKey(b);
    for(let i=0;i<3;i++){if(ka[i]!==kb[i])return ka[i]-kb[i]}
    // v46/v48: alfabética pura dentro do tipo/categoria — nome, coleção, número.
    return nameCompare(a.name,b.name)||nameCompare(a.setName,b.setName)||nameCompare(a.localId,b.localId);
  });
  return `<div class="card-grid">${ordered.map(c=>tile(c)).join("")}</div>`;
}
// Busca em segundo plano os dados que faltam (cartas antigas, sem classificação).
const backfillTried=new Set();let backfillRunning=false;
const DETAILS_VERSION=2;
function needsBackfill(c){return c.id&&!backfillTried.has(itemKey(c))&&(!detailsMeaningful(c.details)||(c.details._v||1)<DETAILS_VERSION)}
async function backfillDetails(){
  if(backfillRunning)return;
  const todo=collection.filter(needsBackfill);
  if(!todo.length)return;
  backfillRunning=true;
  const st=$("classify-status");
  let done=0,changed=false;
  try{
    for(let i=0;i<todo.length;i+=4){
      if(st)st.textContent=`Atualizando a classificação das cartas… ${Math.min(i+4,todo.length)}/${todo.length}`;
      await Promise.all(todo.slice(i,i+4).map(async c=>{
        backfillTried.add(itemKey(c));
        const full=await fetchBestDetail(c.id);
        if(full){
          c.details=extractCardDetails(full);
          if(c.details&&!c.setName&&c.details.setName)c.setName=c.details.setName;
          done++;changed=true;
          return;
        }
        // v48: sem detalhe pelo id (carta manual, id "manual-...", ou busca
        // falhou) — tenta reconhecer pelo nome/número e preencher imagem e
        // dados. É o que move a carta para o grupo certo (e para o lugar
        // alfabético dela) em vez de deixá-la no fim da grade.
        const ok=await refreshCardIdentity(c);
        if(ok){done++;changed=true}
      }));
    }
  }finally{backfillRunning=false}
  if(st)st.textContent=done?`Classificação atualizada em ${done} ${done===1?"carta":"cartas"}.`:"";
  if(changed)saveCollection();
  if(st&&done)setTimeout(()=>{if(st.textContent.startsWith("Classificação atualizada"))st.textContent=""},4000);
}
// Formata os dados completos de uma carta (detalhe TCGdex) para o diálogo e para a ficha da coleção.
// Rótulos em pt-BR; nomes de carta/ataque/habilidade que só existem em inglês ficam em inglês, sem tradução inventada.
// v30: ficha reorganizada como no app de referência — "Detalhes do cartão"
// em cartões com o rótulo em cima e o valor embaixo, "Ataques" com a
// habilidade em destaque, os custos como ícones de energia e as linhas de
// PS, Fraqueza, Resistência e Custo de recuo logo abaixo dos ataques.
function formatCardDetailsHtml(d,item){
  if(!d)return `<p class="detail-note">Os dados completos desta carta não foram salvos quando ela foi adicionada (versão anterior). Os dados básicos acima continuam válidos.</p>`;
  const rows=[];
  if(d.category)rows.push(["Tipo",trCategory(d.category)]);
  if(d.types&&d.types.length)rows.push(["Energia",d.types.map(trType).join(" · ")]);
  if(d.stage)rows.push(["Estágio",trStage(d.stage)]);
  const mech=specialMechanic(d._name,d);
  if(mech&&nkey(d.category).includes("pokemon"))rows.push(["Mecânica especial",mech]);
  if(d.trainerType)rows.push(["Tipo de Treinador",TRAINER_PT[nkey(d.trainerType)]||d.trainerType]);
  if(d.energyType)rows.push(["Tipo de Energia",ENERGY_PT[nkey(d.energyType)]||d.energyType]);
  if(d.evolveFrom)rows.push(["Evolui de",d.evolveFrom]);
  if(d.rarity)rows.push(["Raridade",trRarity(d.rarity)]);
  if(d.illustrator)rows.push(["Ilustrador",d.illustrator]);
  // v55: o rótulo é "Coleção" (não "Conjunto") e o nome aparece em
  // português, como nos filtros (setDisplayName).
  if(d.setName||item?.setName)rows.push(["Coleção",setDisplayName(d.setName||item.setName)]);
  if(item)rows.push(["Número",formatCardNumber(item)||"—"]);
  const grid=rows.length?`<div class="detail-block"><h4>Detalhes do cartão</h4><dl class="detail-grid">${rows.map(([k,v])=>`<div class="detail-cell"><span class="detail-cell-label">${escapeHtml(k)}</span><span class="detail-cell-value">${escapeHtml(v)}</span></div>`).join("")}</dl></div>`:"";
  const isPokemon=nkey(d.category).includes("pokemon");
  const abilities=(d.abilities||[]).map(a=>`<div class="ability-item">${a.type?`<span class="ability-type">${escapeHtml(trAbilityType(a.type))}</span>`:""}<strong>${escapeHtml(a.name||"Habilidade")}</strong>${a.effect?`<p>${escapeHtml(a.effect)}</p>`:""}</div>`).join("");
  const attacks=(d.attacks||[]).map(a=>`<div class="attack-item"><div class="attack-head">${a.cost&&a.cost.length?`<span class="attack-cost-icons">${a.cost.map(typeIcon).join("")}</span>`:""}<strong>${escapeHtml(a.name||"Ataque")}</strong><span class="attack-damage">${a.damage!=null&&a.damage!==""?escapeHtml(a.damage):"—"}</span></div>${a.effect?`<p>${escapeHtml(a.effect)}</p>`:""}</div>`).join("");
  // PS, Fraqueza, Resistência e Custo de recuo como linhas com ícone, logo
  // abaixo dos ataques (como no app de referência).
  const statRow=(icon,label,value)=>`<div class="stat-row"><span class="stat-row-label">${icon}${escapeHtml(label)}</span><span class="stat-row-value">${escapeHtml(value)}</span></div>`;
  let stats="";
  if(isPokemon){
    const wk=d.weaknesses&&d.weaknesses[0];
    const rs=d.resistances&&d.resistances[0];
    stats=`<div class="stat-rows">${statRow(d.types&&d.types[0]?typeIcon(d.types[0]):"","PS",d.hp!=null?String(d.hp):"—")}${statRow(wk?typeIcon(wk.type):"","Fraqueza",wk?wk.value:"—")}${statRow(rs?typeIcon(rs.type):"","Resistência",rs?rs.value:"—")}${statRow(`<span class="type-icon" style="background:#9ca3af" title="Incolor">★</span>`,"Custo de recuo",d.retreat!=null&&d.retreat!==""?String(d.retreat):"—")}</div>`;
  }
  const attacksBlock=(abilities||attacks||stats)?`<div class="detail-block"><h4>Ataques</h4>${abilities}${attacks}${stats}</div>`:"";
  const effect=d.effect?`<div class="detail-block"><h4>Efeito</h4><p class="detail-desc">${escapeHtml(d.effect)}</p></div>`:"";
  const desc=d.description?`<p class="detail-desc">${escapeHtml(d.description)}</p>`:"";
  if(!grid&&!attacksBlock&&!effect&&!desc)return `<section class="card-details" aria-label="Dados completos da carta"><p class="detail-note">O catálogo não retornou dados completos para esta carta.</p></section>`;
  return `<section class="card-details" aria-label="Dados completos da carta">${grid}${attacksBlock}${effect}${desc}</section>`;
}
// v48: "detalhes" só contam se trouxerem algum dado real do catálogo.
// Cartas manuais antigas guardaram um objeto vazio — elas também precisam
// do preenchimento automático (backfill).
function detailsMeaningful(d){return !!d&&(d.category!=null||d.hp!=null||(d.types&&d.types.length)||d.stage||d.trainerType||d.energyType||(d.attacks&&d.attacks.length)||(d.abilities&&d.abilities.length))}
function extractCardDetails(card){
  if(!card)return null;
  const d={
    hp:card.hp??null,
    types:Array.isArray(card.types)?card.types:[],
    stage:card.stage||null,
    evolveFrom:card.evolveFrom||null,
    category:card.category||null,
    trainerType:card.trainerType||null,
    energyType:card.energyType||null,
    suffix:card.suffix||null,
    effect:card.effect||null,
    _name:card.name||null,
    _v:DETAILS_VERSION,
    attacks:Array.isArray(card.attacks)?card.attacks.map(a=>({cost:Array.isArray(a.cost)?a.cost:[],name:a.name||"",damage:a.damage??"",effect:a.effect||""})):[],
    abilities:Array.isArray(card.abilities)?card.abilities.map(a=>({name:a.name||"",effect:a.effect||"",type:a.type||""})):[],
    weaknesses:Array.isArray(card.weaknesses)?card.weaknesses.map(w=>({type:w.type||"",value:w.value||""})):[],
    resistances:Array.isArray(card.resistances)?card.resistances.map(w=>({type:w.type||"",value:w.value||""})):[],
    retreat:card.retreat??null,
    rarity:card.rarity||null,
    illustrator:card.illustrator||null,
    description:card.description||null,
    setName:card.set?.name||null
  };
  // v48: carta sem nenhum dado do catálogo (adicionada à mão sem
  // correspondência) não guarda um objeto vazio — guarda null. Com o objeto
  // vazio, a carta parecia "com detalhes" e o preenchimento automático
  // (backfill) nunca rodava, então ela ficava sem classificação, no fim da
  // grade, fora do lugar alfabético dela.
  return detailsMeaningful(d)?d:null;
}
// v15: ficha completa da carta. Clicar em qualquer parte do tile (imagem
// incluída) abre a ficha; o zoom virou um botão "Ampliar imagem" dentro dela.
let detailsFetchToken=0;
function detailsPriceHtml(item){
  const hasPrice=item.referencePrice!==null&&item.referencePrice!==undefined&&item.referencePrice!==""&&Number.isFinite(Number(item.referencePrice));
  if(!hasPrice)return `<span class="no-price">Sem cotação</span>`;
  let srcText=item.priceSource||"";
  if(item.priceSource==="Manual"&&item.manualCheckedAt)srcText+=` · conferido pelo robô em ${formatGhUpdated(new Date(Number(item.manualCheckedAt)).toISOString())}, sem cotação no catálogo`;
  if(item.manualPriceBackup!=null&&item.priceSource!=="Manual")srcText+=` · substitui o manual de ${money(item.manualPriceBackup)}`;
  const src=srcText?` <span class="details-price-src">(${escapeHtml(srcText)})</span>`:"";
  const link=item.priceSource&&item.priceSource.startsWith("MYP Cards")?` <a href="https://mypcards.com" target="_blank" rel="noopener">MYP Cards ↗</a>`:"";
  return `${money(item.referencePrice)}${src}${link}`;
}
// Aplica a cotação escolhida em "Buscar cotação" (GitHub Actions ou ao vivo)
// à carta da ficha. Preço manual nunca é sobrescrito.
function applyDetailsQuote(item){
  if(!selectedMypPrice)return false;
  if(item.priceSource==="Manual")return false;
  const min=selectedMypPrice.min_price??selectedMypPrice.avg_price??null;
  if(min==null||!Number.isFinite(Number(min)))return false;
  item.referencePrice=Number(min);
  item.referenceAvgPrice=selectedMypPrice.avg_price??null;
  item.mypInternalCode=selectedMypPrice.internal_code??null;
  item.mypCardCode=selectedMypPrice.card_code??null;
  item.mypEditionCode=selectedMypPrice.edition_code??null;
  item.priceUpdatedAt=selectedMypPrice._ghUpdatedAtMs||Date.now();
  item.priceSource=selectedMypPrice._gh?"MYP Cards (GitHub Actions)":selectedMypPrice._proxy?"MYP Cards (intermediário Cloudflare)":"MYP Cards";
  saveCollection();
  // v59: preço veio do MYP mas a imagem não — tenta pelo nome em inglês.
  if(!item.image&&selectedMypPrice?.name_en)fillImageFromMypEn(item,selectedMypPrice);
  const pv=$("details-price-value");if(pv)pv.innerHTML=detailsPriceHtml(item);
  return true;
}
// v44: depois de trocar a identidade da carta (nome/número/coleção), busca a
// carta certa no catálogo e atualiza imagem e características — a imagem
// antiga era da impressão anterior e não muda sozinha.
// v45: a identidade digitada pelo usuário (nome, coleção, número, total) é
// autoridade — o catálogo só confirma a impressão para trocar a imagem e
// os dados. A v44 sobrescrevia os campos com os dados do catálogo e
// desfazia a edição: a coleção limpa voltava (det.set.name) e o número
// voltava quando o reconhecimento caía em outra impressão.
const identityRepairTried=new Set();
const identityRepairRunning=new Map();
function isCardImageStale(item){
  if(!item||!item.image||item.image.startsWith("data:"))return false;
  const m=String(item.image).match(/\/(\d+)\/high\.webp$/);
  if(!m)return false;
  return m[1]!==stripZeros(item.localId||"");
}
// v59: nameOverride permite buscar pelo nome em inglês do MYP Cards quando
// o nome em português difere (ex.: "Laboratório Metálico" = "Full Metal
// Lab"). A identidade digitada continua sendo autoridade (v45) — só
// id/imagem/detalhes mudam, e só com o número conferindo.
async function refreshCardIdentity(item,nameOverride){
  const key=itemKey(item);
  // v45: o reparo automático da ficha e o salvar da edição disparavam a
  // mesma busca ao mesmo tempo — uma só busca por carta por vez.
  if(identityRepairRunning.has(key))return identityRepairRunning.get(key);
  const p=(async()=>{
    identityRepairTried.add(key);
    try{
      const row={name:cleanCsvName(nameOverride||item.name||""),setName:item.setName||"",localId:item.localId||"",setTotal:item.setTotal??null,quantity:Number(item.quantity)||1,condition:item.condition||"NM",lang:item.lang||"pt-br",manualPrice:null};
      // Sem número não há como identificar a impressão — não adivinha.
      if(!row.localId)return false;
      const catalog=await getCatalogCards();
      const index=buildCsvCatalogIndex(catalog);
      const rec=await recognizeCsvRow(row,index);
      if(!rec)return false;
      const det=await fetchBestDetail(rec.entry.id);
      if(!det)return false;
      // Só vale a impressão encontrada se o número dela for o número
      // digitado — senão a imagem seria de outra carta.
      if(stripZeros(det.localId||"")!==stripZeros(row.localId))return false;
      item.id=rec.entry.id;
      if(det.image)item.image=toPtImageUrl(det.image+"/high.webp");
      item.details=extractCardDetails(det);
      saveCollection();
      return true;
    }catch{return false}
  })();
  identityRepairRunning.set(key,p);
  try{return await p}finally{identityRepairRunning.delete(key)}
}
// v59: tenta preencher a imagem de uma carta sem imagem usando o nome em
// inglês que o MYP Cards devolve (name_en). O MYP reconhece pelo nome em
// português e puxa o preço, mas o catálogo (TCGdex) só tem o nome em inglês
// — sem o nome certo, o reconhecimento não acha a impressão e a imagem não vem.
async function fillImageFromMypEn(item,mypProduct){
  if(!item||item.image)return false;
  const enName=(mypProduct?.name_en||"").trim();
  if(!enName||normalize(enName)===normalize(item.name||""))return false;
  const ok=await refreshCardIdentity(item,enName);
  if(ok){
    // a imagem chegou depois da ficha/grade já terem renderizado — atualiza
    if($("card-dialog")?.open)openItemDetails(item);
    else renderCollection();
    showToast("Imagem encontrada no catálogo.");
  }
  return ok;
}
// v54: pré-visualização das impressões para o usuário escolher a
// imagem. Lista as impressões com o mesmo nome (e o mesmo número, quando
// informado), com a imagem, a coleção em português e o número; tocar numa
// delas aplica aquela impressão (id, imagem, dados, coleção e número).
async function showImagePicker(item){
  const box=$("details-image-picker");
  if(!box)return;
  box.classList.remove("hidden");
  box.innerHTML=`<p class="image-picker-status">Buscando as impressões disponíveis…</p>`;
  try{
    const catalog=await getCatalogCards();
    const index=buildCsvCatalogIndex(catalog);
    const nameNorm=normalize(cleanCsvName(item.name||""));
    let entries=index.byName.get(nameNorm)||[];
    // v56: o nome pode estar em português ("Laboratório Metálico") e o
    // catálogo em inglês ("Full Metal Lab") — inclui o apelido na busca.
    const alias=cardNameAlias(item.name||"");
    if(alias){
      for(const e of index.byName.get(alias)||[])if(!entries.some(x=>x.id===e.id))entries.push(e);
    }
    // Com número, mostra só as impressões com esse número.
    const num=stripZeros(item.localId||"");
    if(num)entries=entries.filter(e=>e.localIds.has(num));
    if(!entries.length){
      box.innerHTML=`<p class="image-picker-status">Nenhuma impressão encontrada para esse nome e número. Confira o nome e o número.</p>`;
      return;
    }
    const total=entries.length;
    const withDet=[];
    for(const e of entries.slice(0,12)){
      const det=await fetchBestDetail(e.id);
      if(!det||!det.image)continue;
      withDet.push({id:e.id,det});
    }
    if(!withDet.length){
      box.innerHTML=`<p class="image-picker-status">Não foi possível carregar as imagens. Verifique a internet e tente de novo.</p>`;
      return;
    }
    withDet.sort((a,b)=>normalize(setDisplayName(a.det.set?.name||"")).localeCompare(normalize(setDisplayName(b.det.set?.name||"")),"pt-BR"));
    box.innerHTML=`<p class="image-picker-status">Toque na imagem certa para aplicar:${total>12?` Mostrando 12 de ${total} impressões — preencha o número para afinar.`:""}</p><div class="image-picker-grid">${withDet.map(({id,det})=>`<button type="button" class="image-picker-option${id===item.id?" is-current":""}" data-id="${escapeAttr(id)}"><img src="${escapeAttr(toPtImageUrl(det.image+"/high.webp"))}" alt="${escapeAttr(det.set?.name||"")}" loading="lazy"><span>${escapeHtml(setDisplayName(det.set?.name||""))}</span><small>${escapeHtml(det.localId||"")}${det.set?.cardCount?.official?` / ${det.set.cardCount.official}`:""}</small></button>`).join("")}</div>`;
    box.querySelectorAll(".image-picker-option").forEach(btn=>{
      btn.addEventListener("click",()=>{
        const chosen=withDet.find(x=>x.id===btn.dataset.id);
        if(!chosen)return;
        const det=chosen.det;
        item.id=chosen.id;
        item.image=toPtImageUrl(det.image+"/high.webp");
        item.details=extractCardDetails(det);
        item.setName=det.set?.name||item.setName;
        item.localId=det.localId||item.localId;
        const t=det.set?.printedTotal??det.set?.cardCount?.official;
        if(t!=null)item.setTotal=Number(t);
        saveCollection();
        openItemDetails(item);
        showToast(`Imagem atualizada para ${setDisplayName(det.set?.name||"")}.`);
      });
    });
  }catch{
    box.innerHTML=`<p class="image-picker-status">Não foi possível carregar as imagens. Verifique a internet e tente de novo.</p>`;
  }
}
// v57: ficha de uma carta não encontrada — comportamento padrão de uma
// carta: as informações que dá para puxar, o botão de procurar imagem,
// adicionar manualmente e excluir.
function openUnrecognizedDetails(entry){
  if(!entry)return;
  const csv=entry.csv||{};
  const title=unrecTitle(entry);
  const name=csv.name||guessNameFromOcr(entry.text)||"";
  const setName=csv.setName||"";
  const number=csv.localId||entry.number||"";
  const total=csv.setTotal??null;
  const qty=csv.quantity||1;
  const cond=csv.condition||"NM";
  const sourceLabel=entry.source==="manual"?"Leitura manual":entry.source==="csv"?"Importação CSV":"Leitor de cartas";
  const added=entry.createdAt?new Date(entry.createdAt).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}):"—";
  const reason=csv.reason||"";
  const rows=[["Nome",name||"—"]];
  if(setName)rows.push(["Coleção",setDisplayName(setName)]);
  if(number)rows.push(["Número",total?`${number} / ${total}`:number]);
  rows.push(["Quantidade",`${qty}x`]);
  rows.push(["Conservação",conditionLabel(cond)]);
  rows.push(["Origem",sourceLabel]);
  rows.push(["Adicionada em",added]);
  if(reason)rows.push(["Motivo",reason]);
  const infoHtml=`<div class="detail-block"><h4>Informações da carta</h4><div class="detail-summary">${rows.map(([k,v])=>`<span><strong>${escapeHtml(k)}</strong>${escapeHtml(v)}</span>`).join("")}</div>${entry.text?`<p class="detail-note">Texto lido: ${escapeHtml(entry.text)}</p>`:""}</div>`;
  const photo=entry.image||"";
  const hero=photo?`<div class="details-hero"><img src="${escapeAttr(photo)}" alt="${escapeAttr(title)}"><button class="secondary-btn details-zoom-btn" id="unrec-zoom" type="button">Ampliar imagem</button></div>`:`<div class="unrec-sheet-name">${escapeHtml(title)}</div>`;
  $("dialog-content").innerHTML=`<form method="dialog" class="dialog-top"><span>${escapeHtml(title)}</span><button class="icon-btn" aria-label="Fechar">✕</button></form>
  ${hero}
  ${infoHtml}
  <div class="myp-quote-box"><div class="myp-quote-heading"><strong>Procurar imagem</strong><span>Busca no catálogo</span></div><div class="dialog-fields"><label>Nome<input id="unrec-search-name" value="${escapeAttr(name)}"></label></div><div class="dialog-actions"><button class="primary-btn" id="unrec-search-image" type="button">Procurar imagem</button></div><div id="unrec-image-picker" class="image-picker hidden"></div></div>
  <div class="dialog-actions details-actions"><button class="secondary-btn" id="unrec-add-manual" type="button">Adicionar manualmente</button><button class="secondary-btn danger-btn" id="unrec-delete" type="button">Excluir</button><button class="primary-btn" id="unrec-close" type="button">Fechar</button></div>`;
  const dlg=$("card-dialog");
  dlg.classList.add("details-page");
  if(dlg.open)dlg.close();
  dlg.showModal();
  $("unrec-close").onclick=()=>dlg.close();
  const zoomBtn=$("unrec-zoom");if(zoomBtn)zoomBtn.onclick=()=>openZoom(entry.image,title);
  $("unrec-search-image").onclick=()=>showUnrecImagePicker(entry);
  $("unrec-search-name").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();showUnrecImagePicker(entry)}});
  $("unrec-add-manual").onclick=()=>{dlg.close();openManualAdd(entry.id)};
  $("unrec-delete").onclick=()=>{removeUnrecognized(entry.id);dlg.close();showToast("Carta não encontrada excluída.")};
}
// v57: procura a imagem da carta não encontrada no catálogo e mostra as
// impressões para escolher — ao tocar numa, abre a confirmação de adição
// (a entrada sai da lista ao confirmar, como na busca da Administração).
async function showUnrecImagePicker(entry){
  const box=$("unrec-image-picker");if(!box)return;
  const query=($("unrec-search-name")?.value||"").trim();
  if(query.length<3){box.classList.remove("hidden");box.innerHTML=`<p class="image-picker-status">Digite ao menos 3 letras do nome.</p>`;return}
  box.classList.remove("hidden");
  box.innerHTML=`<p class="image-picker-status">Buscando as impressões disponíveis…</p>`;
  try{
    const catalog=await getCatalogCards();
    const index=buildCsvCatalogIndex(catalog);
    const nameNorm=normalize(cleanCsvName(query));
    let entries=index.byName.get(nameNorm)||[];
    const alias=cardNameAlias(query);
    if(alias){
      for(const e of index.byName.get(alias)||[])if(!entries.some(x=>x.id===e.id))entries.push(e);
    }
    const num=stripZeros(entry.csv?.localId||entry.number||"");
    if(num)entries=entries.filter(e=>e.localIds.has(num));
    if(!entries.length){
      box.innerHTML=`<p class="image-picker-status">Nenhuma impressão encontrada para esse nome e número. Confira o nome e o número.</p>`;
      return;
    }
    const total=entries.length;
    const withDet=[];
    for(const e of entries.slice(0,12)){
      const det=await fetchBestDetail(e.id);
      if(!det||!det.image)continue;
      withDet.push({id:e.id,det});
    }
    if(!withDet.length){
      box.innerHTML=`<p class="image-picker-status">Não foi possível carregar as imagens. Verifique a internet e tente de novo.</p>`;
      return;
    }
    withDet.sort((a,b)=>normalize(setDisplayName(a.det.set?.name||"")).localeCompare(normalize(setDisplayName(b.det.set?.name||"")),"pt-BR"));
    box.innerHTML=`<p class="image-picker-status">Toque na imagem certa para adicionar à coleção:${total>12?` Mostrando 12 de ${total} impressões — preencha o número para afinar.`:""}</p><div class="image-picker-grid">${withDet.map(({id,det})=>`<button type="button" class="image-picker-option" data-id="${escapeAttr(id)}"><img src="${escapeAttr(toPtImageUrl(det.image+"/high.webp"))}" alt="${escapeAttr(det.set?.name||"")}" loading="lazy"><span>${escapeHtml(setDisplayName(det.set?.name||""))}</span><small>${escapeHtml(det.localId||"")}${det.set?.cardCount?.official?` / ${det.set.cardCount.official}`:""}</small></button>`).join("")}</div>`;
    box.querySelectorAll(".image-picker-option").forEach(btn=>{
      btn.addEventListener("click",()=>{
        const chosen=withDet.find(x=>x.id===btn.dataset.id);
        if(!chosen)return;
        $("card-dialog").close();
        openAddDialog(chosen.det,{unrecognizedId:entry.id});
      });
    });
  }catch{
    box.innerHTML=`<p class="image-picker-status">Não foi possível carregar as imagens. Verifique a internet e tente de novo.</p>`;
  }
}
function openItemDetails(item){
  if(!item)return;
  const token=++detailsFetchToken;
  const langLabel=item.lang==="en"?"Inglês":item.lang==="pt-br"?"Português":(item.lang||"pt-br");
  const added=item.addedAt?new Date(item.addedAt).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}):"—";
  const image=item.image||"";
  const d0=item.details||null;
  const detailsHtml=d0?formatCardDetailsHtml(d0,item)
    :item.id&&!String(item.id).startsWith("manual-")?`<div id="details-loading" class="card-details"><p class="detail-note">Carregando características…</p></div>`
    :`<div class="card-details"><p class="detail-note">Os dados completos desta carta não estavam salvos (versão antiga ou importação sem detalhe). Os dados básicos acima continuam válidos.</p></div>`;
  $("dialog-content").innerHTML=`<form method="dialog" class="dialog-top"><span>${escapeHtml(item.name)}</span><button class="icon-btn details-fav-btn${item.favorite?" is-fav":""}" id="details-favorite" type="button" aria-label="${item.favorite?"Remover dos favoritos":"Favoritar"}">${item.favorite?"★":"☆"}</button><button class="icon-btn" aria-label="Fechar">✕</button></form>
  ${image?`<div class="details-hero"><span class="details-hero-img${finishClass(item)?` ${finishClass(item)}`:""}">${holoBorder(item)}<img src="${escapeAttr(image)}" alt="${escapeAttr(item.name)}">${finishBadge(item)}</span><button class="secondary-btn details-zoom-btn" id="details-zoom" type="button">Ampliar imagem</button></div>`:""}
  <div class="details-price-hero"><span class="details-price-label">Preço de referência</span><span id="details-price-value" class="details-price-value">${detailsPriceHtml(item)}</span></div>
  <div id="details-body">${detailsHtml}</div>
  <div class="detail-block"><h4>Na sua coleção</h4><div class="detail-summary"><span><strong>Idioma</strong>${escapeHtml(langLabel)}</span><span><strong>Conservação</strong>${escapeHtml(conditionLabel(item.condition))}</span><span><strong>Quantidade</strong>${Number(item.quantity)||1}x</span><span><strong>Adicionada em</strong>${escapeHtml(added)}</span></div><div class="finish-picker"><span class="finish-picker-label">Acabamento</span><div class="finish-picker-btns">${["normal","foil","reverse"].map(f=>`<button type="button" class="finish-picker-btn${f===normalizeFinish(item.finish)?" is-on":""}" data-finish="${f}">${escapeHtml(FINISH_PT[f])}</button>`).join("")}</div></div></div>
  <section class="myp-quote-box hidden" id="details-quote-box"><div class="myp-quote-heading"><strong>Cotação da carta</strong><span>BRL · MYP Cards</span></div><div id="myp-quote-status" class="myp-quote-status">Toque em “Buscar cotação” para consultar.</div><button type="button" class="secondary-btn myp-search-btn" id="details-quote-live">Buscar ao vivo no MYP Cards</button><div id="myp-price-results"></div><a class="myp-attribution" href="https://mypcards.com" target="_blank" rel="noopener">Preços e dados fornecidos pelo MYP Cards ↗</a></section>
  <div class="myp-quote-box hidden" id="details-edit-box"><div class="myp-quote-heading"><strong>Editar carta</strong></div><div class="dialog-fields"><label>Nome<input id="details-edit-name" value="${escapeAttr(item.name||"")}"></label><label>Coleção<input id="details-edit-set" value="${escapeAttr(item.setName||"")}"></label><label>Número<input id="details-edit-number" value="${escapeAttr(formatCardNumber(item)||item.localId||"")}"></label><label>Quantidade<input id="details-edit-qty" type="number" min="0" value="${Number(item.quantity)||1}"></label><label>Conservação<select id="details-edit-condition">${["NM","LP","MP","HP","DM"].map(c=>`<option value="${c}"${c===(item.condition||"NM")?" selected":""}>${escapeHtml(conditionLabel(c))}</option>`).join("")}</select></label><label>Acabamento<select id="details-edit-finish">${["normal","foil","reverse"].map(f=>`<option value="${f}"${f===normalizeFinish(item.finish)?" selected":""}>${escapeHtml(FINISH_PT[f])}</option>`).join("")}</select></label><label>Preço manual (R$, opcional — em branco mantém o atual)<input id="details-edit-manual" inputmode="decimal" placeholder="ex.: 12,50"></label></div><div class="dialog-actions"><button class="secondary-btn" id="details-edit-cancel" type="button">Cancelar</button><button class="secondary-btn" id="details-pick-image" type="button">Escolher imagem</button><button class="primary-btn" id="details-edit-save" type="button">Salvar alterações</button></div><div id="details-image-picker" class="image-picker hidden"></div></div>
  <div class="dialog-actions details-actions"><button class="secondary-btn danger-btn" id="details-remove" type="button">Remover carta</button><button class="secondary-btn" id="details-edit" type="button">Editar</button><button class="secondary-btn" id="details-quote" type="button">Buscar cotação</button><button class="primary-btn" id="close-details" type="button">Fechar</button></div>`;
  const dlg=$("card-dialog");
  // v29: no celular a ficha abre como página em tela cheia (ver CSS).
  dlg.classList.add("details-page");
  if(dlg.open)dlg.close();
  dlg.showModal();
  initHoloCards();
  $("close-details").onclick=()=>dlg.close();
  const zoomBtn=$("details-zoom");if(zoomBtn)zoomBtn.onclick=()=>openZoom(item.image,item.name);
  // v49: favoritar. A estrela aparece no canto superior direito do tile e
  // a carta entra no filtro "Favoritas".
  $("details-favorite")?.addEventListener("click",e=>{
    e.preventDefault();
    item.favorite=!item.favorite;
    saveCollection();
    const b=$("details-favorite");
    if(b){b.textContent=item.favorite?"★":"☆";b.classList.toggle("is-fav",!!item.favorite);b.setAttribute("aria-label",item.favorite?"Remover dos favoritos":"Favoritar")}
    showToast(item.favorite?"Adicionada aos favoritos.":"Removida dos favoritos.");
  });
  $("details-quote").onclick=async()=>{
    const box=$("details-quote-box");if(box)box.classList.remove("hidden");
    selectedMypPrice=null;
    const found=await lookupGhPriceFirst(item);
    if(found)applyDetailsQuote(item);
    // Sem preço no GitHub Actions, lookupGhPriceFirst já chamou a consulta ao vivo.
  };
  // v43: busca ao vivo direto no MYP, sem passar pelo levantamento do
  // GitHub Actions — mostra todas as impressões para escolher a certa.
  $("details-quote-live")?.addEventListener("click",()=>{selectedMypPrice=null;lookupMypPrice(item)});
  // Quando o usuário escolhe uma impressão no resultado da cotação, aplica o preço à carta.
  $("myp-price-results")?.addEventListener("click",()=>{setTimeout(()=>applyDetailsQuote(item),80)});
  $("details-edit").onclick=()=>{const b=$("details-edit-box");if(b)b.classList.toggle("hidden")};
  // v68: seletor rápido de acabamento na ficha — marca Normal/Foil/Reverse
  // sem precisar abrir "Editar". Salva e sincroniza como qualquer edição.
  document.querySelectorAll(".finish-picker-btn").forEach(b=>b.onclick=()=>{
    item.finish=normalizeFinish(b.dataset.finish)||"normal";
    saveCollection();
    const hero=document.querySelector(".details-hero-img");
    if(hero){
      hero.classList.remove("tile-foil","tile-reverse");
      const fc=finishClass(item);
      if(fc)hero.classList.add(fc);
      hero.querySelector(".borda-holo")?.remove();
      hero.querySelector(".tile-finish-badge")?.remove();
      if(fc){
        hero.insertAdjacentHTML("afterbegin",holoBorder(item));
        hero.insertAdjacentHTML("beforeend",finishBadge(item));
      }
    }
    document.querySelectorAll(".finish-picker-btn").forEach(x=>x.classList.toggle("is-on",x.dataset.finish===normalizeFinish(item.finish)));
    initHoloCards();
  });
  $("details-edit-cancel").onclick=()=>$("details-edit-box")?.classList.add("hidden");
  // v54: abre o seletor com a pré-visualização das impressões.
  $("details-pick-image")?.addEventListener("click",()=>{showImagePicker(item)});
  $("details-edit-save").onclick=async()=>{
    const q=Math.floor(Number($("details-edit-qty")?.value));
    if(Number.isFinite(q)&&q>=0){
      if(q===0){
        if(!confirm(`Remover “${item.name}” da coleção?`))return;
        collection=collection.filter(c=>c!==item);saveCollection();dlg.close();showToast("Carta removida.");return;
      }
      item.quantity=q;
    }
    item.condition=$("details-edit-condition")?.value||item.condition;
    item.finish=normalizeFinish($("details-edit-finish")?.value)||"normal";
    // v43: editar nome, coleção e número da carta. Se a identidade mudou,
    // o preço antigo (da impressão anterior) é descartado — a carta volta
    // a "Sem cotação" e pode ser cotada de novo com "Buscar cotação".
    const newName=($("details-edit-name")?.value||"").trim();
    const newSet=($("details-edit-set")?.value||"").trim();
    const parsedNum=parseCardNumber($("details-edit-number")?.value||"");
    const totalChanged=parsedNum.total!=null&&(parsedNum.total??null)!==(item.setTotal??null);
    const identityChanged=(newName&&newName!==item.name)||newSet!==(item.setName||"")||parsedNum.localId!==(item.localId||"")||totalChanged;
    if(newName)item.name=newName;
    item.setName=newSet;
    item.localId=parsedNum.localId;
    if(parsedNum.total!=null)item.setTotal=parsedNum.total;
    if(identityChanged){
      item.referencePrice=null;item.referenceAvgPrice=null;
      item.mypInternalCode=null;item.mypCardCode=null;item.mypEditionCode=null;
      item.priceSource=null;item.priceUpdatedAt=null;
      item.manualPriceBackup=null;item.manualCheckedAt=null;
    }
    const manual=parseFloat(String($("details-edit-manual")?.value||"").replace(/\./g,"").replace(",","."));
    const manualSet=Number.isFinite(manual)&&manual>=0;
    if(manualSet){item.referencePrice=manual;item.referenceAvgPrice=null;item.priceUpdatedAt=Date.now();item.priceSource="Manual";item.manualCheckedAt=null;item.manualPriceBackup=null}
    saveCollection();openItemDetails(item);
    // v44: a imagem é da impressão anterior — busca a imagem e os dados da
    // impressão nova no catálogo.
    // v46: roda sempre que a identidade mudou, mesmo com preço manual —
    // antes, corrigir a carta e digitar o preço manual juntos deixava a
    // imagem antiga.
    if(identityChanged){
      const priceNote=!manualSet?" O preço foi descartado porque o nome/número mudou — use “Buscar cotação” para cotar de novo.":"";
      showToast("Carta atualizada. Buscando a imagem e os dados da impressão nova…");
      const ok=await refreshCardIdentity(item);
      openItemDetails(item);
      showToast(ok?`Imagem e dados atualizados para a impressão nova.${priceNote}`:`Não encontrei a impressão nova no catálogo — a imagem antiga foi mantida. Confira o nome e o número.${priceNote}`);
    }else{
      showToast("Carta atualizada.");
    }
  };
  $("details-remove").onclick=()=>{
    if(!confirm(`Remover “${item.name}” (${item.setName||""} · ${formatCardNumber(item)||""}) da coleção?`))return;
    collection=collection.filter(c=>c!==item);saveCollection();dlg.close();showToast("Carta removida.");
  };
  // Carta sem detalhes salvos: busca o detalhe no TCGdex ao abrir a ficha.
  // v48: carta manual (id "manual-...") não está no catálogo — não busca.
  if(!d0&&item.id&&!String(item.id).startsWith("manual-")){
    (async()=>{
      const full=await fetchBestDetail(item.id);
      if(token!==detailsFetchToken)return;
      if(!full){const el=$("details-loading");if(el)el.outerHTML=`<div class="card-details"><p class="detail-note">Não foi possível carregar os dados completos desta carta no catálogo. Os dados básicos acima continuam válidos.</p></div>`;return}
      const d=extractCardDetails(full);
      item.details=d;
      if(d&&!item.setName&&d.setName)item.setName=d.setName;
      const dt=setTotalOf(full);
      if(!item.setTotal&&dt)item.setTotal=dt;
      saveCollection();
      if(dlg.open)openItemDetails(item);
    })();
  }
  // v44: a imagem guardada é da impressão anterior (número da imagem
  // diferente do número cadastrado) — atualiza sozinha ao abrir a ficha.
  if(isCardImageStale(item)&&!identityRepairTried.has(itemKey(item))){
    refreshCardIdentity(item).then(ok=>{if(ok&&dlg.open)openItemDetails(item)});
  }
}
// Página Valorização: total só com cartas cotadas, contagem com/sem cotação, carta mais valiosa e lista por carta.
function renderValue(){
  const totalEl=$("value-total"),quotedEl=$("value-quoted"),unquotedEl=$("value-unquoted"),listEl=$("value-list");
  if(!totalEl||!listEl)return;
  const withPrice=c=>c.referencePrice!==null&&c.referencePrice!==undefined&&c.referencePrice!==""&&Number.isFinite(Number(c.referencePrice));
  const quoted=collection.filter(withPrice);
  const unquoted=collection.filter(c=>!withPrice(c));
  const total=quoted.reduce((s,c)=>s+Number(c.referencePrice)*(Number(c.quantity)||1),0);
  totalEl.textContent=quoted.length?money(total):"—";
  quotedEl.textContent=quoted.length.toLocaleString("pt-BR");
  unquotedEl.textContent=unquoted.length.toLocaleString("pt-BR");
  const quotedUnits=quoted.reduce((s,c)=>s+(Number(c.quantity)||1),0);
  const unquotedUnits=unquoted.reduce((s,c)=>s+(Number(c.quantity)||1),0);
  const foot=$("value-quoted-foot");if(foot)foot.textContent=`${quotedUnits.toLocaleString("pt-BR")} ${quotedUnits===1?"unidade":"unidades"} com preço registrado`;
  // v31: "Carta mais valiosa" agora é o 2º cartão da linha de resumo
  // (preço unitário no valor, nome e coleção na descrição).
  const top=[...quoted].sort((a,b)=>Number(b.referencePrice)-Number(a.referencePrice))[0];
  const topPriceEl=$("value-top-price"),topNameEl=$("value-top-name");
  if(topPriceEl)topPriceEl.textContent=top?money(top.referencePrice):"—";
  if(topNameEl)topNameEl.textContent=top?`${top.name}${top.setName?` · ${top.setName}`:""}`:"Nenhuma carta com cotação";
  // v42: botão de buscar as cotações pendentes — mostra quantas faltam,
  // fica desabilitado enquanto a busca roda ou quando não falta nenhuma.
  const quoteBtn=$("value-quote-all"),stopBtn=$("value-quote-stop");
  if(quoteBtn){
    if(liveQuoteRunning){quoteBtn.disabled=true;quoteBtn.textContent="Buscando cotações…"}
    else{quoteBtn.disabled=!unquoted.length;quoteBtn.textContent=unquoted.length?`Buscar cotações pendentes (${unquoted.length})`:"Todas as cartas têm cotação"}
  }
  if(stopBtn)stopBtn.classList.toggle("hidden",!liveQuoteRunning);
  if(!collection.length){
    listEl.innerHTML=`<div class="empty-state"><div class="empty-icon">▧</div><strong>Nenhuma carta por enquanto</strong><span>Leia sua primeira carta para começar a valorização.</span></div>`;
    return;
  }
  // v52: a lista é ordenada pelo valor UNITÁRIO (da carta mais cara para
  // a mais barata); cartas com o mesmo valor ficam em ordem alfabética
  // (nome A→Z). Sem cotação conta como 0, fica no fim, e entre elas
  // também vale a ordem alfabética.
  const rows=[...collection].sort((a,b)=>((Number(b.referencePrice)||0)-(Number(a.referencePrice)||0))||nameCompare(a.name,b.name));
  listEl.innerHTML=rows.map(c=>{
    const q=Number(c.quantity)||1;
    const priced=withPrice(c);
    return `<div class="value-row" data-key="${escapeAttr(itemKey(c))}" tabindex="0" role="button" aria-label="Ver detalhes de ${escapeAttr(c.name)}">${c.image?`<img class="value-row-thumb" src="${escapeAttr(c.image)}" alt="" loading="lazy">`:`<span class="value-row-thumb value-row-noimg">▧</span>`}<div class="value-row-main"><strong>${escapeHtml(c.name)}</strong><span>${escapeHtml(c.setName||"")} · ${escapeHtml(formatCardNumber(c)||"")} · ${q}x</span></div><div class="value-row-price"><b>${priced?money(Number(c.referencePrice)):"—"}</b></div></div>`;
  }).join("")+`<p class="hint">Cartas sem cotação: ${unquoted.length.toLocaleString("pt-BR")} diferentes (${unquotedUnits.toLocaleString("pt-BR")} unidades) não entram no total.</p>`;
}
// v26: filtros de raridade. A chave é a raridade do TCGdex normalizada
// (details.rarity, em inglês); o rótulo é o usado pelo Guilherme. "Rara
// Ultra" cobre "Ultra Rare" (e "Rare Ultra", caso apareça); "Rara Mega
// Ataque" é o "Mega Attack Rare" e "Mega Rara Hiper" é o "Mega Hyper
// Rare" da coleção Megaevolução — ambos confirmados no catálogo ao vivo.
const RARITY_FILTERS=[
  ["common","Comum"],["uncommon","Incomum"],["rare","Rara"],
  ["double rare","Rara Dupla"],["ultra rare","Rara Ultra"],
  ["illustration rare","Ilustração Rara"],
  ["special illustration rare","Ilustração Rara Especial"],
  ["mega attack rare","Rara Mega Ataque"],
  ["mega hyper rare","Mega Rara Hiper"]
];
// Raridade normalizada da carta, para o filtro ("rare ultra" vira
// "ultra rare"). Sem details.rarity, a carta só aparece no "Padrão".
function rarityKey(c){
  const n=normalize(c.details?.rarity||"");
  return n==="rare ultra"?"ultra rare":n;
}
// v25: monta as opções do filtro da Coleção conforme o que existe
// cadastrado. "Padrão" aparece sempre e é a primeira opção. Cada filtro
// de tipo/estágio/mecânica/raridade só entra na lista quando há pelo
// menos uma carta cadastrada que se encaixa nele; quando a última carta
// daquele filtro sai da coleção, a opção some. Se o filtro selecionado
// deixar de existir, volta para "Padrão".
// v51: nome da coleção em português para o filtro. Nomes oficiais
// brasileiros (Copag/Pokémon Estampas Ilustradas), conferidos na
// Bulbapedia e no site oficial. Só muda o rótulo exibido — o nome
// guardado na carta e o valor do filtro continuam o original. Coleção
// fora da tabela aparece com o nome guardado.
const SET_PT={
  "Scarlet & Violet":"Escarlate e Violeta",
  "Paldea Evolved":"Evoluções em Paldea",
  "Obsidian Flames":"Obsidiana em Chamas",
  "Paradox Rift":"Fenda Paradoxal",
  "Paldean Fates":"Destinos de Paldea",
  "Temporal Forces":"Forças Temporais",
  "Twilight Masquerade":"Máscaras do Crepúsculo",
  "Shrouded Fable":"Fábulas Nebulosas",
  "Stellar Crown":"Coroa Estelar",
  "Surging Sparks":"Fagulhas Impetuosas",
  "Prismatic Evolutions":"Evoluções Prismáticas",
  "Journey Together":"Amigos de Jornada",
  "Destined Rivals":"Rivais Predestinados",
  "Black Bolt":"Raio Preto",
  "White Flare":"Fogo Branco",
  "Mega Evolution":"Megaevolução",
  "Phantasmal Flames":"Fogo Fantasmagórico",
  "Ascended Heroes":"Heróis Excelsos",
  "Base Set":"Coleção Básica",
  "Jungle":"Selva",
  "Fossil":"Fóssil",
  "Evolutions":"Evoluções",
  "Celebrations":"Celebrações",
  "Crown Zenith":"Realeza Absoluta",
  "Lost Origin":"Origem Perdida",
  "Silver Tempest":"Tempestade Prateada",
  "Evolving Skies":"Céus em Evolução"
};
function setDisplayName(stored){return SET_PT[stored]||stored}
// v53: o usuário digita a coleção em português ("Evoluções Prismáticas"),
// mas o catálogo traz o nome em inglês ("Prismatic Evolutions"). Converte
// o nome digitado para o inglês antes de comparar na busca. Chaves
// normalizadas (sem acento/maiúscula) para aceitar "Evolucoes" também.
const SET_EN=Object.fromEntries(Object.entries(SET_PT).map(([en,pt])=>[normalize(pt),en]));
function setNameEn(stored){return SET_EN[normalize(stored||"")]||stored}
function renderCollectionFilter(){
  const sel=$("collection-filter");if(!sel)return;
  const prev=sel.value||"default";
  const hasType={},hasSub={},hasRarity={};
  // v49: "Favoritas" logo depois de "Padrão"; coleções por último, em
  // ordem alfabética (só as que têm carta cadastrada).
  const hasFavorite=collection.some(c=>c.favorite);
  // v50: "Cartas repetidas" — só aparece quando há carta com 2+ unidades.
  const hasDuplicates=collection.some(c=>(Number(c.quantity)||1)>=2);
  // v69: "Brilhantes" — só aparece quando há carta foil ou reverse foil.
  const hasShiny=collection.some(c=>normalizeFinish(c.finish)!=="normal");
  // v51: as coleções são ordenadas e exibidas pelo nome em português.
  const setNames=[...new Set(collection.map(c=>(c.setName||"").trim()).filter(Boolean))].sort((a,b)=>nameCompare(setDisplayName(a),setDisplayName(b)));
  for(const c of collection){
    const k=classifyCard(c);
    if(k&&k.kind==="pokemon"){
      hasType[k.type]=true;
      // O estágio do filtro é o estágio REAL da carta (details.stage), não
      // o "sub" da classificação: uma carta Estágio 2 com mecânica especial
      // (ex, V, VMAX...) aparece tanto em "Estágio 2" quanto em "Mecânicas
      // Especiais". O "sub" da classificação dá prioridade à mecânica e
      // esconderia a carta do filtro de estágio.
      if(k.sub==="special")hasSub.special=true;
      const st=nkey(c.details?.stage).replace(/-/g,"");
      if(st==="basic"||st==="baby"||st==="restored")hasSub.basic=true;
      else if(st==="stage1")hasSub.stage1=true;
      else if(st==="stage2")hasSub.stage2=true;
    }
    const rk=rarityKey(c);
    if(RARITY_FILTERS.some(([v])=>v===rk))hasRarity[rk]=true;
  }
  const defs=[["default","Padrão"],
    ...(hasFavorite?[["favorites","Favoritas"]]:[]),
    ...(hasDuplicates?[["duplicates","Cartas repetidas"]]:[]),
    ...(hasShiny?[["shiny","Brilhantes"]]:[]),
    ...TYPE_GROUPS.map(g=>[g.key,g.label]),
    ["basic","Básicos"],["stage1","Estágio 1"],["stage2","Estágio 2"],["special","Mecânicas Especiais"],
    ...RARITY_FILTERS,
    ...setNames.map(n=>[`set:${n}`,setDisplayName(n)])];
  const avail=defs.filter(([v])=>v==="default"||v==="favorites"||v==="duplicates"||v==="shiny"||v.startsWith("set:")||hasType[v]||hasSub[v]||hasRarity[v]);
  sel.innerHTML=avail.map(([v,l])=>`<option value="${escapeAttr(v)}">${escapeHtml(l)}</option>`).join("");
  sel.value=avail.some(([v])=>v===prev)?prev:"default";
}
function renderCollection(){
  const q=($("collection-search")?.value||"").toLocaleLowerCase("pt-BR");
  let items=collection.filter(c=>`${c.name} ${c.setName||""} ${c.localId||""}`.toLocaleLowerCase("pt-BR").includes(q));
  // v25: o seletor da Coleção é um FILTRO dinâmico. "Padrão" (sempre a
  // primeira opção) mostra todas as cartas na organização atual
  // (hierarquia da v23, sem ordenar por data ou por nome). Depois vêm os
  // filtros de cartas Pokémon — por tipo (Planta, Fogo, Água, Raios,
  // Psíquico, Lutador, Escuridão, Metálico, Dragão, Incolor), por estágio
  // (Básicos, Estágio 1 e Estágio 2, todos os tipos) e Mecânicas
  // Especiais (todos os tipos). Cada filtro só aparece quando há pelo
  // menos uma carta cadastrada que se encaixa nele (ver
  // renderCollectionFilter). A ordenação em si continua em
  // renderGroupedCollection (hierarchyKey).
  renderCollectionFilter();
  const mode=$("collection-filter")?.value||"default";
  const match=c=>{
    // v49: favoritas e coleções. A coleção usa o nome exato da coleção
    // (setName); a ordenação continua a padrão (renderGroupedCollection).
    if(mode==="favorites")return !!c.favorite;
    // v50: repetidas — 2 unidades ou mais da mesma carta.
    if(mode==="duplicates")return (Number(c.quantity)||1)>=2;
    // v69: brilhantes — foil ou reverse foil.
    if(mode==="shiny")return normalizeFinish(c.finish)!=="normal";
    if(mode.startsWith("set:"))return (c.setName||"").trim()===mode.slice(4);
    // Raridade: vale para qualquer carta com details.rarity (Pokémon,
    // Treinador e Energia), não só Pokémon.
    if(RARITY_FILTERS.some(([v])=>v===mode))return rarityKey(c)===mode;
    const k=classifyCard(c);
    if(!k||k.kind!=="pokemon")return false;
    // Estágio pelo estágio real da carta (ver renderCollectionFilter):
    // uma Estágio 2 ex aparece em "Estágio 2" e em "Mecânicas Especiais".
    if(mode==="basic"||mode==="stage1"||mode==="stage2"){
      const st=nkey(c.details?.stage).replace(/-/g,"");
      if(mode==="basic")return st==="basic"||st==="baby"||st==="restored";
      return st===mode;
    }
    if(mode==="special")return k.sub==="special";
    return k.type===mode;
  };
  if(mode!=="default"){
    items=items.filter(match);
    // v27: com um filtro selecionado, o subtítulo acompanha o nome da
    // categoria e conta quantas cartas (unidades, como o subtítulo atual)
    // estão cadastradas nela — contadas na coleção inteira, não só no
    // que a busca de texto deixou visível. Sem filtro, o subtítulo
    // continua como o renderStats() define ("N cartas na sua coleção").
    const sel=$("collection-filter");
    const label=sel&&sel.selectedIndex>=0?sel.options[sel.selectedIndex].textContent:mode;
    const matched=collection.filter(match);
    // v51: no filtro de repetidas, o contador é de cartas DIFERENTES
    // repetidas (ex.: uma 2x e outra 3x = 2 cartas repetidas, não 5).
    const count=mode==="duplicates"?matched.length:matched.reduce((n,c)=>n+(Number(c.quantity)||1),0);
    $("collection-subtitle").textContent=`${label} — ${count} ${count===1?"carta":"cartas"}`;
  }else{
    // v55: ao voltar para "Padrão", o subtítulo volta ao padrão — antes
    // ficava mostrando o filtro anterior.
    renderStats();
  }
  $("collection-grid").className="";
  $("collection-grid").innerHTML=items.length?renderGroupedCollection(items):`<div class="empty-state"><div class="empty-icon">▧</div><strong>${collection.length?"Nenhum resultado":"Nenhuma carta por enquanto"}</strong><span>${collection.length?"Ajuste a busca ou o filtro.":"Use o leitor para começar seu inventário."}</span></div>`;
  // v57: a seção de cartas não encontradas só aparece no filtro Padrão.
  renderUnrecognizedSection();
  // v69: o holo é ligado aqui (e não só no renderAll), porque o filtro, a
  // busca e a troca de aba redesenham a grade chamando renderCollection()
  // direto. Sem isso o recorte (--recorte/--anel) nunca era calculado e o
  // arco-íris cobria a carta inteira — igual ao efeito antigo da v65.
  initHoloCards();
  if(collection.some(needsBackfill))backfillDetails();
}
function setQuantity(key,value){
  const item=collection.find(c=>itemKey(c)===key);if(!item)return;
  let q=Math.floor(Number(value));if(!Number.isFinite(q)||q<0)q=Number(item.quantity)||1;
  if(q===0){
    if(!confirm(`Remover “${item.name}” da coleção?`)){renderCollection();return}
    collection=collection.filter(c=>c!==item);
  }else item.quantity=q;
  saveCollection();
}
$("collection-grid").addEventListener("click",e=>{
  // v15: qualquer parte do tile (imagem incluída) abre a ficha da carta.
  // v29: o tile não tem mais editor de quantidade — ele saiu do tile e a
  // quantidade passou a ser editada só na ficha (botão Editar).
  if(e.target.closest("a,button,input,select"))return;
  const tileEl=e.target.closest(".card-tile");if(!tileEl)return;
  const item=collection.find(c=>itemKey(c)===tileEl.dataset.key);if(item)openItemDetails(item);
});
$("collection-grid").addEventListener("keydown",e=>{
  if(e.key!=="Enter"&&e.key!==" ")return;
  const tileEl=e.target.closest(".card-tile");if(!tileEl||e.target.closest("input,select,button,a"))return;
  e.preventDefault();
  const item=collection.find(c=>itemKey(c)===tileEl.dataset.key);if(item)openItemDetails(item);
});
$("collection-search").addEventListener("input",renderCollection);
$("collection-filter").addEventListener("change",renderCollection);
$("manual-search")?.addEventListener("click",manualSearchCard);
$("value-quote-all")?.addEventListener("click",()=>{autoQuoteDismissed=false;quoteUnquotedCards()});
$("value-quote-stop")?.addEventListener("click",()=>{autoQuoteDismissed=true;liveQuoteStop=true});
["manual-name","manual-set","manual-number","manual-qty"].forEach(id=>{$(id)?.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();manualSearchCard()}})});
// v32: liga a linha de "Valor por carta" à carta registrada na coleção —
// tocar na linha abre a ficha da carta (em tela cheia no celular).
function openValueRow(rowEl){
  if(!rowEl)return;
  const item=collection.find(c=>itemKey(c)===rowEl.dataset.key);
  if(item)openItemDetails(item);
}
$("value-list").addEventListener("click",e=>{
  const rowEl=e.target.closest(".value-row");if(!rowEl)return;
  openValueRow(rowEl);
});
$("value-list").addEventListener("keydown",e=>{
  if(e.key!=="Enter"&&e.key!==" ")return;
  const rowEl=e.target.closest(".value-row");if(!rowEl)return;
  e.preventDefault();
  openValueRow(rowEl);
});

async function startCamera(){
  try{
    stopCamera();
    if(!navigator.mediaDevices?.getUserMedia)throw new Error("Este navegador não oferece acesso à câmera.");
    cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false});
    const video=$("camera-video");video.srcObject=cameraStream;video.hidden=false;
    await video.play();
    $("camera-placeholder").classList.add("hidden");
    $("capture-card").disabled=false;
    $("start-camera").textContent="Parar câmera";
    document.body.classList.add("camera-fullscreen");
    liveRecognitionEnabled=true;lastLiveText="";stableLiveText="";stableLiveCount=0;liveVotes=[];lastAmbiguousKey="";liveCandidatesShown=false;liveReadCount=0;
    $("recognition-status").textContent="Câmera ativa. Inicializando reconhecimento automático…";
    // v33: a detecção da borda (OpenCV.js) carrega em segundo plano; se falhar,
    // o leitor continua com a moldura fixa e o recorte central de antes.
    loadOpenCv();
    startOverlayDetection();
    runLiveRecognition();
  }catch(err){
    stopCamera();showToast("Não foi possível abrir a câmera. Verifique a permissão.");
    $("recognition-status").textContent="Câmera indisponível: "+err.message;
  }
}
function stopCamera(){
  liveRecognitionEnabled=false;
  stopOverlayDetection();
  document.body.classList.remove("camera-fullscreen");
  if(scanTimer){clearTimeout(scanTimer);scanTimer=null}
  if(cameraStream){cameraStream.getTracks().forEach(t=>t.stop());cameraStream=null}
  if($("camera-video")){$("camera-video").srcObject=null;$("camera-video").hidden=true;$("camera-placeholder").classList.remove("hidden");$("capture-card").disabled=true;$("start-camera").textContent="Abrir câmera"}
  scanBusy=false;
}
$("start-camera").addEventListener("click",()=>cameraStream?stopCamera():startCamera());
$("capture-card").addEventListener("click",()=>{
  const v=$("camera-video"),c=$("capture-canvas");
  if(!v.videoWidth){showToast("Aguarde a câmera iniciar.");return}
  c.width=v.videoWidth;c.height=v.videoHeight;c.getContext("2d").drawImage(v,0,0);
  capturedDataUrl=c.toDataURL("image/jpeg",.9);
  identifyImage(capturedDataUrl);
});
$("photo-upload").addEventListener("change",async e=>{
  const file=e.target.files?.[0];if(!file)return;
  const reader=new FileReader();reader.onload=()=>{capturedDataUrl=reader.result;identifyImage(capturedDataUrl)};reader.readAsDataURL(file);e.target.value="";
});
// v33: borda adaptativa com OpenCV.js (WebAssembly, carregado sob demanda).
// A cada ~220 ms procura o quadrilátero da carta no vídeo e desenha a borda
// seguindo a posição e a inclinação dela: amarela enquanto acompanha, verde
// quando trava (estável). Sem carta na tela, fica a moldura fixa de antes.
// Se o OpenCV não carregar (offline, por exemplo), o leitor continua igual.
const OPENCV_URLS=["https://docs.opencv.org/4.10.0/opencv.js","https://docs.opencv.org/4.8.0/opencv.js"];
async function loadOpenCv(){
  if(cvReady||cvLoading||cvFailed)return;
  cvLoading=true;
  try{
    // v36: tenta baixar de novo se o primeiro endereço falhar (o arquivo tem
    // ~8 MB e, no celular, a primeira tentativa pode falhar).
    let loaded=false;
    for(const url of OPENCV_URLS){
      try{await loadScript(url);loaded=true;break}catch{/* tenta o próximo */}
    }
    if(!loaded)throw new Error("Falha ao baixar o OpenCV.");
    if(!(window.cv&&window.cv.Mat)){
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error("Tempo esgotado ao carregar o OpenCV.")),25000);
        window.cv.onRuntimeInitialized=()=>{clearTimeout(timer);resolve()};
      });
    }
    cvReady=!!(window.cv&&window.cv.Mat);
    if(!cvReady)cvFailed=true;
  }catch{cvFailed=true}
  finally{cvLoading=false}
  if(cvFailed)showToast("A borda adaptativa não carregou — o leitor continua com a moldura fixa.");
}
function startOverlayDetection(){
  stopOverlayDetection();
  const tick=()=>{
    if(!cameraStream){overlayTimer=null;return}
    try{detectCardQuad()}catch{}
    overlayTimer=setTimeout(tick,220);
  };
  tick();
}
function stopOverlayDetection(){
  if(overlayTimer){clearTimeout(overlayTimer);overlayTimer=null}
  lockedQuad=null;lastQuad=null;quadStableCount=0;
  const ov=$("scan-overlay");
  if(ov){const ctx=ov.getContext("2d");if(ctx)ctx.clearRect(0,0,ov.width,ov.height)}
  $("camera-stage")?.classList.remove("has-quad");
}
function orderQuadPoints(pts){
  // Ordena 4 pontos como topo-esquerda, topo-direita, base-direita, base-esquerda.
  const bySum=[...pts].sort((a,b)=>(a.x+a.y)-(b.x+b.y));
  const tl=bySum[0],br=bySum[3];
  // Dos dois restantes, o topo-direita tem o maior (x-y) e a base-esquerda o menor.
  const rest=[bySum[1],bySum[2]].sort((a,b)=>(b.x-b.y)-(a.x-a.y));
  return [tl,rest[0],br,rest[1]];
}
const detectCanvas=document.createElement("canvas");
function detectCardQuad(){
  const video=$("camera-video");
  if(!video||!video.videoWidth||!cvReady)return;
  const stage=$("camera-stage"),ov=$("scan-overlay");
  if(!stage||!ov)return;
  const small=detectCanvas;
  const SW=480,SH=Math.round(SW*video.videoHeight/video.videoWidth);
  small.width=SW;small.height=SH;
  small.getContext("2d",{willReadFrequently:true}).drawImage(video,0,0,SW,SH);
  let src=null,gray=null,blur=null,edges=null,contours=null,hierarchy=null;
  let quad=null;
  try{
    src=cv.imread(small);
    gray=new cv.Mat();blur=new cv.Mat();edges=new cv.Mat();
    cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray,blur,new cv.Size(5,5),0);
    cv.Canny(blur,edges,50,150);
    contours=new cv.MatVector();hierarchy=new cv.Mat();
    // v36: RETR_LIST também acha os contornos internos (a borda interna da
    // carta costuma ser mais limpa que a externa numa mesa cheia de coisas) e
    // os limites ficaram mais frouxos (área mínima 6%, proporção 0,40–1,25,
    // lado mínimo 60 px) para a carta ser encontrada mesmo mais longe.
    cv.findContours(edges,contours,hierarchy,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE);
    const frameArea=SW*SH;
    let bestArea=0;
    for(let i=0;i<contours.size();i++){
      const c=contours.get(i);
      const area=cv.contourArea(c);
      if(area<frameArea*0.06||area>frameArea*0.95||area<=bestArea)continue;
      const peri=cv.arcLength(c,true);
      const ap=new cv.Mat();
      cv.approxPolyDP(c,ap,0.02*peri,true);
      if(ap.rows===4&&cv.isContourConvex(ap)){
        const pts=[];
        for(let p=0;p<4;p++)pts.push({x:ap.data32S[p*2],y:ap.data32S[p*2+1]});
        const ordered=orderQuadPoints(pts);
        const topW=Math.hypot(ordered[1].x-ordered[0].x,ordered[1].y-ordered[0].y);
        const botW=Math.hypot(ordered[2].x-ordered[3].x,ordered[2].y-ordered[3].y);
        const leftH=Math.hypot(ordered[3].x-ordered[0].x,ordered[3].y-ordered[0].y);
        const rightH=Math.hypot(ordered[2].x-ordered[1].x,ordered[2].y-ordered[1].y);
        const ratio=((topW+botW)/2)/Math.max(1,(leftH+rightH)/2);
        if(ratio>=0.40&&ratio<=1.25&&(topW+botW)/2>60){bestArea=area;quad=ordered}
      }
      ap.delete();
    }
    if(quad){
      lastQuadAt=Date.now();
      if(lastQuad){
        const move=Math.max(...quad.map((p,i)=>Math.hypot(p.x-lastQuad[i].x,p.y-lastQuad[i].y)));
        quadStableCount=move<12?quadStableCount+1:0;
      }else quadStableCount=0;
      lastQuad=quad;
      if(quadStableCount>=3){
        const sx=video.videoWidth/SW,sy=video.videoHeight/SH;
        lockedQuad=quad.map(p=>({x:p.x*sx,y:p.y*sy}));
      }else lockedQuad=null;
    }else{
      lastQuad=null;quadStableCount=0;lockedQuad=null;
    }
  }finally{
    if(contours)contours.delete();
    if(hierarchy)hierarchy.delete();
    if(edges)edges.delete();
    if(blur)blur.delete();
    if(gray)gray.delete();
    if(src)src.delete();
  }
  // Desenha a borda no canvas sobre o vídeo (o vídeo usa object-fit:contain,
  // então o mapeamento leva em conta o letterboxing).
  const sw=stage.clientWidth,sh=stage.clientHeight;
  if(ov.width!==sw||ov.height!==sh){ov.width=sw;ov.height=sh}
  const ctx=ov.getContext("2d");
  ctx.clearRect(0,0,sw,sh);
  if(!quad){stage.classList.remove("has-quad");return}
  stage.classList.add("has-quad");
  const scale=Math.min(sw/video.videoWidth,sh/video.videoHeight);
  const ox=(sw-video.videoWidth*scale)/2,oy=(sh-video.videoHeight*scale)/2;
  const map=p=>({x:ox+p.x*(video.videoWidth/SW)*scale,y:oy+p.y*(video.videoHeight/SH)*scale});
  const pts=quad.map(map);
  const locked=quadStableCount>=3;
  ctx.strokeStyle=locked?"#22c55e":"#f59e0b";
  ctx.lineWidth=3;ctx.lineJoin="round";
  ctx.beginPath();
  pts.forEach((p,i)=>{if(i===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y)});
  ctx.closePath();ctx.stroke();
  ctx.fillStyle=locked?"#22c55e":"#f59e0b";
  pts.forEach(p=>{ctx.beginPath();ctx.arc(p.x,p.y,4,0,Math.PI*2);ctx.fill()});
}
// v33: "desempena" a carta travada (perspectiva corrigida para 600×825) para
// o OCR ler a carta inclinada como se estivesse reta. Só vale quando a borda
// está verde (travada); sem trava, devolve null e o OCR usa o recorte fixo.
function warpedCardCanvas(){
  if(!lockedQuad||!cvReady)return null;
  const video=$("camera-video");
  if(!video||!video.videoWidth)return null;
  const srcCanvas=document.createElement("canvas");
  srcCanvas.width=video.videoWidth;srcCanvas.height=video.videoHeight;
  srcCanvas.getContext("2d",{willReadFrequently:true}).drawImage(video,0,0);
  let src=null,dst=null,M=null,srcPts=null,dstPts=null;
  try{
    src=cv.imread(srcCanvas);
    const W=600,H=825;
    srcPts=cv.matFromArray(4,1,cv.CV_32FC2,[lockedQuad[0].x,lockedQuad[0].y,lockedQuad[1].x,lockedQuad[1].y,lockedQuad[2].x,lockedQuad[2].y,lockedQuad[3].x,lockedQuad[3].y]);
    dstPts=cv.matFromArray(4,1,cv.CV_32FC2,[0,0,W,0,W,H,0,H]);
    M=cv.getPerspectiveTransform(srcPts,dstPts);
    dst=new cv.Mat();
    cv.warpPerspective(src,dst,M,new cv.Size(W,H));
    const out=document.createElement("canvas");out.width=W;out.height=H;
    cv.imshow(out,dst);
    return out;
  }catch{return null}
  finally{
    if(srcPts)srcPts.delete();
    if(dstPts)dstPts.delete();
    if(M)M.delete();
    if(dst)dst.delete();
    if(src)src.delete();
  }
}
async function getOcrWorker(){
  if(ocrWorker)return ocrWorker;
  if(!window.Tesseract)await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js");
  $("recognition-status").textContent="Preparando o reconhecimento local (primeiro uso)…";
  ocrWorker=await Tesseract.createWorker("por+eng",1,{logger:m=>{
    if(m.status==="recognizing text")$("recognition-status").textContent=`Lendo carta: ${Math.round((m.progress||0)*100)}%`;
  }});
  return ocrWorker;
}
function makeLiveFrame(){
  const video=$("camera-video"),canvas=$("capture-canvas");
  if(!video.videoWidth||!video.videoHeight)return null;
  // Recorte central aproximado da moldura visual para reduzir o fundo ao redor da carta.
  const cardRatio=0.714; // largura/altura aproximada de uma carta Pokémon padrão
  let sw=Math.min(video.videoWidth*.68,video.videoHeight*.86*cardRatio);
  let sh=sw/cardRatio;
  if(sh>video.videoHeight*.86){sh=video.videoHeight*.86;sw=sh*cardRatio}
  sw=Math.round(sw);sh=Math.round(sh);
  const sx=Math.max(0,Math.round((video.videoWidth-sw)/2)),sy=Math.max(0,Math.round((video.videoHeight-sh)/2));
  canvas.width=720;canvas.height=Math.round(720/cardRatio);
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(video,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
  return canvas;
}
// OCR direcionado (v8): o OCR da carta inteira é barulhento (arte, texto dos
// ataques, foil/reflexo). Primeiro lê só a faixa do nome (topo, ~0–18%) e a
// faixa do número (base, ~últimos 12%), com tons de cinza + contraste.
// Só usa a carta inteira como fallback, quando nome+número não casam.
function drawSourceToCanvas(source){
  const w=source.videoWidth||source.naturalWidth||source.width||0;
  const h=source.videoHeight||source.naturalHeight||source.height||0;
  if(!w||!h)return null;
  const scale=Math.min(1,1100/Math.max(w,h));
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  canvas.getContext("2d",{willReadFrequently:true}).drawImage(source,0,0,canvas.width,canvas.height);
  return canvas;
}
function cropAndPreprocess(base,x0,y0,x1,y1){
  const sx=Math.round(base.width*x0),sy=Math.round(base.height*y0);
  const sw=Math.max(1,Math.round(base.width*(x1-x0))),sh=Math.max(1,Math.round(base.height*(y1-y0)));
  const outW=900,outH=Math.max(1,Math.round(outW*sh/sw));
  const canvas=document.createElement("canvas");canvas.width=outW;canvas.height=outH;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(base,sx,sy,sw,sh,0,0,outW,outH);
  try{
    const img=ctx.getImageData(0,0,outW,outH),data=img.data;
    for(let i=0;i<data.length;i+=4){
      const gray=0.299*data[i]+0.587*data[i+1]+0.114*data[i+2];
      const v=Math.max(0,Math.min(255,Math.round((gray-128)*1.35+128)));
      data[i]=v;data[i+1]=v;data[i+2]=v;
    }
    ctx.putImageData(img,0,0);
  }catch{}
  return canvas;
}
function imageFromDataUrl(dataUrl){
  return new Promise((resolve,reject)=>{
    const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error("Não foi possível carregar a imagem."));img.src=dataUrl;
  });
}
// v37: empilha a faixa do nome (topo) e a faixa do número (base) numa só
// imagem, para o Tesseract ler as duas numa única passada.
function combineStrips(baseCanvas){
  const nameCanvas=cropAndPreprocess(baseCanvas,0,0,1,0.18);
  const numberCanvas=cropAndPreprocess(baseCanvas,0,0.88,1,1);
  const out=document.createElement("canvas");
  out.width=Math.max(nameCanvas.width,numberCanvas.width);
  out.height=nameCanvas.height+numberCanvas.height;
  const ctx=out.getContext("2d");
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,out.width,out.height);
  ctx.drawImage(nameCanvas,0,0);
  ctx.drawImage(numberCanvas,0,nameCanvas.height);
  return out;
}
// v38: leitura dedicada só do número da carta (ex.: 057/182). O número é
// impresso numa fonte limpa e pequena; com os caracteres limitados a
// dígitos + "/" e o modo de 1 linha, o Tesseract acerta muito mais do que
// na passada geral. Só é usada quando o nome bateu mas o número não.
async function readCardNumber(worker,baseCanvas){
  try{
    const numCanvas=cropAndPreprocess(baseCanvas,0,0.88,1,1);
    await worker.setParameters({tessedit_char_whitelist:"0123456789/",tessedit_pageseg_mode:"7"});
    const {data}=await worker.recognize(numCanvas);
    return (data.text||"").trim();
  }catch{return ""}
  finally{
    try{await worker.setParameters({tessedit_char_whitelist:"",tessedit_pageseg_mode:"3"})}catch{}
  }
}
const EMPTY_CANDIDATES_HTML=`<div class="recognition-empty"><span>✧</span><strong>Nenhuma carta identificada</strong><p>Quando a câmera reconhecer uma carta, as melhores correspondências aparecerão aqui.</p></div>`;
function clearLiveCandidates(){
  const list=$("candidate-list");
  if(list)list.innerHTML=EMPTY_CANDIDATES_HTML;
}

// --- Cartas não reconhecidas (v39) ---
// Quando o leitor não identifica uma carta, ela é guardada aqui (só neste
// aparelho, sem sincronizar) com a foto e o texto lido, para corrigir depois
// em Administração: edita o nome e faz a busca manual no catálogo.
const UNRECOGNIZED_KEY="pokecolecao.unrecognized.v1";
const UNRECOGNIZED_MAX=30;
let lastUnrecognizedAt=0;
function loadUnrecognized(){try{return JSON.parse(localStorage.getItem(UNRECOGNIZED_KEY)||"[]")}catch{return[]}}
function saveUnrecognized(list){try{localStorage.setItem(UNRECOGNIZED_KEY,JSON.stringify(list))}catch{}}
function snapshotDataUrl(canvas,maxW=240){
  try{
    const w=canvas.width,h=canvas.height,scale=Math.min(1,maxW/w);
    const out=document.createElement("canvas");
    out.width=Math.max(1,Math.round(w*scale));out.height=Math.max(1,Math.round(h*scale));
    out.getContext("2d").drawImage(canvas,0,0,out.width,out.height);
    return out.toDataURL("image/jpeg",0.65);
  }catch{return ""}
}
function guessNameFromOcr(text){
  const line=(text||"").split(/\r?\n/).map(s=>s.trim()).find(s=>/[A-Za-zÀ-ÿ]{3,}/.test(s));
  return line||"";
}
function maybeAddUnrecognized(text,baseCanvas,numberHint,source){
  const now=Date.now();
  if(now-lastUnrecognizedAt<8000)return; // no máximo 1 a cada 8 s
  const list=loadUnrecognized();
  const norm=normalize(text).replace(/\s+/g," ");
  if(list.some(e=>e.norm===norm))return; // mesma leitura de novo
  list.unshift({id:"u"+now.toString(36)+Math.floor(Math.random()*1e4).toString(36),text:(text||"").trim().slice(0,500),norm,number:numberHint||"",image:baseCanvas?snapshotDataUrl(baseCanvas):"",createdAt:now,source});
  if(list.length>UNRECOGNIZED_MAX)list.length=UNRECOGNIZED_MAX;
  saveUnrecognized(list);
  lastUnrecognizedAt=now;
  renderUnrecognized();
}
// v57: nome registrado de uma carta não encontrada (CSV ou palpite do OCR).
function unrecTitle(e){
  return (e.csv&&e.csv.name)||guessNameFromOcr(e.text)||"Nome não lido";
}
function removeUnrecognized(id){
  saveUnrecognized(loadUnrecognized().filter(e=>e.id!==id));
  renderUnrecognized();
}
function renderUnrecognized(){
  // v58: a lista de não reconhecidas agora vive só na Coleção (seção
  // "Cartas não encontradas", no fim da visualização Padrão). O card de
  // Administração foi removido — esta função só atualiza a seção.
  renderUnrecognizedSection();
}
// v57: seção "Cartas não encontradas" no fim da Coleção (só no filtro
// Padrão). Espaçamento de 48px no topo, linha contínua de 1px e os tiles
// no mesmo tamanho das cartas cadastradas, com o nome em texto (não há
// imagem). Em qualquer outro filtro a seção não aparece.
function ensureUnrecSection(){
  let sec=$("unrecognized-section");
  if(sec)return sec;
  const grid=$("collection-grid");if(!grid)return null;
  sec=document.createElement("div");
  sec.id="unrecognized-section";
  sec.className="unrec-section hidden";
  sec.innerHTML=`<div class="unrec-separator"></div><h3 class="unrec-section-title">Cartas não encontradas <span id="unrec-section-count"></span></h3><div class="card-grid" id="unrecognized-grid"></div>`;
  grid.after(sec);
  const ugrid=$("unrecognized-grid");
  ugrid.addEventListener("click",e=>{
    if(e.target.closest("a,button,input,select"))return;
    const t=e.target.closest(".unrec-tile");if(!t)return;
    const entry=loadUnrecognized().find(x=>x.id===t.dataset.uid);
    if(entry)openUnrecognizedDetails(entry);
  });
  ugrid.addEventListener("keydown",e=>{
    if(e.key!=="Enter"&&e.key!==" ")return;
    const t=e.target.closest(".unrec-tile");if(!t||e.target.closest("input,select,button,a"))return;
    e.preventDefault();
    const entry=loadUnrecognized().find(x=>x.id===t.dataset.uid);
    if(entry)openUnrecognizedDetails(entry);
  });
  return sec;
}
function unrecTile(e){
  const title=unrecTitle(e);
  const csv=e.csv||{};
  const numText=csv.localId?formatCardNumber({localId:csv.localId,setTotal:csv.setTotal}):(e.number||"");
  const setText=csv.setName?setDisplayName(csv.setName):"";
  return `<article class="card-tile unrec-tile" data-uid="${escapeAttr(e.id)}" tabindex="0" role="button" aria-label="Ver carta não encontrada: ${escapeAttr(title)}"><div class="tile-image tile-unrec"><div class="tile-unrec-name"><strong>${escapeHtml(title)}</strong>${numText?`<span>nº ${escapeHtml(numText)}</span>`:""}${setText?`<span>${escapeHtml(setText)}</span>`:""}</div></div></article>`;
}
function renderUnrecognizedSection(){
  const sec=ensureUnrecSection();if(!sec)return;
  const mode=$("collection-filter")?.value||"default";
  const list=loadUnrecognized();
  const countEl=$("unrec-section-count");
  if(countEl)countEl.textContent=list.length?`(${list.length})`:"";
  if(mode!=="default"||!list.length){sec.classList.add("hidden");return}
  sec.classList.remove("hidden");
  // v58: a seção também organiza as cartas por ordem alfabética (A→Z,
  // como a coleção).
  const ordered=[...list].sort((a,b)=>nameCompare(unrecTitle(a),unrecTitle(b)));
  $("unrecognized-grid").innerHTML=ordered.map(unrecTile).join("");
}
// v40: linhas do CSV que não foram reconhecidas também vão para a lista de
// não reconhecidas, com os dados da linha (nome, coleção, número,
// quantidade, conservação) para corrigir depois.
function recordCsvUnrecognized(rows){
  if(!rows||!rows.length)return 0;
  const list=loadUnrecognized();
  let added=0;
  for(const r of rows){
    const norm=normalize((r.name||"")+"|"+(r.localId||"")).replace(/\s+/g," ");
    if(list.some(e=>e.norm===norm))continue;
    const text=[r.name||"",r.localId?`nº ${formatCardNumber(r)||r.localId}`:"",r.setName||"",r._reason||""].filter(Boolean).join(" · ");
    list.unshift({id:"u"+Date.now().toString(36)+Math.floor(Math.random()*1e4).toString(36),text:text.slice(0,500),norm,number:String(r.localId||"").replace(/^0+(?=\d)/,""),image:"",createdAt:Date.now(),source:"csv",csv:{name:r.name||"",setName:r.setName||"",localId:r.localId||"",setTotal:r.setTotal??null,quantity:r.quantity||1,condition:r.condition||"NM",lang:r.lang||"pt-br",manualPrice:r.manualPrice??null,reason:r._reason||""}});
    added++;
  }
  if(list.length>UNRECOGNIZED_MAX)list.length=UNRECOGNIZED_MAX;
  saveUnrecognized(list);
  renderUnrecognized();
  return added;
}
// v40: adiciona manualmente uma carta que não foi encontrada no catálogo —
// abre a ficha de confirmação com os dados da lista (nome, coleção, número,
// quantidade, conservação e a foto, quando houver), sem precisar de id do
// catálogo. A carta entra na coleção com um id local ("manual-...").
function openManualAdd(entryId){
  const entry=loadUnrecognized().find(e=>e.id===entryId);if(!entry)return;
  const csv=entry.csv||{};
  const card={
    id:"manual-"+entry.id,
    lang:csv.lang||"pt-br",
    name:csv.name||guessNameFromOcr(entry.text)||"",
    set:{name:csv.setName||""},
    localId:csv.localId||entry.number||"",
    image:entry.image||"",
    setTotal:csv.setTotal??null,
    manual:true
  };
  openAddDialog(card,{unrecognizedId:entryId,quantity:csv.quantity||1,condition:csv.condition||"NM"});
}
async function ocrTargeted(worker,baseCanvas,opts={}){
  if(opts.live){
    // v37: leitura ao vivo = 1 só passada do Tesseract. Antes eram 2
    // (nome e número separados) e, sem nome exato, uma 3ª na carta inteira —
    // cada passada leva 1,5–3 s no celular, então uma leitura chegava a 9 s
    // e a confirmação (2 leituras idênticas) passava de 15 s.
    const combined=combineStrips(baseCanvas);
    const text=(await worker.recognize(combined)).data.text||"";
    return {text:text.trim(),mode:"ao vivo (nome+número)"};
  }
  // Leitura manual ("Identificar agora"): aqui vale a pena gastar mais tempo
  // com 3 passadas para acertar a carta que o usuário segurou na tela.
  const nameCanvas=cropAndPreprocess(baseCanvas,0,0,1,0.18);
  const numberCanvas=cropAndPreprocess(baseCanvas,0,0.88,1,1);
  const nameText=(await worker.recognize(nameCanvas)).data.text||"";
  const numberText=(await worker.recognize(numberCanvas)).data.text||"";
  let text=[nameText.trim(),numberText.trim()].filter(Boolean).join("\n");
  let {selected}=await rankCandidates(text);
  if(selected.some(c=>c.exactName))return {text,mode:"nome+número"};
  const fullCanvas=cropAndPreprocess(baseCanvas,0,0,1,1);
  const fullText=(await worker.recognize(fullCanvas)).data.text||"";
  text=[text,fullText.trim()].filter(Boolean).join("\n");
  return {text,mode:"nome+número + carta inteira"};
}
async function runLiveRecognition(){
  if(!liveRecognitionEnabled||scanBusy)return;
  scanBusy=true;
  try{
    // v36: o OCR roda sempre, com ou sem borda travada. Antes ele ficava
    // parado enquanto a borda não achava a carta — numa mesa cheia de coisas
    // ou com a carta cortada na tela, a borda não achava nada e a leitura
    // quase não acontecia. A borda continua como bônus: carta travada
    // (borda verde) vai "desempenada" para o OCR; sem trava, usa o recorte
    // central fixo de antes.
    let frame=warpedCardCanvas();
    if(!frame)frame=makeLiveFrame();
    if(frame){
      const worker=await getOcrWorker();
      if(!liveRecognitionEnabled)return;
      const base=drawSourceToCanvas(frame);
      if(!base)return;
      const {text}=await ocrTargeted(worker,base,{live:true});
      if(!liveRecognitionEnabled)return;
      if(text.length>=5){
        liveReadCount++;
        // v37: a confirmação mudou — antes só valia nome EXATO e eram
        // necessárias 2 leituras idênticas seguidas. Como o OCR erra 1 letra
        // com frequência (fonte estilizada, brilho da carta), quase toda
        // leitura era descartada e a carta "identificava mas não entrava".
        // Agora vale: nome exato OU aproximado (1 letra de diferença, score
        // >= 78) OU nome aproximado com o número igual (ex.: 057/182).
        const {selected,numberHints}=await rankCandidates(text);
        let best=(selected[0]&&selected[0].score>=78)?selected[0]:null;
        // v38: o nome sozinho não basta — a mesma carta existe em várias
        // coleções com o mesmo nome e números diferentes. Se o número não
        // foi lido e há mais de uma impressão com esse nome, tenta ler só
        // o número (dígitos + "/", 1 linha) antes de decidir.
        let ambiguous=false;
        if(best&&!best.numberMatch){
          const sameName=selected.filter(c=>normalize(c.name)===normalize(best.name));
          if(sameName.length>1){
            ambiguous=true;
            const numText=await readCardNumber(worker,base);
            if(numText){
              const rerank=await rankCandidates(text+"\n"+numText);
              const nb=(rerank.selected[0]&&rerank.selected[0].score>=78)?rerank.selected[0]:null;
              if(nb&&nb.numberMatch){best=nb;ambiguous=false}
            }
          }
        }
        const bestKey=best?`${best.id}|${best.lang||"pt-br"}`:"";
        // Só libera o bloqueio da carta em quadro quando a leitura atual é
        // outra carta com confiança — uma leitura vazia não desbloqueia, para
        // a mesma carta não entrar 2 vezes seguidas.
        if(best&&!ambiguous&&bestKey!==scanQueueBlockedKey)scanQueueBlockedKey="";
        if(best&&ambiguous){
          // Não enfileira um palpite: mostra as impressões para o usuário
          // escolher (só re-renderiza quando a lista muda).
          const ambKey=selected.filter(c=>normalize(c.name)===normalize(best.name)).map(c=>c.id).join(",");
          if(ambKey!==lastAmbiguousKey){lastAmbiguousKey=ambKey;liveCandidatesShown=true;await renderCandidates(text)}
        }else{
          if(liveCandidatesShown){liveCandidatesShown=false;lastAmbiguousKey="";clearLiveCandidates()}
          if(best){
            liveVotes.push({key:bestKey,card:best,at:Date.now()});
            liveVotes=liveVotes.filter(v=>Date.now()-v.at<=15000);
            if(liveVotes.length>3)liveVotes=liveVotes.slice(-3);
            const same=liveVotes.filter(v=>v.key===bestKey).length;
            // Número igual ao da carta (ex.: 057/182) + nome aceito é
            // confirmação imediata: o número é impresso numa fonte limpa e
            // quase não é confundido. Sem número, vale a votação: a mesma
            // carta em 2 das últimas 3 leituras (uma leitura ruim no meio não
            // zera mais tudo).
            if(best.numberMatch||same>=2){
              // v33: scan contínuo — a carta entra na fila e a leitura continua,
              // sem pausar. A lista de candidatos agora só aparece na leitura
              // manual ("Identificar agora" / foto enviada).
              await enqueueScannedCard(best);
              liveVotes=[];
            }else{
              $("recognition-status").textContent=`Possível carta: ${best.name}${best.exactName?"":" (leitura aproximada)"} — confirmando a leitura…`;
            }
          }else{
            $("recognition-status").textContent="Texto detectado, mas o nome da carta não foi reconhecido. Aproxime o topo da carta e evite reflexos.";
            // v58: texto com número de carta (057/182) mas sem nome reconhecido
            // = carta de verdade que o sistema não identificou — vai para a
            // seção Cartas não encontradas, no fim da Coleção (Padrão).
            if(numberHints.length>0){maybeAddUnrecognized(text,base,numberHints[0],"live");$("recognition-status").textContent+=" Carta guardada em Coleção → Cartas não encontradas.";}
          }
        }
      }else{
        stableLiveText="";stableLiveCount=0;
        // v36: se a borda não está achando a carta, avisa que ela precisa
        // estar inteira dentro da tela — carta cortada não tem contorno fechado.
        $("recognition-status").textContent=(cvReady&&Date.now()-lastQuadAt>1500)
          ?"Câmera ativa. Deixe a carta inteira dentro da tela para a borda acompanhar; procurando texto…"
          :"Câmera ativa. Aproxime a carta e evite reflexos; procurando texto…";
      }
    }
  }catch(err){
    $("recognition-status").textContent="Reconhecimento contínuo em pausa: "+(err.message||"falha ao processar imagem");
  }finally{
    scanBusy=false;
    // v37: 700 ms entre leituras (antes 2 s) — a leitura em si já leva
    // 1,5–3 s no celular, então o intervalo extra só atrasava a confirmação.
    if(liveRecognitionEnabled)scanTimer=setTimeout(runLiveRecognition,700);
  }
}
// v33: fila de escaneadas. A carta reconhecida entra na fila (a mesma carta
// ainda em quadro não entra duas vezes: o bloqueio só libera quando outra
// carta — ou nada — aparece na câmera; se a mesma carta for escaneada de
// novo depois disso, a quantidade na fila aumenta em vez de duplicar a linha).
async function resolveScannedCard(brief){
  const en=await fetchBestDetail(brief.id);
  if(en)return {...en,lang:brief.lang,displayName:brief.lang==="pt-br"?brief.name:en.name};
  const other=await fetchCardDetail(brief.lang==="pt-br"?API_PTBR:API_EN,brief.id);
  return other?{...other,lang:brief.lang}:brief;
}
async function enqueueScannedCard(brief){
  const card=await resolveScannedCard(brief);
  const key=`${card.id}|${card.lang||"pt-br"}`;
  if(key===scanQueueBlockedKey)return;
  const existing=scanQueue.find(q=>`${q.card.id}|${q.card.lang||"pt-br"}`===key);
  if(existing)existing.qty++;
  else scanQueue.push({card,qty:1,queuedAt:Date.now()});
  scanQueueBlockedKey=key;
  renderScanQueue();
  $("recognition-status").textContent=`${card.name} entrou na fila (${scanQueue.length} ${scanQueue.length===1?"carta":"cartas"}). Posicione a próxima carta.`;
}
function renderScanQueue(){
  const list=$("scan-queue");if(!list)return;
  // v36: com a fila cheia, o painel de reconhecimento esconde o aviso vazio
  // ("Nenhuma carta identificada") para não cobrir a fila no celular.
  $("recognition-panel")?.classList.toggle("queue-has-items",scanQueue.length>0);
  $("scan-queue-count").textContent=`${scanQueue.length} ${scanQueue.length===1?"carta":"cartas"}`;
  $("add-all-queued").disabled=!scanQueue.length;
  if(!scanQueue.length){list.innerHTML=`<div class="scan-queue-empty">Nenhuma carta escaneada ainda. Aponte a câmera para uma carta.</div>`;return}
  list.innerHTML=scanQueue.map((q,i)=>{
    const c=q.card;
    const img=c.image?toPtImageUrl(c.image+"/high.webp"):"";
    return `<div class="scan-queue-item" data-queue="${i}" tabindex="0" role="button" aria-label="Revisar ${escapeAttr(c.name)}">${img?`<img src="${escapeAttr(img)}" alt="" loading="lazy">`:`<span class="scan-queue-noimg">▧</span>`}<div class="scan-queue-info"><strong>${escapeHtml(c.name)}</strong><span>${escapeHtml(c.set?.name||"Coleção não informada")} · ${escapeHtml(c.localId||"")}${q.qty>1?` · ${q.qty}x`:""}</span></div><button class="scan-queue-remove" type="button" data-remove-queue="${i}" aria-label="Remover ${escapeAttr(c.name)} da fila">×</button></div>`;
  }).join("");
}
// v33: adiciona a fila inteira de uma vez (quantidade 1, conservação NM).
// O preço vem do levantamento do GitHub Actions (prices.json) quando existir;
// sem ele, a carta entra sem cotação e pode ser cotada depois, na ficha.
async function addAllQueued(){
  if(!scanQueue.length)return;
  const cache=await loadGhPrices().catch(()=>null);
  let added=0;
  for(const q of scanQueue){
    const card=q.card;
    const cardDetails=extractCardDetails(card);
    const lang=card.lang||"pt-br";
    const existing=collection.find(c=>c.id===card.id&&(c.lang||"pt-br")===lang&&c.condition==="NM");
    let quoteData={referencePrice:null};
    if(cache){
      const f=findGhPrice(cache,card);
      if(f&&f.entry&&(f.entry.min_price!=null||f.entry.avg_price!=null)){
        const e=f.entry;
        quoteData={referencePrice:e.min_price??e.avg_price??null,referenceAvgPrice:e.avg_price??null,mypInternalCode:e.myp_internal_code??null,mypCardCode:e.myp_card_code??null,mypEditionCode:e.myp_edition_code??null,priceUpdatedAt:f.updatedAtMs||Date.now(),priceSource:"MYP Cards (GitHub Actions)"};
      }
    }
    const parsedAdd=parseCardNumber(formatCardNumber(card)||card.localId||"");
    const addTotal=parsedAdd.total??setTotalOf(card);
    if(existing){existing.quantity+=q.qty;if(!existing.details&&cardDetails)existing.details=cardDetails;if(!existing.setTotal&&addTotal)existing.setTotal=addTotal;Object.assign(existing,quoteData)}
    else collection.push({id:card.id,lang,name:card.name,setName:card.set?.name||"",localId:parsedAdd.localId,setTotal:addTotal??null,image:card.image?toPtImageUrl(card.image+"/high.webp"):"",quantity:q.qty,condition:"NM",addedAt:Date.now(),details:cardDetails,...quoteData});
    added++;
  }
  scanQueue=[];renderScanQueue();
  saveCollection();
  showToast(`${added} ${added===1?"carta adicionada":"cartas adicionadas"} à coleção.`);
}
$("scan-queue").addEventListener("click",e=>{
  const rm=e.target.closest("[data-remove-queue]");
  if(rm){scanQueue.splice(Number(rm.dataset.removeQueue),1);renderScanQueue();return}
  const item=e.target.closest(".scan-queue-item");
  if(item){
    const q=scanQueue[Number(item.dataset.queue)];
    if(q)openAddDialog(q.card,{keepCamera:!!cameraStream,queueIndex:Number(item.dataset.queue)});
  }
});
$("scan-queue").addEventListener("keydown",e=>{
  if(e.key!=="Enter"&&e.key!==" ")return;
  const item=e.target.closest(".scan-queue-item");if(!item||e.target.closest("button"))return;
  e.preventDefault();
  const q=scanQueue[Number(item.dataset.queue)];
  if(q)openAddDialog(q.card,{keepCamera:!!cameraStream,queueIndex:Number(item.dataset.queue)});
});
$("add-all-queued").addEventListener("click",addAllQueued);
async function identifyImage(dataUrl){
  $("recognition-status").textContent="Analisando imagem…";
  $("candidate-list").innerHTML=`<div class="recognition-empty"><span>◌</span><strong>Processando imagem</strong><p>O reconhecimento local pode levar alguns segundos.</p></div>`;
  try{
    const worker=await getOcrWorker();
    const img=await imageFromDataUrl(dataUrl);
    const base=drawSourceToCanvas(img);
    if(!base)throw new Error("Não foi possível processar a imagem.");
    const {text,mode}=await ocrTargeted(worker,base);
    $("ocr-preview").textContent=text||"Nenhum texto reconhecido.";
    $("ocr-preview").classList.remove("hidden");
    $("recognition-status").textContent=`Texto extraído (${mode}). Procurando correspondências no catálogo…`;
    lastLiveText=normalize(text).replace(/\s/g,"").slice(0,180);
    const found=await searchCandidates(text);
    // v39: leitura manual sem nenhuma correspondência também vai para a
    // lista de não reconhecidas (aqui o usuário apontou para uma carta).
    if(found&&found.count===0)maybeAddUnrecognized(text,base,"","manual");
  }catch(err){
    $("recognition-status").textContent="Não foi possível concluir o reconhecimento. Tente melhorar a iluminação e enquadrar a carta inteira.";
    $("candidate-list").innerHTML=`<div class="recognition-empty"><strong>Falha no reconhecimento</strong><p>${escapeHtml(err.message||"Erro desconhecido")}</p></div>`;
  }
}
function areOcrReadsConsistent(previous,current){
  if(!previous||!current)return false;
  const words=s=>new Set(normalize(s).split(" ").filter(w=>w.length>=3));
  const a=words(previous),b=words(current);
  if(!a.size||!b.size)return false;
  let common=0;for(const word of a)if(b.has(word))common++;
  return common/Math.max(1,Math.min(a.size,b.size))>=0.62;
}
function loadScript(src){return new Promise((resolve,reject)=>{const s=document.createElement("script");s.src=src;s.onload=resolve;s.onerror=()=>reject(new Error("Falha ao carregar o mecanismo OCR"));document.head.appendChild(s)})}
function normalize(s){return (s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9\s-]/g," ").replace(/\s+/g," ").trim()}
function levenshtein(a,b){
  if(a===b)return 0;if(!a)return b.length;if(!b)return a.length;
  let prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const row=[i];
    for(let j=1;j<=b.length;j++)row[j]=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
    prev=row;
  }
  return prev[b.length];
}

// v20: nomes de cartas de treinador. Em português a ordem é invertida:
// "Houndour da Equipe Rocket" (Pokémon + da + treinador). Em inglês é
// "Team Rocket's Houndour" (treinador + 's + Pokémon), e "Equipe Rocket"
// vira "Team Rocket". O catálogo pt-BR (só TCG Pocket) nem tem essas
// cartas, então o reconhecimento precisa traduzir a forma PT<->EN.
// Os nomes aqui já estão normalizados (sem acentos, minúsculos).
const TRAINER_PT_EN={
 "equipe rocket":"team rocket","misty":"misty","sabrina":"sabrina","brock":"brock","erika":"erika","giovanni":"giovanni","koga":"koga","blaine":"blaine","lt surge":"lt surge","tenente surge":"lt surge","janine":"janine","lance":"lance","bruno":"bruno","lorelei":"lorelei","agatha":"agatha","will":"will","karen":"karen","falkner":"falkner","bugsy":"bugsy","whitney":"whitney","morty":"morty","chuck":"chuck","jasmine":"jasmine","pryce":"pryce","clair":"clair","roxanne":"roxanne","brawly":"brawly","wattson":"wattson","flannery":"flannery","norman":"norman","winona":"winona","tate":"tate","liza":"liza","wallace":"wallace","sidney":"sidney","phoebe":"phoebe","glacia":"glacia","drake":"drake","steven":"steven",
 "cintia":"cynthia","ethan":"ethan","arven":"arven","marnie":"marnie","n":"n","noemia":"nemona","tarsila":"lacey","lauro":"larry","urzy":"briar"
};
// Devolve as variantes de um nome normalizado (PT e EN), sem duplicatas,
// incluindo o próprio nome. Ex.: "houndour da equipe rocket" ->
// ["houndour da equipe rocket","team rocket s houndour","team rocket houndour"].
function trainerNameVariants(name){
  const base=normalize(name);
  const out=[];
  const push=v=>{v=normalize(v);if(v&&!out.includes(v))out.push(v)};
  push(base);
  if(!base)return out;
  // PT -> EN: "houndour da equipe rocket" -> "team rocket s houndour"
  let m=base.match(/^(.*?) d[ao] (.+)$/);
  if(m){
    const poke=m[1].trim(),trainerPt=m[2].trim();
    const trainerEn=TRAINER_PT_EN[trainerPt]||trainerPt;
    push(`${trainerEn} s ${poke}`);
    push(`${trainerEn} ${poke}`);
  }
  // EN -> PT: "team rocket s houndour" -> "houndour da equipe rocket"
  m=base.match(/^(.+?) s (.+)$/);
  if(m){
    const trainerEn=m[1].trim(),poke=m[2].trim();
    const trainerPt=Object.keys(TRAINER_PT_EN).find(k=>TRAINER_PT_EN[k]===trainerEn);
    if(trainerPt)push(`${poke} da ${trainerPt}`);
    push(`${poke} ${trainerEn}`);
  }
  return out;
}
// v62: converte o nome em inglês do catálogo para o nome em português
// exibido na coleção. O catálogo (TCGdex) só tem o nome em inglês, e o
// displayName preferia o inglês ao nome digitado — a carta ficava com o
// nome em inglês na coleção e na ordem alfabética errada (ex.: "Cynthia's
// Roselia" em vez de "Roselia da Cíntia", que ordena em C e não em R).
// Cobre os padrões que o catálogo EN não traduz: Pokémon de treinador
// ("Cynthia's Roselia" -> "Roselia da Cíntia"), variantes regionais
// ("Galarian Stunfisk" -> "Stunfisk de Galar") e os apelidos específicos
// (a tabela ao contrário de CARD_NAME_PT_EN, com o nome PT escrito certo).
// Nomes iguais nos dois idiomas (Pikachu, Charizard) voltam intactos.
// v63: as tabelas CARD_EN_PT, TRAINER_EN_PT e REGION_EN_PT ficam no topo
// do arquivo (antes de loadCollection) — NÃO mova para cá.
function ptDisplayName(enName){
  const name=String(enName||"").trim();
  if(!name)return name;
  const norm=normalize(name);
  // 1) apelido específico (nome exato)
  const alias=CARD_EN_PT[norm];
  if(alias)return alias;
  // 2) Pokémon de treinador: "Cynthia's Roselia" -> "Roselia da Cíntia".
  // Casa no nome normalizado ("cynthia s roselia") e tira o nome do
  // Pokémon do nome original, para manter a capitalização ("Roselia").
  let m=norm.match(/^(.+?) s (.+)$/);
  if(m){
    const trainer=TRAINER_EN_PT[m[1].trim()];
    if(trainer){
      const orig=name.match(/^(.*?)['\u2019]s\s+(.+)$/i);
      const poke=orig?orig[2].trim():m[2].trim();
      return `${poke} ${trainer.prep} ${trainer.pt}`;
    }
  }
  // 3) variante regional: "Galarian Stunfisk" -> "Stunfisk de Galar".
  m=norm.match(/^(galarian|alolan|hisuian|paldean) (.+)$/);
  if(m){
    const region=REGION_EN_PT[m[1]];
    const orig=name.match(/^(?:Galarian|Alolan|Hisuian|Paldean)\s+(.+)$/i);
    const poke=orig?orig[1].trim():m[2].trim();
    return `${poke} de ${region}`;
  }
  return name;
}
// v56: nomes de cartas que mudam entre PT e EN (a tradução brasileira
// não é literal). Ex.: "Laboratório Metálico" (PT) é "Full Metal Lab"
// (EN, Temporal Forces 148/162) — sem o apelido, o nome não casa no
// catálogo e a carta fica sem imagem. Verificado na Bulbapedia (nome em
// PT-BR) e no MYP Cards.
// v60: nomes em português que diferem do nome em inglês no catálogo
// (TCGdex só tem o nome em inglês). Verificados contra Bulbapedia, MYP
// Cards e o catálogo TCGdex ao vivo em 2026-12-08 — todos existem no
// catálogo EN. A chave é o nome em português normalizado (minúsculas, sem
// acento); o valor é o nome em inglês. O nameVariants() aplica o apelido
// em todas as buscas por nome (reconhecimento, seletor de imagem, cadastro
// manual, CSV, leitor e preenchimento automático).
const CARD_NAME_PT_EN={
  "laboratorio metalico":"Full Metal Lab",
  "fruta meraca":"Haban Berry",
  "kit caca-inseto":"Bug Catching Set",
  "lideranca do explorador":"Explorer's Guidance",
  "noemia":"Nemona",
  "pesquisa de professores":"Professor's Research",
  "talento do lauro":"Larry's Skill",
  "tarsila":"Lacey",
  "treino de faixa preta":"Black Belt's Training",
  "trompete de vidro":"Glass Trumpet",
  "urzy":"Briar",
  "cauda brado":"Scream Tail",
  "geodude de alola":"Alolan Geodude",
  "golem de alola":"Alolan Golem",
  "presa grande":"Great Tusk",
  "stunfisk de galar":"Galarian Stunfisk",
 "rotom ventilador":"Fan Rotom","rotom calor":"Heat Rotom","rotom lavagem":"Wash Rotom","rotom gelo":"Frost Rotom","rotom corte":"Mow Rotom"
};
function cardNameAlias(nameNorm){
  const n=normalize(nameNorm);
  if(CARD_NAME_PT_EN[n])return normalize(CARD_NAME_PT_EN[n]);
  const pt=Object.keys(CARD_NAME_PT_EN).find(k=>normalize(CARD_NAME_PT_EN[k])===n);
  return pt?normalize(pt):null;
}
// Variantes de um nome: as de treinador + o apelido PT/EN da carta.
function nameVariants(name){
  const out=trainerNameVariants(name);
  const alias=cardNameAlias(name);
  if(alias&&!out.includes(alias))out.push(alias);
  return out;
}
// Similaridade por tokens: 100 * (tokens em comum) / max(tokens de a, tokens de b).
// Ignora o "s" solto do possessivo e as preposições da/do/de. Ex.:
// "houndour da equipe rocket" vs "team rocket s houndour" -> tokens em
// comum {houndour, rocket} = 2/3 = 67, bem acima de qualquer outra carta
// com o mesmo número (que fica em 0).
function tokenSimilarity(a,b){
  const toks=s=>normalize(s).split(/[\s-]+/).filter(t=>t&&t!=="s"&&t!=="da"&&t!=="do"&&t!=="de"&&t!=="das"&&t!=="dos");
  const A=toks(a),B=toks(b);
  if(!A.length||!B.length)return 0;
  const setB=new Set(B);
  const common=A.filter(t=>setB.has(t)).length;
  return 100*common/Math.max(A.length,B.length);
}
async function getCatalogCards(){
  const cacheKey="pokecolecao.tcgdex.cards.multilang.v2";
  try{
    const cached=JSON.parse(localStorage.getItem(cacheKey)||"null");
    if(cached?.cards?.length&&Date.now()-cached.time<7*864e5)return cached.cards;
  }catch{}
  // O catálogo pt-BR atual é voltado principalmente ao Pokémon TCG Pocket.
  // O catálogo EN contém o acervo internacional de cartas físicas e digitais.
  const results=await Promise.allSettled([
    fetch(`${API_EN}/cards`).then(r=>{if(!r.ok)throw new Error("Catálogo internacional indisponível");return r.json()}).then(cards=>cards.map(c=>({...c,lang:"en"}))),
    fetch(`${API_PTBR}/cards`).then(r=>{if(!r.ok)throw new Error("Catálogo pt-BR indisponível");return r.json()}).then(cards=>cards.map(c=>({...c,lang:"pt-br"})))
  ]);
  const cards=results.filter(r=>r.status==="fulfilled").flatMap(r=>r.value);
  // v18: diz qual catálogo falhou, para o erro não parecer que as cartas
  // não existem (ex.: só o EN falhou e o pt-BR carregou, ou vice-versa).
  if(!cards.length){
    const failed=results.map((r,i)=>r.status==="rejected"?(i===0?"internacional (EN)":"pt-BR"):null).filter(Boolean);
    throw new Error(`Não foi possível carregar o catálogo do TCGdex${failed.length?` (${failed.join(" e ")} indisponível)`:"."} Verifique a internet e tente de novo.`);
  }
  const unique=[...new Map(cards.map(c=>[`${c.lang}:${c.id}`,c])).values()];
  try{localStorage.setItem(cacheKey,JSON.stringify({time:Date.now(),cards:unique}))}catch{}
  return unique;
}
let normalizedCatalog=null,normalizedCatalogSrc=null;
async function rankCandidates(ocrText){
  const lines=ocrText.split(/\r?\n/).map(x=>normalize(x)).filter(x=>x.length>=3);
  const fullText=` ${normalize(ocrText)} `;
  let numberHints=[...ocrText.matchAll(/\b([0-9]{1,3})\s*\/\s*([0-9]{1,3})\b/g)].map(m=>m[1].replace(/^0+(?=\d)/,""));
  if(!numberHints.length){
    // v38: o Tesseract costuma ler a "/" do número como I, l ou | — aceita
    // esses casos quando não achou nenhuma barra.
    numberHints=[...ocrText.matchAll(/\b([0-9]{1,3})\s*[Iil|]\s*([0-9]{1,3})\b/g)].map(m=>m[1].replace(/^0+(?=\d)/,""));
  }
  const all=await getCatalogCards();
  // v20: para cada carta, guarda as variantes do nome (PT e EN) — a carta
  // física em português diz "Houndour da Equipe Rocket" e o catálogo diz
  // "Team Rocket's Houndour"; há correspondência exata se QUALQUER
  // variante casar com a linha do OCR ou com o texto completo.
  if(normalizedCatalogSrc!==all){normalizedCatalog=all.map(c=>nameVariants(c.name));normalizedCatalogSrc=all}
  const ranked=[];
  all.forEach((card,idx)=>{
    const variants=normalizedCatalog[idx]||[];
    const name=variants[0]||"";
    if(!name||name.length<3)return;   // nomes de 1–2 letras (ex.: "N") casavam com ruído do OCR
    const exactLine=lines.some(line=>variants.includes(line));
    const exactInText=variants.some(v=>v.length>=4&&fullText.includes(` ${v} `));
    let fuzzy=0;
    if(!exactInText&&!exactLine){
      for(const v of variants){
        if(v.length<6)continue;
        for(const line of lines){
          if(Math.abs(line.length-v.length)<=2){
            const distance=levenshtein(line,v);
            if(distance<=1)fuzzy=Math.max(fuzzy,78);
            else if(distance===2&&v.length>=9)fuzzy=Math.max(fuzzy,58);
          }
        }
      }
    }
    let score=exactLine?145:exactInText?130:fuzzy;
    if(score<58)return;   // sem correspondência de NOME não há candidato (antes bastava o número coincidir)
    // nomes mais longos são mais específicos
    score+=Math.min(name.length,20)/10;
    const local=String(card.localId||"").replace(/^0+(?=\d)/,"");
    const numberMatch=!!(local&&numberHints.includes(local));
    if(numberMatch)score+=110;
    ranked.push({...card,score,numberMatch,exactName:exactInText||exactLine});
  });
  ranked.sort((a,b)=>b.score-a.score||String(a.localId).localeCompare(String(b.localId),undefined,{numeric:true}));
  // Remove duplicatas entre catálogos (mesmo nome+número em en e pt-br): mantém a primeira.
  const seen=new Set(),selected=[];
  for(const c of ranked){const k=normalize(c.name)+"|"+c.localId+"|"+(c.image||c.id);if(seen.has(k))continue;seen.add(k);selected.push(c);if(selected.length>=8)break}
  return {selected,numberHints};
}
async function fetchCardDetail(base,id){
  try{const r=await fetch(`${base}/cards/${encodeURIComponent(id)}`);return r.ok?await r.json():null}catch{return null}
}
async function searchCandidates(ocrText,options={}){
  return renderCandidates(ocrText,options);
}
async function renderCandidates(ocrText,options={}){
  const {selected,numberHints}=await rankCandidates(ocrText);
  if(!selected.length){
    $("recognition-status").textContent="Não encontramos uma correspondência segura.";
    $("candidate-list").innerHTML=`<div class="recognition-empty"><strong>Nenhuma correspondência provável</strong><p>Tente aproximar a câmera do nome e do número da carta, melhorar a iluminação ou enviar uma foto mais nítida. A identificação automática ainda é experimental.</p></div>`;
    return {hasExact:false,count:0};
  }
  const hasExact=selected.some(c=>c.exactName);
  const hasNumberMatch=selected.some(c=>c.numberMatch);
  $("recognition-status").textContent=hasExact
    ? (numberHints.length&&!hasNumberMatch?"Nome reconhecido, mas o número não coincidiu. Confira as diferentes impressões abaixo.":hasNumberMatch?"Nome e número compatíveis encontrados. Confira a imagem antes de adicionar.":"Nome reconhecido. Existem diferentes impressões; confira coleção e número.")
    :"Possíveis nomes semelhantes encontrados. Confirme cuidadosamente a carta.";
  // Detalhe completo: o catálogo pt-BR é quase só Pokémon TCG Pocket, então
  // os dados (HP, ataques, habilidades etc.) vêm do detalhe EN; o nome
  // pt-BR é mantido quando o candidato veio do catálogo pt-BR.
  const details=await Promise.all(selected.map(async brief=>{
    const en=await fetchBestDetail(brief.id);
    if(en)return {...en,lang:brief.lang,displayName:brief.lang==="pt-br"?brief.name:en.name,numberMatch:brief.numberMatch};
    const other=await fetchCardDetail(brief.lang==="pt-br"?API_PTBR:API_EN,brief.id);
    return other?{...other,lang:brief.lang,numberMatch:brief.numberMatch}:brief;
  }));
  details.forEach(c=>{if(c.displayName)c.name=c.displayName});
  // Se o usuário parou a câmera/abriu outra leitura enquanto os detalhes carregavam, não sobrescreve.
  $("candidate-list").innerHTML=details.map((c,i)=>{
    const img=c.image?toPtImageUrl(c.image+"/high.webp"):"";
    return `<div class="candidate">${img?`<img class="zoomable" data-zoom="${escapeAttr(img)}" src="${escapeAttr(img)}" onerror="this.onerror=null;this.src='${escapeAttr(c.image+".png")}'" alt="">`:`<div class="candidate-noimg">▧</div>`}<div class="candidate-info"><strong>${escapeHtml(c.name)}</strong><span>${escapeHtml(c.set?.name||"Coleção não informada")} · ${escapeHtml(c.localId||"")}</span><span>${escapeHtml(c.rarity?trRarity(c.rarity):"Raridade não informada")}${c.numberMatch?" · Número compatível":""}</span></div><button class="secondary-btn" data-candidate="${i}">Selecionar</button></div>`}).join("");
  $("candidate-list").querySelectorAll("[data-candidate]").forEach(btn=>btn.addEventListener("click",()=>openAddDialog(details[Number(btn.dataset.candidate)])));
  $("candidate-list").querySelectorAll(".candidate img.zoomable").forEach(im=>im.addEventListener("click",()=>openZoom(im.dataset.zoom||im.src,im.alt||"")));
  return {hasExact,count:selected.length};
}
function openAddDialog(card,opts={}){
  // v33: quando a ficha abre a partir da fila de escaneadas, a câmera fica
  // ligada e só o OCR pausa; ao fechar o diálogo, a leitura retoma sozinha.
  if(opts.keepCamera&&cameraStream){liveRecognitionEnabled=false}
  else stopCamera();
  selectedMypPrice=null;
  // v40: carta manual pode trazer a foto da lista de não reconhecidas
  // (data URL — não recebe "/high.webp") ou não ter imagem nenhuma.
  const rawImage=card.image||"";
  const image=rawImage.startsWith("data:")?rawImage:(rawImage?toPtImageUrl(rawImage+"/high.webp"):"");
  const dialogImg=image?`<img class="zoomable" data-zoom="${escapeAttr(image)}" src="${escapeAttr(image)}"${rawImage.startsWith("data:")?"":` onerror="this.onerror=null;this.src='${escapeAttr(rawImage+".png")}'"`} alt="">`:`<div class="candidate-noimg">▧</div>`;
  const cardDetails=extractCardDetails(card);
  $("dialog-content").innerHTML=`<div class="dialog-card">${dialogImg}<div class="dialog-fields"><label>Nome<input id="edit-name" value="${escapeAttr(card.name||"")}"></label><label>Coleção<input id="edit-set" value="${escapeAttr(card.set?.name||"")}"></label><label>Número<input id="edit-number" value="${escapeAttr(formatCardNumber(card)||card.localId||"")}"></label><label>Quantidade<input id="edit-qty" type="number" min="1" value="1"></label><label>Conservação<select id="edit-condition">${["NM","LP","MP","HP","DM"].map(c=>`<option value="${c}">${escapeHtml(conditionLabel(c))}</option>`).join("")}</select></label><label>Acabamento<select id="edit-finish">${["normal","foil","reverse"].map(f=>`<option value="${f}">${escapeHtml(FINISH_PT[f])}</option>`).join("")}</select></label></div></div>
  ${formatCardDetailsHtml(cardDetails,card)}
  <section class="myp-quote-box"><div class="myp-quote-heading"><strong>Cotação da carta</strong><span>BRL · MYP Cards</span></div><div id="myp-quote-status" class="myp-quote-status">Consultando preços disponíveis…</div><button type="button" class="secondary-btn myp-search-btn" id="myp-search">Buscar cotação por nome e número</button><div id="myp-price-results"></div><label class="myp-manual">Ou informe o preço manualmente (R$)<input id="edit-manual-price" inputmode="decimal" placeholder="ex.: 12,50"></label><a class="myp-attribution" href="https://mypcards.com" target="_blank" rel="noopener">Preços e dados fornecidos pelo MYP Cards ↗</a></section>
  <div class="dialog-actions"><button class="secondary-btn" id="cancel-add">Cancelar</button><button class="primary-btn" id="confirm-add">Adicionar à coleção</button></div>`;
  // v29: a confirmação de leitura continua como modal — a tela cheia no
  // celular é só para a ficha de informações (details-page).
  $("card-dialog").classList.remove("details-page");
  // v40: adição manual pré-preenche quantidade e conservação da linha do CSV.
  if(opts.quantity){const q=$("edit-qty");if(q)q.value=Math.max(1,Number(opts.quantity)||1)}
  if(opts.condition){const c=$("edit-condition");if(c)c.value=opts.condition}
  $("card-dialog").showModal();
  if(opts.keepCamera&&cameraStream){
    $("card-dialog").addEventListener("close",()=>{
      if(cameraStream){liveRecognitionEnabled=true;stableLiveText="";stableLiveCount=0;runLiveRecognition()}
    },{once:true});
  }
  $("cancel-add").onclick=()=>$("card-dialog").close();
  $("confirm-add").onclick=()=>{
    const id=card.id;
    const selectedLang=card.lang||"pt-br";
    const existing=collection.find(c=>c.id===id&&(c.lang||"pt-br")===selectedLang&&c.condition===$("edit-condition").value);
    const manual=parseFloat(String($("edit-manual-price")?.value||"").replace(/\./g,"").replace(",","."));
    const quoteData=(!selectedMypPrice&&Number.isFinite(manual)&&manual>=0)?{referencePrice:manual,referenceAvgPrice:null,priceUpdatedAt:Date.now(),priceSource:"Manual",manualCheckedAt:null,manualPriceBackup:null}:selectedMypPrice?{referencePrice:selectedMypPrice.min_price??selectedMypPrice.avg_price??null,referenceAvgPrice:selectedMypPrice.avg_price??null,mypInternalCode:selectedMypPrice.internal_code??null,mypCardCode:selectedMypPrice.card_code??null,mypEditionCode:selectedMypPrice.edition_code??null,priceUpdatedAt:selectedMypPrice._ghUpdatedAtMs||Date.now(),priceSource:selectedMypPrice._gh?"MYP Cards (GitHub Actions)":selectedMypPrice._proxy?"MYP Cards (intermediário Cloudflare)":"MYP Cards"}:{referencePrice:null};
    // v16: o campo Número aceita "055 / 165" — guarda o total junto com a carta.
    const parsedAdd=parseCardNumber($("edit-number").value);
    const addTotal=parsedAdd.total??setTotalOf(card);
    let addedItem=existing;
    if(existing){existing.quantity+=Math.max(1,Number($("edit-qty").value)||1);if(!existing.details&&cardDetails)existing.details=cardDetails;if(!existing.setTotal&&addTotal)existing.setTotal=addTotal;Object.assign(existing,quoteData)}
    else{addedItem={id,lang:selectedLang,name:$("edit-name").value.trim(),setName:$("edit-set").value.trim(),localId:parsedAdd.localId,setTotal:addTotal??null,image:card.image?(card.image.startsWith("data:")?card.image:toPtImageUrl(card.image+"/high.webp")):"",quantity:Math.max(1,Number($("edit-qty").value)||1),condition:$("edit-condition").value,finish:normalizeFinish($("edit-finish").value),addedAt:Date.now(),details:cardDetails,...quoteData};collection.push(addedItem)}
    // v33: se a carta veio da fila de escaneadas, ela sai da fila ao ser adicionada.
    if(opts.queueIndex!=null){scanQueue.splice(opts.queueIndex,1);renderScanQueue()}
    // v39: se a carta veio da lista de não reconhecidas, ela sai de lá ao ser adicionada.
    if(opts.unrecognizedId)removeUnrecognized(opts.unrecognizedId);
    saveCollection();
    // v59: o MYP reconheceu a carta (preço veio) mas a imagem não — tenta
    // buscar a imagem no catálogo pelo nome em inglês do MYP (name_en).
    if(addedItem&&!addedItem.image)fillImageFromMypEn(addedItem,selectedMypPrice);
    $("card-dialog").close();showToast(quoteData.referencePrice!=null?"Carta adicionada com cotação.":"Carta adicionada sem cotação.");if(isGhConfigured())showLocalOnlyBanner();navigate("collection");
  };
  $("myp-search").onclick=()=>lookupMypPrice(card);
  lookupGhPriceFirst(card);
}
const stripZeros=v=>String(v??"").trim().replace(/^0+(?=\d)/,"");
// v16: número da carta no formato "055 / 165" (número / total da coleção).
// Aceita "055 / 165", "055/165", "055 /165", "55/165", "055" e "55".
// localId mantém os zeros à esquerda como impresso na carta (para exibir);
// a comparação continua sem zeros (stripZeros). total é número ou null.
function parseCardNumber(raw){
  const s=String(raw??"").trim();
  if(!s)return {localId:"",total:null};
  const m=s.match(/^(\d+)\s*(?:\/\s*(\d+))?$/);
  if(!m)return {localId:s,total:null};
  return {localId:m[1],total:m[2]?parseInt(m[2],10):null};
}
// Total da coleção de um item da coleção (campo setTotal) ou de um detalhe
// do catálogo (set.printedTotal / set.cardCount.official). Itens antigos
// não têm setTotal e devolvem null — e continuam exibindo só o número.
function setTotalOf(c){
  if(!c)return null;
  const t=c.setTotal??c.set?.printedTotal??c.set?.cardCount?.official;
  return Number.isFinite(Number(t))&&Number(t)>0?Number(t):null;
}
// Exibição do número: "055 / 165" quando há total, senão só o número.
function formatCardNumber(c){
  if(!c)return "";
  const localId=c.localId??c.local??"";
  if(!localId)return "";
  const t=setTotalOf(c);
  return t?`${localId} / ${t}`:String(localId);
}
const escRe=v=>String(v).replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
function mypField(p,...keys){for(const k of keys)if(p[k]!=null&&p[k]!=="")return p[k];return null}
function mypNormalizeProduct(p){
  const codeText=[p.card_code,p.code,p.number,p.numero,p.card_number,p.collector_number].filter(v=>v!=null&&v!=="").join(" ");
  return {raw:p,
    names:[p.name_pt,p.name_en,p.name,p.nome].filter(Boolean).map(normalize),
    title:mypField(p,"name_pt","name_en","name","nome")||"",
    edition:mypField(p,"edition_pt","edition_en","edition_name","edition","edition_code")||"Edição não informada",
    code:String(mypField(p,"card_code","code","number","numero","card_number")||""),
    codeText:codeText.toLowerCase().replace(/\s/g,""),
    min:mypField(p,"min_price","lowest_price","preco_minimo"),avg:mypField(p,"avg_price","average_price","preco_medio")};
}
// Compara o NÚMERO da carta (ex.: 25/165) com o código devolvido pelo MYP Cards.
function mypNumberScore(np,num,total){
  if(!num)return 0;
  const n=escRe(stripZeros(num));
  if(total){const t=escRe(stripZeros(total));if(new RegExp(`(^|[^0-9])0*${n}/0*${t}([^0-9]|$)`).test(np.codeText))return 2}
  if(new RegExp(`(^|[^0-9a-z])0*${n}(/\\d+)?([^0-9]|$)`).test(np.codeText))return 1;
  return 0;
}
function mypNameMatches(np,name){
  const q=normalize(name);if(!q)return false;
  return np.names.some(n=>n===q||` ${n} `.includes(` ${q} `)||` ${q} `.includes(` ${n} `));
}
function extractMypProducts(data){
  const list=Array.isArray(data)?data:data?.cards||data?.results||data?.data||data?.products||data?.items||[];
  return Array.isArray(list)?list:[];
}
async function fetchMypByName(name){
  // v11: com proxy configurado, a consulta vai pelo Worker (sem CORS).
  // Sem proxy, mantém a chamada direta da v10 (pode falhar por CORS/403).
  const viaProxy=proxyPriceUrl(name);
  lastMypViaProxy=!!viaProxy;
  const response=await requestMyp(viaProxy||`${MYP_API}/pokemon/carta/${encodeURIComponent(name)}`);
  if(!response.ok){
    if(response.status===429)throw new Error("Limite de consultas MYP Cards atingido. Aguarde um minuto.");
    if(response.status===404)return [];
    if(response.status===403)throw new Error(viaProxy?"O MYP Cards bloqueou a consulta até pelo intermediário (HTTP 403, Cloudflare). O GitHub Actions / preço manual continuam disponíveis.":"MYP Cards bloqueou a consulta a partir do navegador (HTTP 403, possivelmente Cloudflare).");
    throw new Error(`MYP Cards respondeu com erro HTTP ${response.status}.`);
  }
  const data=await response.json();
  // O Worker devolve {error, status} com 403/502 — mas, por segurança,
  // trata aqui também caso venha um erro embutido com status 200.
  if(data&&typeof data==="object"&&!Array.isArray(data)&&data.error){
    if(data.status===403)throw new Error("O MYP Cards bloqueou a consulta até pelo intermediário (HTTP 403, Cloudflare). O GitHub Actions / preço manual continuam disponíveis.");
    throw new Error(data.error);
  }
  return extractMypProducts(data).map(mypNormalizeProduct);
}
// v10: ao abrir a confirmação, tenta primeiro o levantamento do GitHub
// Actions (prices.json, mesma origem, sem CORS). Se houver preço lá, ele vira
// a cotação principal; senão, cai no comportamento da v9 (consulta ao vivo).
async function lookupGhPriceFirst(card){
  const status=$("myp-quote-status"),results=$("myp-price-results");
  let found=null;
  try{const cache=await loadGhPrices();found=cache?findGhPrice(cache,card):null}catch{found=null}
  if(found&&found.entry&&(found.entry.min_price!=null||found.entry.avg_price!=null)){
    const e=found.entry;
    selectedMypPrice={min_price:e.min_price??null,avg_price:e.avg_price??null,internal_code:e.myp_internal_code??null,card_code:e.myp_card_code??null,edition_code:e.myp_edition_code??null,name_en:e.name_en??null,_gh:true,_ghUpdatedAtMs:found.updatedAtMs||null};
    const when=formatGhUpdated(found.updatedAt);
    if(status)status.textContent=`Cotação do levantamento GitHub Actions${when?` · atualizado em ${when}`:""} — MYP Cards via GitHub Actions. A impressão encontrada está selecionada abaixo; toque em “Buscar ao vivo” para ver as outras impressões.`;
    if(results)results.innerHTML=`<button type="button" class="myp-price-choice selected" data-myp-choice="0"><span class="myp-price-choice-main"><strong>${escapeHtml(e.name||card.name||"")}</strong><small>${escapeHtml(e.edition||"Edição não informada")} · ${escapeHtml(e.myp_card_code||"")}</small></span><span class="myp-price-values">${e.min_price!=null?`<b>${money(e.min_price)}</b><small>menor</small>`:"<b>—</b><small>sem estoque</small>"}${e.avg_price!=null?`<b>${money(e.avg_price)}</b><small>média</small>`:""}</span></button>`;
    return true;
  }
  lookupMypPrice(card);
  return false;
}
// Busca a cotação usando o NOME e o NÚMERO digitados/selecionados na confirmação.
async function lookupMypPrice(card){
  const status=$("myp-quote-status"),results=$("myp-price-results");
  if(!status||!results)return;
  let name=($("edit-name")?.value||card.name||"").trim();
  // v16: o campo Número aceita "055 / 165" — o total vai para o desempate
  // do preço (mypNumberScore), junto com o total já salvo na carta.
  const parsedNum=parseCardNumber($("edit-number")?.value||card.localId||"");
  const number=parsedNum.localId;
  const total=parsedNum.total??card.setTotal??card.set?.printedTotal??card.set?.cardCount?.official??"";
  const numberLabel=formatCardNumber({localId:number,setTotal:total||null})||"";
  selectedMypPrice=null;results.innerHTML="";
  if(!name){status.textContent="Informe o nome da carta para buscar a cotação.";return}
  const btn=$("myp-search");if(btn)btn.disabled=true;
  try{
    status.textContent=`Buscando “${name}”${numberLabel?` · nº ${numberLabel}`:""} no MYP Cards…`;
    let found=await fetchMypByName(name);
    // v20: o MYP Cards usa os nomes em português. Se a busca pelo nome do
    // catálogo (em inglês, ex.: "Team Rocket's Houndour") não retornou
    // nada e a carta tem altName (nome original do CSV, ex.: "Houndour da
    // Equipe Rocket"), tenta por ele antes de qualquer outro fallback.
    if(!found.length&&card.altName&&normalize(card.altName)!==normalize(name)){
      status.textContent=`Sem resultado para “${name}”. Tentando “${card.altName}” (nome em português)…`;
      found=await fetchMypByName(card.altName);
      if(found.length)name=card.altName;
    }
    // Se o nome completo não retornou nada, tenta só a primeira palavra (ex.: “Pikachu ex” → “Pikachu”).
    if(!found.length&&name.includes(" ")){
      status.textContent=`Sem resultado para “${name}”. Tentando “${name.split(" ")[0]}”…`;
      found=await fetchMypByName(name.split(" ")[0]);
    }
    if(!found.length){status.textContent="O MYP Cards não retornou nenhuma carta para esse nome. Confira o nome, tente de novo ou informe o preço manualmente abaixo.";return}
    let products=found.filter(p=>mypNameMatches(p,name));
    if(!products.length)products=found;   // nomes em português/inglês podem diferir: mostra tudo e deixa escolher
    const qn=normalize(name);
    const scored=products.map(p=>({p,score:mypNumberScore(p,number,total),exact:p.names.includes(qn)?1:0})).sort((x,y)=>(y.score-x.score)||(y.exact-x.exact));
    const numbered=scored.filter(x=>x.score>0);
    const choices=(numbered.length?numbered:scored).map(x=>x.p);
    status.textContent=numbered.length
      ?`Encontramos ${numbered.length} impressão(ões) com o nº ${numberLabel}. Toque na edição correta para usar o preço.`
      :`Encontramos ${choices.length} impressão(ões) de “${name}”, mas nenhuma com o nº ${numberLabel||"informado"}. Escolha somente se a edição corresponder.`;
    results.innerHTML=choices.map((p,i)=>`<button type="button" class="myp-price-choice" data-myp-choice="${i}"><span class="myp-price-choice-main"><strong>${escapeHtml(p.title||name)}</strong><small>${escapeHtml(p.edition)} · ${escapeHtml(p.code)}</small></span><span class="myp-price-values">${p.min!=null?`<b>${money(p.min)}</b><small>menor</small>`:"<b>—</b><small>sem estoque</small>"}${p.avg!=null?`<b>${money(p.avg)}</b><small>média</small>`:""}</span></button>`).join("");
    results.querySelectorAll("[data-myp-choice]").forEach(b=>b.addEventListener("click",()=>{
      const p=choices[Number(b.dataset.mypChoice)];
      selectedMypPrice={...p.raw,min_price:p.min,avg_price:p.avg,_proxy:lastMypViaProxy};
      results.querySelectorAll("[data-myp-choice]").forEach(x=>x.classList.toggle("selected",x===b));
      status.textContent=p.min!=null?`Cotação selecionada: menor preço ${money(p.min)}.`:p.avg!=null?`Cotação selecionada: preço médio ${money(p.avg)}.`:"Impressão selecionada, mas sem anúncios à venda no momento.";
    }));
    if(choices.length===1)results.querySelector("[data-myp-choice]")?.click();
  }catch(err){
    // Distingue as três falhas: limite, sem resultado (tratado acima) e bloqueio de rede/CORS/Cloudflare.
    const msg=err?.message||"";
    if(/Limite/i.test(msg))status.textContent="Limite gratuito do MYP Cards atingido (10 consultas a cada 60 segundos). Aguarde a próxima liberação ou informe o preço manualmente abaixo.";
    else if(/403|Cloudflare/i.test(msg))status.textContent=msg+" Tente novamente mais tarde, ou salve a carta com preço manual ou sem cotação — nenhum preço foi gravado.";
    else if(err instanceof TypeError)status.textContent=getProxyUrl()?"Não foi possível acessar o intermediário Cloudflare (rede ou endereço do Worker incorreto). Confira a URL em Administração e tente de novo — ou salve a carta com preço manual ou sem cotação.":"Não foi possível acessar o MYP Cards a partir do navegador (rede ou bloqueio CORS). A carta pode ser salva com preço manual ou sem cotação — nenhum preço foi gravado.";
    else status.textContent=msg||"Não foi possível consultar o MYP Cards.";
  }finally{if(btn)btn.disabled=false}
}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function escapeAttr(s){return escapeHtml(s)}
// ==================== v12: sincronização, Admin, backup e zoom ====================
// --- Chaves novas (todas com prefixo pokecolecao.) ---
const GH_TOKEN_KEY="pokecolecao.github.token.v1";
const GH_SETTINGS_KEY="pokecolecao.github.settings.v1";
const MYP_TOKEN_KEY="pokecolecao.myp.token.v1";
const SYNC_META_KEY="pokecolecao.sync.meta.v1";
const SYNC_BACKUP_KEY="pokecolecao.sync.backup.v1";
const LOCAL_DIRTY_KEY="pokecolecao.sync.localChangedAt.v1";
const SYNC_SNAPSHOT_KEY="pokecolecao.sync.snapshot.v1";
// v47: chave canônica da carta para mesclar e corrigir duplicatas. NÃO usa
// o id: a v44/v45 mudou o id de cartas editadas, e o id antigo (no outro
// aparelho) e o novo seriam tratados como duas cartas diferentes.
function canonicalCardKey(c){return `${normalize(c.name||"")}|${stripZeros(c.localId||"")}|${normalize(c.setName||"")}|${c.lang||"pt-br"}|${c.condition||""}`}
// Instantâneo da última coleção sincronizada (chave canônica → quantidade).
// É a base da mesclagem em três vias: só o que mudou de verdade, em cada
// lado, desde a última sincronização é somado — nunca a coleção inteira.
function getSyncSnapshotQty(){try{const s=JSON.parse(localStorage.getItem(SYNC_SNAPSHOT_KEY)||"null");return s&&typeof s.qty==="object"?s.qty:{}}catch{return {}}}
function saveSyncSnapshot(coll){
  try{
    const qty={};
    for(const c of coll||[]){const k=canonicalCardKey(c);qty[k]=Math.max(qty[k]||0,Math.max(1,Number(c.quantity)||1))}
    localStorage.setItem(SYNC_SNAPSHOT_KEY,JSON.stringify({savedAt:new Date().toISOString(),qty}));
  }catch{}
}
function quantitiesByKey(list){const m={};for(const c of list||[]){const k=canonicalCardKey(c);m[k]=Math.max(m[k]||0,Math.max(1,Number(c.quantity)||1))}return m}
function collectionsEqualQty(a,b){
  const qa=quantitiesByKey(a),qb=quantitiesByKey(b);
  const keys=new Set([...Object.keys(qa),...Object.keys(qb)]);
  for(const k of keys){if((qa[k]||0)!==(qb[k]||0))return false}
  return true;
}
function betterSyncEntry(a,b){
  const aDet=!!a.details,bDet=!!b.details;
  if(aDet!==bDet)return aDet;
  const aImg=!!a.image,bImg=!!b.image;
  if(aImg!==bImg)return aImg;
  return (Number(a.priceUpdatedAt)||0)>(Number(b.priceUpdatedAt)||0);
}
function combineSyncEntries(a,b){
  if(!a)return b?{...b}:null;
  if(!b)return {...a};
  const base=betterSyncEntry(a,b)?a:b;
  const other=base===a?b:a;
  const out={...base};
  // v49: favoritar é aditivo na mesclagem — se um dos lados favoritou a
  // carta, a mesclada continua favoritada.
  if(a.favorite||b.favorite)out.favorite=true;
  // v65: acabamento é aditivo na mesclagem — se um lado marcou foil ou
  // reverse e o outro está normal, a mesclada fica com o acabamento.
  if((other.finish&&normalizeFinish(other.finish)!=="normal")&&(!out.finish||normalizeFinish(out.finish)==="normal"))out.finish=normalizeFinish(other.finish);
  const ap=Number(a.priceUpdatedAt)||0,bp=Number(b.priceUpdatedAt)||0;
  const priceSrc=bp>ap?b:a;
  ["referencePrice","referenceAvgPrice","priceSource","mypInternalCode","mypCardCode","mypEditionCode","priceUpdatedAt"].forEach(f=>{if(priceSrc[f]!==undefined)out[f]=priceSrc[f]});
  if(!out.details&&(a.details||b.details))out.details=a.details||b.details;
  if(!out.image&&(a.image||b.image))out.image=a.image||b.image;
  out.addedAt=Math.min(Number(a.addedAt)||Date.now(),Number(b.addedAt)||Date.now());
  return out;
}
const SYNC_FILE_VERSION=1;

// --- Zoom de imagem ---
function openZoom(src,alt){
  if(!src)return;
  const dlg=$("zoom-dialog"),img=$("zoom-img");
  if(!dlg||!img)return;
  img.src=src;img.alt=alt||"Imagem ampliada da carta";
  if(typeof dlg.showModal==="function")dlg.showModal();
}

// --- Configurações do GitHub (sincronização) ---
function loadGhSettings(){
  try{const s=JSON.parse(localStorage.getItem(GH_SETTINGS_KEY)||"{}");
    return {owner:s.owner||"",repo:s.repo||"",branch:s.branch||"main",path:s.path||"pokecolecao-sync.json"};
  }catch{return {owner:"",repo:"",branch:"main",path:"pokecolecao-sync.json"}}
}
function saveGhSettings(s){try{localStorage.setItem(GH_SETTINGS_KEY,JSON.stringify(s))}catch{}}
function getGhToken(){return (localStorage.getItem(GH_TOKEN_KEY)||"").trim()}
function setGhToken(t){t=String(t||"").trim();if(t)localStorage.setItem(GH_TOKEN_KEY,t);else localStorage.removeItem(GH_TOKEN_KEY)}
function tokenTail(t){return t?("••••"+t.slice(-4)):""}
function getMypToken(){return (localStorage.getItem(MYP_TOKEN_KEY)||"").trim()}
function setMypToken(t){t=String(t||"").trim();if(t)localStorage.setItem(MYP_TOKEN_KEY,t);else localStorage.removeItem(MYP_TOKEN_KEY)}
function getSyncMeta(){try{return JSON.parse(localStorage.getItem(SYNC_META_KEY)||"{}")}catch{return {}}}
function saveSyncMeta(m){try{localStorage.setItem(SYNC_META_KEY,JSON.stringify(m))}catch{}}
function deviceName(){try{return (navigator.userAgentData&&navigator.userAgentData.platform)||navigator.platform||"navegador"}catch{return "navegador"}}
function fmtDateTime(v){if(!v)return "—";const d=new Date(v);if(Number.isNaN(d.getTime()))return "—";return d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"})}
function ghHeaders(token){return {"Accept":"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28"}}
function ghContentsPath(s){return s.path.split("/").filter(Boolean).map(encodeURIComponent).join("/")}
function ghContentsUrl(s){return `https://api.github.com/repos/${encodeURIComponent(s.owner)}/${encodeURIComponent(s.repo)}/contents/${ghContentsPath(s)}?ref=${encodeURIComponent(s.branch)}`}
function ghErrorMessage(status,detail){
  if(status===401)return "Chave de acesso inválida ou expirada (401). Confira a chave em Administração.";
  if(status===404)return "Repositório, ramificação ou arquivo não encontrado (404). Confira dono, repositório, ramificação e caminho.";
  if(status===403)return "Acesso negado (403): a chave de acesso pode não ter permissão de “Contents” (leitura e escrita) nesse repositório, ou o limite da API foi atingido."+(detail?` Detalhe: ${detail}`:"");
  if(status===429)return "Limite da API do GitHub atingido (429). Aguarde alguns minutos e tente de novo.";
  return `GitHub respondeu HTTP ${status}. ${detail||""}`.trim();
}
async function ghErrorFromResponse(r){
  let detail="";try{const d=await r.json();detail=d.message||""}catch{}
  return new Error(ghErrorMessage(r.status,detail));
}
function decodeBase64(b64){const bin=atob(String(b64||"").replace(/\s/g,""));const bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));return new TextDecoder().decode(bytes)}
function encodeBase64(str){const bytes=new TextEncoder().encode(str);let bin="";bytes.forEach(b=>{bin+=String.fromCharCode(b)});return btoa(bin)}
function requireGhConfig(){
  const s=loadGhSettings(),token=getGhToken();
  if(!token)throw new Error("Nenhuma chave de acesso do GitHub salva. Insira a chave em Administração.");
  if(!s.owner||!s.repo)throw new Error("Informe o dono e o nome do repositório em Administração e salve.");
  return {s,token};
}
async function getRemoteSync(s,token){
  const r=await fetch(ghContentsUrl(s),{headers:ghHeaders(token)});
  if(r.status===404)return null;
  if(!r.ok)throw await ghErrorFromResponse(r);
  const data=await r.json();
  let parsed;try{parsed=JSON.parse(decodeBase64(data.content||""))}catch{throw new Error("O arquivo de sincronização no GitHub não é um JSON válido.")}
  return {sha:data.sha,data:parsed};
}
function syncPayload(){
  return {version:SYNC_FILE_VERSION,updatedAt:new Date().toISOString(),device:deviceName(),collection};
}
function backupLocalCollection(){
  try{localStorage.setItem(SYNC_BACKUP_KEY,JSON.stringify({savedAt:new Date().toISOString(),collection}))}catch{}
}
// v47: a mesclagem antiga SOMAVA as quantidades sempre que os dois lados
// tinham a mesma carta — e "os dois lados mudaram" acontecia toda hora
// (qualquer salvamento, até de preço, marca o aparelho como alterado).
// Resultado: 1 virava 2, 2 virava 4, e assim por diante, a cada sincronização.
// A nova mesclagem é em três vias, com o instantâneo da última sincronização
// como base, e é IDEMPOTENTE: mesclar uma coleção com ela mesma devolve a
// mesma coleção. Regras por carta:
// - só um lado mudou → vale o lado que mudou (inclusive remoção);
// - os dois mudaram → soma só os deltas desde a base (ex.: base 1, telefone
//   +1 e computador +1 → 3, e não 2+2=4);
// - sem base (primeira mesclagem) → fica a MAIOR quantidade, nunca a soma;
// - mesma carta duas vezes na mesma lista → uma entrada só, maior quantidade.
function mergeCollections(localList,remoteList){
  const base=getSyncSnapshotQty();
  const byKey=list=>{
    const m=new Map();
    for(const c of list||[]){
      const k=canonicalCardKey(c);
      const q=Math.max(1,Number(c.quantity)||1);
      const ex=m.get(k);
      if(!ex){m.set(k,{entry:{...c},qty:q});continue}
      if(q>ex.qty)ex.qty=q;
      ex.entry=combineSyncEntries(ex.entry,c);
    }
    return m;
  };
  const localMap=byKey(localList),remoteMap=byKey(remoteList);
  const keys=new Set([...localMap.keys(),...remoteMap.keys(),...Object.keys(base)]);
  const out=[];
  for(const k of keys){
    const l=localMap.get(k),r=remoteMap.get(k);
    const lq=l?l.qty:0,rq=r?r.qty:0;
    const hasBase=Object.prototype.hasOwnProperty.call(base,k);
    let q;
    if(!hasBase){
      q=Math.max(lq,rq);
    }else{
      const bq=base[k];
      const ld=lq-bq,rd=rq-bq;
      if(ld===0&&rd===0)q=bq;
      else if(ld===0)q=rq;
      else if(rd===0)q=lq;
      else q=bq+ld+rd;
    }
    q=Math.max(0,Math.floor(Number(q)||0));
    if(q<=0)continue;
    const merged=combineSyncEntries(l?.entry,r?.entry);
    if(!merged)continue;
    merged.quantity=q;
    out.push(merged);
  }
  return out;
}
function applyRemoteSync(remoteData,mode,opts={}){
  backupLocalCollection();
  if(mode==="merge")collection=mergeCollections(collection,Array.isArray(remoteData.collection)?remoteData.collection:[]);
  else collection=(Array.isArray(remoteData.collection)?remoteData.collection:[]).map(c=>({...c,quantity:Math.max(1,Number(c.quantity)||1)}));
  migrateCollectionItems(collection);
  window.__pokesyncApplying=true;
  try{saveCollection()}finally{window.__pokesyncApplying=false}
  saveSyncSnapshot(collection);
  const meta=getSyncMeta();
  const now=Date.now();
  saveSyncMeta({...meta,lastSyncAt:now,lastDownAt:now,lastRemoteUpdatedAt:remoteData.updatedAt||null});
  try{localStorage.removeItem(LOCAL_DIRTY_KEY)}catch{}
  hideSyncConflict();
  hideLocalOnlyBanner();hideRemoteBanner();
  renderSyncInfo();
  showToast(opts.toast||(mode==="merge"?"Coleções mescladas sem duplicar as quantidades.":"Coleção substituída pela versão do GitHub."));
}
let pendingRemote=null;
function showSyncConflict(remoteData,remoteUpdatedMs){
  pendingRemote={data:remoteData,updatedMs:remoteUpdatedMs};
  const info=$("sync-conflict-info");
  const meta=getSyncMeta();
  if(info)info.innerHTML=`<strong>Conflito de sincronização.</strong> A versão do GitHub é mais recente (${fmtDateTime(remoteUpdatedMs)}, ${Array.isArray(remoteData.collection)?remoteData.collection.length:0} cartas${remoteData.device?`, aparelho de origem: ${escapeHtml(remoteData.device)}`:""}) <em>e</em> a coleção deste aparelho também mudou desde a última sincronização (${fmtDateTime(meta.lastSyncAt||0)}, ${collection.length} cartas). Escolha o que fazer — nada foi substituído ainda.`;
  const dlg=$("sync-conflict-dialog");
  if(dlg&&typeof dlg.showModal==="function"&&!dlg.open)dlg.showModal();
}
function hideSyncConflict(){pendingRemote=null;const dlg=$("sync-conflict-dialog");if(dlg&&dlg.open)dlg.close()}
// v14: PUT do arquivo de sincronização (usado pelo envio manual e pelo automático).
async function putRemoteCollection(s,token,existing){
  const payload=syncPayload();
  const body={message:"PokéColeção: sincronizar coleção",content:encodeBase64(JSON.stringify(payload,null,2)),branch:s.branch};
  if(existing&&existing.sha)body.sha=existing.sha;
  const r=await fetch(`https://api.github.com/repos/${encodeURIComponent(s.owner)}/${encodeURIComponent(s.repo)}/contents/${ghContentsPath(s)}`,{method:"PUT",headers:{...ghHeaders(token),"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok)throw await ghErrorFromResponse(r);
  const meta=getSyncMeta();const now=Date.now();
  saveSyncMeta({...meta,lastSyncAt:now,lastUpAt:now,lastRemoteUpdatedAt:payload.updatedAt});
  saveSyncSnapshot(payload.collection);
  try{localStorage.removeItem(LOCAL_DIRTY_KEY)}catch{}
  return payload;
}
async function uploadCollectionToGitHub(force=false){
  const status=$("gh-status");
  const setStatus=t=>{if(status)status.textContent=t};
  let cfg;try{cfg=requireGhConfig()}catch(err){setStatus(err.message);showToast(err.message);return}
  const {s,token}=cfg;
  setStatus("Enviando coleção para o GitHub…");
  try{
    const existing=await getRemoteSync(s,token);
    // v13: nunca sobrescreve o remoto sem checar se ele é mais recente.
    // Se o GitHub mudou desde a última sincronização E este aparelho também
    // mudou, mostra o conflito antes de enviar (a não ser que o usuário já
    // tenha escolhido "Manter a local", que chama com force=true).
    if(!force&&existing&&existing.data){
      const meta0=getSyncMeta();
      const remoteUpdatedMs=Date.parse(existing.data.updatedAt||"")||0;
      if(remoteUpdatedMs>(meta0.lastSyncAt||0)&&localHasUnsentChanges()){
        showSyncConflict(existing.data,remoteUpdatedMs);
        setStatus("O GitHub tem uma versão mais recente e este aparelho também mudou. Escolha no diálogo de conflito — nada foi enviado.");
        return;
      }
    }
    const payload=await putRemoteCollection(s,token,existing);
    const now=Date.now();
    renderSyncInfo();
    hideLocalOnlyBanner();hideRemoteBanner();
    setStatus(`Enviado em ${fmtDateTime(now)} — ${collection.length} ${collection.length===1?"carta":"cartas"} no arquivo ${s.path}.`);
    showToast("Coleção enviada para o GitHub.");
  }catch(err){
    const msg=err instanceof TypeError?"Sem internet ou rede indisponível. Confira a conexão e tente de novo.":(err.message||"Falha ao enviar para o GitHub.");
    setStatus(msg);showToast(msg);
  }
}
async function downloadCollectionFromGitHub(){
  const status=$("gh-status");
  const setStatus=t=>{if(status)status.textContent=t};
  let cfg;try{cfg=requireGhConfig()}catch(err){setStatus(err.message);showToast(err.message);return}
  const {s,token}=cfg;
  setStatus("Baixando coleção do GitHub…");
  try{
    const remote=await getRemoteSync(s,token);
    if(!remote){setStatus(`Arquivo ${s.path} não encontrado no repositório. Envie a coleção primeiro (botão “Enviar para o GitHub”).`);return}
    const remoteData=remote.data;
    if(!remoteData||!Array.isArray(remoteData.collection)){setStatus("O arquivo de sincronização no GitHub não tem uma coleção válida.");return}
    const remoteUpdatedMs=Date.parse(remoteData.updatedAt||"")||0;
    const meta=getSyncMeta();
    const dirtyAt=Number(localStorage.getItem(LOCAL_DIRTY_KEY)||0);
    const localChanged=dirtyAt>(meta.lastSyncAt||0)||(!meta.lastSyncAt&&collection.length>0);
    // v13: coleção local vazia não precisa de conflito nem de confirmação.
    if(collection.length===0){
      applyRemoteSync(remoteData,"remote");
      setStatus(`Baixado em ${fmtDateTime(Date.now())} — ${collection.length} cartas.`);
      return;
    }
    const remoteNewer=remoteUpdatedMs>(meta.lastSyncAt||0);
    if(remoteNewer&&localChanged){
      showSyncConflict(remoteData,remoteUpdatedMs);
      setStatus("Conflito detectado — escolha abaixo o que fazer. Nada foi substituído.");
      return;
    }
    if(!confirm(`Substituir a coleção deste aparelho (${collection.length} cartas) pela versão do GitHub (${remoteData.collection.length} cartas, atualizada em ${fmtDateTime(remoteUpdatedMs||remoteData.updatedAt)})? A coleção atual fica guardada como cópia de segurança interna.`))return;
    applyRemoteSync(remoteData,"remote");
    setStatus(`Baixado em ${fmtDateTime(Date.now())} — ${collection.length} cartas.`);
  }catch(err){
    const msg=err instanceof TypeError?"Sem internet ou rede indisponível. Confira a conexão e tente de novo.":(err.message||"Falha ao baixar do GitHub.");
    setStatus(msg);showToast(msg);
  }
}
async function testGhConnection(){
  const status=$("gh-status");
  const setStatus=t=>{if(status)status.textContent=t};
  let cfg;try{cfg=requireGhConfig()}catch(err){setStatus(err.message);showToast(err.message);return}
  const {s,token}=cfg;
  setStatus("Testando conexão com o GitHub…");
  try{
    const r=await fetch(`https://api.github.com/repos/${encodeURIComponent(s.owner)}/${encodeURIComponent(s.repo)}`,{headers:ghHeaders(token)});
    if(!r.ok)throw await ghErrorFromResponse(r);
    const d=await r.json();
    setStatus(`Conexão OK: ${d.full_name||`${s.owner}/${s.repo}`} (${d.private?"privado":"público"}), ramificação padrão ${d.default_branch||"—"}. Chave de acesso e repositório funcionando.`);
    showToast("Conexão com o GitHub OK.");
  }catch(err){
    const msg=err instanceof TypeError?"Sem internet ou rede indisponível. Confira a conexão e tente de novo.":(err.message||"Falha ao testar a conexão.");
    setStatus(msg);showToast(msg);
  }
}


// ==================== v13: sincronização assistida ====================
function isGhConfigured(){const s=loadGhSettings();return Boolean(getGhToken()&&s.owner&&s.repo)}
function localHasUnsentChanges(){
  const meta=getSyncMeta();
  const dirtyAt=Number(localStorage.getItem(LOCAL_DIRTY_KEY)||0);
  return dirtyAt>(meta.lastSyncAt||0)||(!meta.lastSyncAt&&collection.length>0);
}
// ==================== v14: sincronização automática ====================
// Regra central: toda alteração na coleção passa por saveCollection(), que
// agenda um envio com debounce de ~3 s. Ao abrir o app, ao voltar para a
// aba, ao voltar a internet e a cada 5 minutos, o app verifica o GitHub e
// aplica a regra da versão mais nova. Se os dois lados mudaram, mescla
// (mergeCollections) em vez de travar num diálogo de conflito.
const AUTO_SYNC_KEY="pokecolecao.sync.auto.v1";
const AUTO_SYNC_DEBOUNCE_MS=3000;
const AUTO_SYNC_INTERVAL_MS=5*60*1000;
let autoSyncTimer=null;
let syncInProgress=false;
let autoSyncAuthDisabled=false;
let autoSyncAuthToastShown=false;
function isAutoSyncEnabled(){try{const v=localStorage.getItem(AUTO_SYNC_KEY);return v===null?true:v==="1"}catch{return true}}
function setAutoSyncEnabled(on){try{localStorage.setItem(AUTO_SYNC_KEY,on?"1":"0")}catch{}}
function fmtTime(v){if(!v)return "—";const d=new Date(v);if(Number.isNaN(d.getTime()))return "—";return d.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}
// Linha discreta de status (reaproveita o antigo aviso "só neste aparelho").
function setSyncStatusLine(t){const s=$("sync-status-text");if(s)s.textContent=t;const b=$("local-only-banner");if(b)b.classList.remove("hidden")}
function setAutoSyncStatusLine(t){const el=$("auto-sync-status");if(el)el.textContent=t}
function scheduleAutoSync(){
  if(!isAutoSyncEnabled()||!isGhConfigured())return;
  if(window.__pokesyncApplying)return;
  setSyncStatusLine("Sincronizando…");
  clearTimeout(autoSyncTimer);
  autoSyncTimer=setTimeout(()=>autoSync("change"),AUTO_SYNC_DEBOUNCE_MS);
}
function renderAutoSyncStatus(){
  const el=$("auto-sync-status");if(!el)return;
  const meta=getSyncMeta();
  const on=isAutoSyncEnabled();
  const dir={up:"envio",down:"download",merge:"mesclagem",ok:"verificação"}[meta.lastAutoDir]||"";
  const last=meta.lastAutoAt?`Última sincronização automática: ${fmtDateTime(meta.lastAutoAt)}${dir?` (${dir})`:""} · ${collection.length} ${collection.length===1?"carta":"cartas"}.`:"Ainda não houve sincronização automática neste aparelho.";
  const err=meta.lastAutoError?` Último erro: ${meta.lastAutoError}`:"";
  el.textContent=`Sincronização automática: ${on?"ligada":"desligada — use os botões manuais abaixo"}. ${last}${err}`;
}
async function autoSync(reason){
  if(syncInProgress||autoSyncAuthDisabled)return false;
  if(!isAutoSyncEnabled()||!isGhConfigured())return false;
  if(typeof navigator!=="undefined"&&navigator.onLine===false){setAutoSyncStatusLine("Sem internet — a sincronização automática tenta de novo quando a conexão voltar.");return false}
  let cfg;try{cfg=requireGhConfig()}catch{return false}
  const {s,token}=cfg;
  syncInProgress=true;
  setSyncStatusLine("Sincronizando…");
  try{
    const remote=await getRemoteSync(s,token);
    const meta=getSyncMeta();
    const now=Date.now();
    // Nenhum arquivo no GitHub ainda: primeiro envio (se houver cartas).
    if(!remote){
      if(!collection.length)return true;
      await putRemoteCollection(s,token,null);
      saveSyncMeta({...getSyncMeta(),lastAutoAt:now,lastAutoDir:"up",lastAutoError:""});
      setSyncStatusLine(`Sincronizado às ${fmtTime(now)} · ${collection.length} ${collection.length===1?"carta":"cartas"}`);
      showToast(`Sincronizado automaticamente: ${collection.length} ${collection.length===1?"carta":"cartas"}.`);
      renderSyncInfo();return true;
    }
    const remoteData=remote.data;
    if(!remoteData||!Array.isArray(remoteData.collection))return true;
    const remoteUpdatedMs=Date.parse(remoteData.updatedAt||"")||0;
    const remoteNewer=remoteUpdatedMs>(meta.lastSyncAt||0);
    const localChanged=localHasUnsentChanges();
    if(remoteNewer&&localChanged){
      // v47: se as quantidades já são iguais nos dois lados, não há o que
      // mesclar (só preço/detalhes mudaram) — só envia a versão local.
      if(collectionsEqualQty(collection,remoteData.collection)){
        await putRemoteCollection(s,token,remote);
        saveSyncMeta({...getSyncMeta(),lastAutoAt:now,lastAutoDir:"up",lastAutoError:""});
        setSyncStatusLine(`Sincronizado às ${fmtTime(now)} · ${collection.length} ${collection.length===1?"carta":"cartas"}`);
        renderSyncInfo();return true;
      }
      // Os dois lados mudaram: mescla e envia o resultado (nunca apaga).
      backupLocalCollection();
      collection=mergeCollections(collection,remoteData.collection);
      window.__pokesyncApplying=true;
      try{saveCollection()}finally{window.__pokesyncApplying=false}
      await putRemoteCollection(s,token,remote);
      saveSyncMeta({...getSyncMeta(),lastAutoAt:now,lastAutoDir:"merge",lastAutoError:""});
      setSyncStatusLine(`Sincronizado às ${fmtTime(now)} · ${collection.length} ${collection.length===1?"carta":"cartas"} (mesclado)`);
      showToast(`Sincronizado automaticamente: ${collection.length} ${collection.length===1?"carta":"cartas"} (mesclado).`);
      renderSyncInfo();return true;
    }
    if(remoteNewer){
      applyRemoteSync(remoteData,"remote",{toast:`Coleção atualizada do GitHub: ${remoteData.collection.length} ${remoteData.collection.length===1?"carta":"cartas"}.`});
      saveSyncMeta({...getSyncMeta(),lastAutoAt:now,lastAutoDir:"down",lastAutoError:""});
      setSyncStatusLine(`Sincronizado às ${fmtTime(now)} · ${collection.length} ${collection.length===1?"carta":"cartas"}`);
      renderSyncInfo();return true;
    }
    if(localChanged){
      await putRemoteCollection(s,token,remote);
      saveSyncMeta({...getSyncMeta(),lastAutoAt:now,lastAutoDir:"up",lastAutoError:""});
      setSyncStatusLine(`Sincronizado às ${fmtTime(now)} · ${collection.length} ${collection.length===1?"carta":"cartas"}`);
      showToast(`Sincronizado automaticamente: ${collection.length} ${collection.length===1?"carta":"cartas"}.`);
      renderSyncInfo();return true;
    }
    saveSyncMeta({...getSyncMeta(),lastAutoAt:now,lastAutoDir:"ok",lastAutoError:""});
    setSyncStatusLine(`Sincronizado às ${fmtTime(meta.lastSyncAt||now)} · ${collection.length} ${collection.length===1?"carta":"cartas"}`);
    renderSyncInfo();return true;
  }catch(err){
    handleAutoSyncError(err);
    return false;
  }finally{syncInProgress=false;renderSyncInfo()}
}
function handleAutoSyncError(err){
  const msg=err instanceof TypeError?"Sem internet ou rede indisponível. Confira a conexão e tente de novo.":(err.message||"Falha ao sincronizar.");
  const isAuth=/401|403/.test(msg);
  const meta=getSyncMeta();
  saveSyncMeta({...meta,lastAutoError:msg});
  if(isAuth){
    // Token inválido/sem permissão: desliga a tentativa automática até a
    // próxima abertura do app — não fica tentando sem parar.
    autoSyncAuthDisabled=true;
    setSyncStatusLine("Sincronização automática pausada: "+msg);
    if(!autoSyncAuthToastShown){autoSyncAuthToastShown=true;showToast("Sincronização automática pausada: "+msg+" Confira a chave de acesso em Administração.")}
  }else{
    setSyncStatusLine("Sincronização automática: "+msg);
  }
  renderSyncInfo();
}
function initAutoSync(){
  // Verificações automáticas: ao abrir, ao voltar para a aba, ao voltar a
  // internet e a cada 5 minutos com o app aberto. Tudo com as travas do
  // autoSync (sem config = desligado, offline = aguarda, erro de
  // autenticação = pausa até a próxima abertura).
  autoSync("open");
  setInterval(()=>{if(!document.hidden)autoSync("interval")},AUTO_SYNC_INTERVAL_MS);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)autoSync("visible")});
  window.addEventListener("online",()=>autoSync("online"));
}

// ==================== v19: aviso de atualização do PWA ====================
// O service worker já tem skipWaiting/clients.claim, mas um PWA aberto por
// dias pode continuar na versão antiga sem o usuário perceber — foi o que
// aconteceu quando sumiram o selo e os botões de CSV (a v14 não tinha nem
// um nem outro). Ao carregar e ao voltar para a aba, o app busca o version.js
// publicado (sem cache) e compara a versão com a da versão em execução.
// Se for diferente, mostra um banner no topo; se a busca falhar (offline),
// não mostra nada e não quebra o app. A atualização em si é só recarregar:
// o navegador baixa o sw.js novo, que instala com skipWaiting e assume.
let updateCheckRunning=false;
let updateBannerVersion=null;
let updateDismissedVersion=null;
async function fetchPublishedCacheName(){
  // Lê version.js publicado (sem cache) e monta o nome do cache como o sw.js faz.
  const r=await fetch("./version.js",{cache:"no-store"});
  if(!r.ok)throw new Error("HTTP "+r.status);
  const text=await r.text();
  const m=text.match(/APP_VERSION\s*=\s*"([^"]+)"/);
  if(!m)throw new Error("APP_VERSION não encontrada no version.js publicado");
  return `pokecolecao-shell-${m[1]}`;
}
function cacheNameToVersion(cacheName){
  const m=String(cacheName||"").match(/pokecolecao-shell-(v[\w.-]+)/);
  return m?m[1]:cacheName;
}
function showUpdateBanner(version){
  if(updateBannerVersion===version||updateDismissedVersion===version)return;
  updateBannerVersion=version;
  const b=$("update-banner");if(!b)return;
  const t=$("update-banner-text");
  if(t)t.textContent=`Nova versão disponível (${displayVersion(version)}) — você está na ${displayVersion(APP_VERSION)}. Toque em Atualizar para usar a versão nova.`;
  b.classList.remove("hidden");
}
function hideUpdateBanner(){const b=$("update-banner");if(b)b.classList.add("hidden")}
async function checkForAppUpdate(manual){
  if(updateCheckRunning)return null;
  updateCheckRunning=true;
  try{
    const published=await fetchPublishedCacheName();
    if(published!==APP_CACHE_NAME){
      const version=cacheNameToVersion(published);
      showUpdateBanner(version);
      if(manual){const st=$("update-status");if(st)st.textContent=`Há uma versão nova disponível (${version}). Toque em “Atualizar agora” no banner no topo da página.`}
      return version;
    }
    hideUpdateBanner();
    if(manual){const st=$("update-status");if(st)st.textContent=`Você está na versão mais recente (${displayVersion(APP_VERSION)}).`}
    return null;
  }catch(err){
    if(manual){const st=$("update-status");if(st)st.textContent="Não foi possível verificar a atualização agora (sem internet?). Tente de novo mais tarde."}
    return null;
  }finally{updateCheckRunning=false}
}
// v60: o chip mostra a versão no formato 0.60 (major.minor). A versão
// interna N (60) vira "0.60"; na versão 100 vira "1.00", 101 vira "1.01",
// e assim por diante até "2.00". O APP_VERSION interno continua "v60"
// (o nome do cache do service worker não muda).
function displayVersion(v){
  const n=parseInt(String(v||"").replace(/^v/i,""),10);
  if(!Number.isFinite(n))return String(v||"");
  return `v${Math.floor(n/100)}.${String(n%100).padStart(2,"0")}`;
}
function renderAppVersion(){
  // Chip do topo, rodapé e selo do Admin: tudo preenchido aqui a partir de
  // APP_VERSION (version.js), para não haver mais de uma fonte.
  const dv=displayVersion(APP_VERSION);
  const el=$("app-version");
  if(el)el.textContent=`PokéColeção ${dv} — se este selo mostrar uma versão mais antiga, o aparelho ainda está com o PWA em cache antigo: feche o app e reabra.`;
  const chip=$("version-chip");
  if(chip)chip.textContent=dv;
  const foot=$("app-footer-version");
  if(foot)foot.textContent=`PokéColeção ${dv} · Reconhecimento local experimental`;
}
// v46: o botão "Atualizar agora" nunca funcionou de verdade. Causas:
// (1) o fetch do service worker e o reg.update() respeitavam o cache HTTP
// (o GitHub Pages serve os arquivos com max-age=600), então o navegador
// nem via o sw.js novo e o "network-first" devolvia os arquivos antigos;
// (2) o botão esperava só 4 s pelo controllerchange e recarregava antes
// do sw novo terminar de instalar/assumir (no celular passa fácil de 4 s).
// Agora: atualiza o cache HTTP dos arquivos do shell com cache:"reload"
// (o reload grava a cópia nova no cache, então o recarregamento serve os
// arquivos novos mesmo que o sw novo ainda não tenha assumido) e espera
// até 15 s pelo novo controlador antes de recarregar.
async function refreshShellHttpCache(){
  const files=["./sw.js","./version.js","./index.html","./app.js","./style.css"];
  await Promise.allSettled(files.map(u=>fetch(u,{cache:"reload"})));
}
// v35: pede ao navegador para buscar o service worker novo agora. Sem isso,
// o navegador só verifica o sw.js de tempos em tempos (até 24 h), então o
// app podia ficar na versão antiga mesmo com a versão nova já publicada.
async function forceSwUpdate(){
  try{await fetch("./sw.js",{cache:"reload"})}catch{}
  try{const reg=await navigator.serviceWorker?.getRegistration();if(reg)await reg.update()}catch{}
}
function waitForNewController(timeoutMs){
  return new Promise(resolve=>{
    let done=false;
    const finish=()=>{if(!done){done=true;resolve()}};
    const timer=setTimeout(finish,timeoutMs);
    if(!navigator.serviceWorker){finish();return}
    navigator.serviceWorker.addEventListener("controllerchange",()=>{clearTimeout(timer);finish()},{once:true});
    navigator.serviceWorker.getRegistration().then(reg=>{
      const w=reg?.installing||reg?.waiting;
      if(w)w.addEventListener("statechange",()=>{if(w.state==="activated"){clearTimeout(timer);finish()}});
    }).catch(()=>{});
  });
}
function initUpdateCheck(){
  renderAppVersion();
  checkForAppUpdate(false);
  forceSwUpdate();
  document.addEventListener("visibilitychange",()=>{if(!document.hidden){checkForAppUpdate(false);forceSwUpdate()}});
  document.addEventListener("pageshow",()=>{checkForAppUpdate(false);forceSwUpdate()});
  // Verifica de novo a cada 5 minutos com o app aberto, sem precisar sair e voltar.
  setInterval(()=>{if(!document.hidden){checkForAppUpdate(false);forceSwUpdate()}},5*60*1000);
  $("update-reload")?.addEventListener("click",async()=>{
    // v46: atualiza o cache HTTP do shell, pede o sw novo e espera até 15 s
    // pelo novo controlador antes de recarregar.
    const btn=$("update-reload");if(btn){btn.disabled=true;btn.textContent="Atualizando…"}
    try{await refreshShellHttpCache()}catch{}
    try{await forceSwUpdate()}catch{}
    await waitForNewController(15000);
    location.reload();
  });
  $("update-dismiss")?.addEventListener("click",()=>{updateDismissedVersion=updateBannerVersion;hideUpdateBanner()});
  $("check-update")?.addEventListener("click",()=>checkForAppUpdate(true));
  initRepairDuplicates();
}

// --- Aviso de versão mais recente (só avisa, nunca substitui nada sozinho) ---
let pendingRemoteMeta=null;
function showRemoteBanner(remoteData,remoteUpdatedMs){
  pendingRemoteMeta={data:remoteData,updatedMs:remoteUpdatedMs};
  const count=Array.isArray(remoteData.collection)?remoteData.collection.length:0;
  const text=`Há uma versão mais recente no GitHub (${count} ${count===1?"carta":"cartas"}, ${fmtDateTime(remoteUpdatedMs)}${remoteData.device?` · aparelho: ${remoteData.device}`:""}). Baixar agora?`;
  ["sync-banner-collection"].forEach(id=>{
    const b=$(id);if(!b)return;
    const t=b.querySelector(".sync-banner-text");if(t)t.textContent=text;
    b.classList.remove("hidden");
  });
}
function hideRemoteBanner(){["sync-banner-collection"].forEach(id=>$(id)?.classList.add("hidden"));pendingRemoteMeta=null}
// v14: checkRemoteOnOpen foi substituído por initAutoSync() — ao abrir o
// app, a verificação já aplica a regra da versão mais nova (baixa, envia
// ou mescla), em vez de só mostrar o aviso. O banner de "versão mais
// recente" continua existindo como reserva para os botões manuais.
// ==================== v47: corrigir duplicatas ====================
// A mesclagem antiga dobrava as quantidades (1→2, 2→4). Esta correção une
// as entradas repetidas da mesma carta e divide por 2 as quantidades pares
// (uma duplicação só produz números pares). Pode rodar de novo se a
// duplicação aconteceu mais de uma vez.
function dedupeEntries(list){
  const byKey=new Map();
  for(const c of list||[]){
    const k=canonicalCardKey(c);
    const ex=byKey.get(k);
    if(!ex){byKey.set(k,{...c,quantity:Math.max(1,Number(c.quantity)||1)});continue}
    const q=Math.max(Number(ex.quantity)||1,Number(c.quantity)||1);
    const merged=combineSyncEntries(ex,c);
    merged.quantity=q;
    byKey.set(k,merged);
  }
  return [...byKey.values()];
}
function analyzeDuplicates(){
  const groups=new Map();
  for(const c of collection){
    const k=canonicalCardKey(c);
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(c);
  }
  const dupGroups=[...groups.values()].filter(g=>g.length>1);
  const dupEntries=dupGroups.reduce((n,g)=>n+g.length-1,0);
  // Contagem das quantidades a dividir depois de unir as duplicadas,
  // para a prévia bater com o que o reparo vai fazer.
  const halvable=dedupeEntries(collection).filter(c=>{const q=Math.max(1,Number(c.quantity)||1);return q>1&&q%2===0});
  return {dupGroups,dupEntries,halvable};
}
function repairDuplicates(){
  const before=collection.length;
  let list=dedupeEntries(collection);
  const removedEntries=before-list.length;
  let halved=0;const examples=[];
  list=list.map(c=>{
    const q=Math.max(1,Number(c.quantity)||1);
    if(q>1&&q%2===0){halved++;const nq=q/2;if(examples.length<3)examples.push(`${c.name}: ${q} → ${nq}`);return {...c,quantity:nq}}
    return c;
  });
  collection=list;
  saveCollection();
  return {removedEntries,halved,examples,total:list.length};
}
function initRepairDuplicates(){
  $("repair-duplicates")?.addEventListener("click",()=>{
    const st=$("repair-duplicates-status");
    const {dupEntries,halvable}=analyzeDuplicates();
    if(!dupEntries&&!halvable.length){
      if(st)st.textContent="Nenhuma duplicata encontrada — as entradas estão únicas e não há quantidades pares para corrigir.";
      return;
    }
    const examples=halvable.slice(0,3).map(c=>`${c.name} ${(Number(c.quantity)||1)} → ${(Number(c.quantity)||1)/2}`).join("; ");
    const parts=[];
    if(dupEntries)parts.push(`${dupEntries} ${dupEntries===1?"entrada duplicada será unida":"entradas duplicadas serão unidas"}`);
    if(halvable.length)parts.push(`${halvable.length} ${halvable.length===1?"quantidade será dividida":"quantidades serão divididas"} por 2${examples?` (ex.: ${examples})`:""}`);
    if(!confirm(`Corrigir duplicatas? ${parts.join("; ")}.`))return;
    const r=repairDuplicates();
    if(st)st.textContent=`Corrigido: ${r.removedEntries} ${r.removedEntries===1?"entrada duplicada unida":"entradas duplicadas unidas"} e ${r.halved} ${r.halved===1?"quantidade dividida":"quantidades divididas"} por 2. A correção será enviada sozinha para o GitHub. Confira uma carta que você sabe a quantidade e, se ainda parecer dobrada, rode de novo.`;
    showToast("Duplicatas corrigidas.");
  });
}

// --- Aviso "só neste aparelho" depois de adicionar uma carta ---
// v14: o aviso "só neste aparelho" virou uma linha discreta de status —
// a sincronização agora é automática, não há mais ação manual a pedir.
function showLocalOnlyBanner(){setSyncStatusLine("Sincronizando…")}
function hideLocalOnlyBanner(){/* a linha de status fica visível; não esconde */}
// --- Sincronizar agora (fluxo inteligente, nunca sobrescreve em silêncio) ---
async function smartSync(){
  const status=$("gh-status");
  const setStatus=t=>{if(status)status.textContent=t};
  let cfg;try{cfg=requireGhConfig()}catch(err){setStatus(err.message);showToast(err.message);return}
  const {s,token}=cfg;
  setStatus("Verificando o que está no GitHub…");
  try{
    const remote=await getRemoteSync(s,token);
    const meta=getSyncMeta();
    if(!remote){
      if(!collection.length){setStatus(`Arquivo ${s.path} não encontrado e nenhuma carta neste aparelho. Adicione cartas e aperte “Enviar para o GitHub”.`);return}
      setStatus("Ainda não há arquivo no GitHub — enviando a coleção deste aparelho…");
      await uploadCollectionToGitHub(true);
      return;
    }
    const remoteData=remote.data;
    if(!remoteData||!Array.isArray(remoteData.collection)){setStatus("O arquivo de sincronização no GitHub não tem uma coleção válida.");return}
    const remoteUpdatedMs=Date.parse(remoteData.updatedAt||"")||0;
    const remoteNewer=remoteUpdatedMs>(meta.lastSyncAt||0);
    const localChanged=localHasUnsentChanges();
    if(remoteNewer&&localChanged){showSyncConflict(remoteData,remoteUpdatedMs);setStatus("Conflito detectado — escolha no diálogo. Nada foi substituído.");return}
    if(remoteNewer){
      applyRemoteSync(remoteData,"remote");
      setStatus(`Sincronizado: baixada a versão do GitHub (${collection.length} cartas, ${fmtDateTime(remoteUpdatedMs)}).`);
      return;
    }
    if(localChanged){await uploadCollectionToGitHub(true);return}
    setStatus("Já sincronizado: a coleção deste aparelho e a do GitHub são a mesma versão.");
    showToast("Coleção já sincronizada.");
  }catch(err){
    const msg=err instanceof TypeError?"Sem internet ou rede indisponível. Confira a conexão e tente de novo.":(err.message||"Falha ao sincronizar.");
    setStatus(msg);showToast(msg);
  }
}
// --- Diagnóstico: verifica o que está no GitHub sem substituir nada ---
async function checkRemoteDiag(){
  const info=$("gh-remote-info");
  const setInfo=t=>{if(info)info.textContent=t};
  let cfg;try{cfg=requireGhConfig()}catch(err){setInfo(err.message);return}
  const {s,token}=cfg;
  setInfo("Verificando o que está no GitHub…");
  try{
    const remote=await getRemoteSync(s,token);
    if(!remote){setInfo(`Não há arquivo ${s.path} no repositório ${s.owner}/${s.repo} — ainda não há nada enviado. Aperte “Enviar para o GitHub” neste aparelho. Nada foi alterado neste aparelho.`);return}
    const d=remote.data;
    const count=Array.isArray(d.collection)?d.collection.length:0;
    setInfo(`Arquivo encontrado: ${s.path} · atualizado em ${fmtDateTime(d.updatedAt)} · ${count} ${count===1?"carta":"cartas"} · aparelho de origem: ${d.device||"não informado"}. Nada foi substituído neste aparelho — isto é só uma verificação.`);
  }catch(err){
    setInfo(err instanceof TypeError?"Sem internet ou rede indisponível.":(err.message||"Falha ao verificar o GitHub."));
  }
}
// --- Copiar / colar configurações (sem token) para o outro aparelho ---
async function copyGhSettings(){
  const s=loadGhSettings();
  if(!s.owner||!s.repo){showToast("Preencha dono e repositório antes de copiar.");return}
  await copyText(JSON.stringify(s,null,2),"Configurações copiadas (sem a chave de acesso). Cole no outro aparelho em Administração → Colar configurações.");
}
function applyPastedGhSettings(){
  let parsed;
  try{parsed=JSON.parse($("gh-paste-text")?.value||"")}catch{showToast("Esse texto não é um JSON válido.");return}
  if(!parsed.owner||!parsed.repo){showToast("O texto precisa ter dono (owner) e repositório (repo).");return}
  saveGhSettings({owner:String(parsed.owner),repo:String(parsed.repo),branch:String(parsed.branch||"main"),path:String(parsed.path||"pokecolecao-sync.json")});
  refreshAdminFields();
  $("gh-paste-dialog")?.close();
  showToast("Configurações aplicadas neste aparelho. Agora insira a chave de acesso e toque em Salvar configurações.");
}
// --- Painel de diagnóstico (sempre visível no Admin) ---
function renderSyncDiag(){
  const set=(id,t)=>{const el=$(id);if(el)el.textContent=t};
  const s=loadGhSettings(),tok=getGhToken(),meta=getSyncMeta();
  const units=collection.reduce((n,c)=>n+(Number(c.quantity)||1),0);
  set("sync-diag-token",tok?`Chave de acesso do GitHub salva neste aparelho: sim (${tokenTail(tok)}).`:"Chave de acesso do GitHub salva neste aparelho: não — insira a chave em Administração.");
  set("sync-diag-repo",(s.owner&&s.repo)?`Repositório: ${s.owner}/${s.repo} · ramificação ${s.branch} · arquivo ${s.path}`:"Repositório: não configurado — preencha dono e repositório em Administração.");
  set("sync-diag-last",`Última sincronização: ${meta.lastSyncAt?fmtDateTime(meta.lastSyncAt):"nunca"}${meta.lastUpAt?` · último envio ${fmtDateTime(meta.lastUpAt)}`:""}${meta.lastDownAt?` · último download ${fmtDateTime(meta.lastDownAt)}`:""}`);
  set("sync-diag-cards",`Cartas neste aparelho: ${collection.length} diferentes · ${units} unidades no total.`);
  const dev=$("gh-device-status");
  if(dev)dev.textContent=`Configurações deste aparelho: ${(tok?"chave salva":"sem chave")} · ${(s.owner&&s.repo)?`${s.owner}/${s.repo} (${s.branch})`:"repositório não configurado"} · arquivo ${s.path}. Elas valem só aqui — não são sincronizadas.`;
}

// --- Backup local (sem tokens, nunca) ---
function downloadJsonFile(filename,obj){
  const blob=new Blob([JSON.stringify(obj,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportBackup(){
  const data={version:1,app:"PokéColeção",exportedAt:new Date().toISOString(),collection,settings:{proxyUrl:getProxyUrl(),github:loadGhSettings()},lastSync:getSyncMeta()};
  const text=JSON.stringify(data,null,2);
  if(/github_pat_|ghp_|gho_|ghu_|MYP_API_TOKEN/i.test(text)){showToast("Cópia de segurança bloqueada: uma chave de acesso foi detectada nos dados. Remova-a e tente de novo.");return}
  const stamp=new Date().toISOString().slice(0,10);
  downloadJsonFile(`pokecolecao-backup-${stamp}.json`,data);
  const st=$("backup-status");if(st)st.textContent=`Cópia de segurança exportada em ${stamp} com ${collection.length} cartas. Ela NÃO contém nenhuma chave de acesso — guarde as chaves separadamente.`;
  showToast("Cópia de segurança exportada (sem chaves de acesso).");
}
async function importBackup(file){
  if(!file)return;
  let parsed;
  try{parsed=JSON.parse(await file.text())}catch{showToast("Esse arquivo não é um JSON válido.");return}
  const incoming=Array.isArray(parsed)?parsed:parsed.collection;
  if(!Array.isArray(incoming)){showToast("Arquivo inválido: não há uma coleção nele.");return}
  if(!confirm(`Restaurar a cópia de segurança com ${incoming.length} cartas, substituindo a coleção atual (${collection.length} cartas)? A coleção atual fica guardada como cópia de segurança interna.`))return;
  backupLocalCollection();
  collection=incoming.map(c=>({...c,quantity:Math.max(1,Number(c.quantity)||1)}));
  if(parsed.settings){
    if(typeof parsed.settings.proxyUrl==="string")setProxyUrl(parsed.settings.proxyUrl);
    if(parsed.settings.github)saveGhSettings({...loadGhSettings(),...parsed.settings.github});
  }
  window.__pokesyncApplying=true;
  try{saveCollection()}finally{window.__pokesyncApplying=false}
  try{localStorage.setItem(LOCAL_DIRTY_KEY,String(Date.now()))}catch{}
  refreshAdminFields();
  const st=$("backup-status");if(st)st.textContent=`Cópia de segurança importada: ${collection.length} cartas restauradas.`;
  showToast("Cópia de segurança importada.");
  scheduleAutoSync();
}

// --- Exportar / importar configurações COM as chaves (v35) ---
// Diferente da cópia de segurança (que nunca tem chaves) e do copiar/colar
// (que não inclui a chave), este arquivo existe justamente para restaurar as
// credenciais de uma vez: depois de limpar os dados do navegador ou num
// aparelho novo, basta importar o pokecolecao-config.json. O arquivo contém
// segredos — guarde-o só neste aparelho, nunca o envie nem o coloque no repo.
function exportConfig(){
  const data={
    app:"PokéColeção",
    kind:"pokecolecao-config",
    version:1,
    exportedAt:new Date().toISOString(),
    github:loadGhSettings(),
    githubToken:getGhToken(),
    proxyUrl:getProxyUrl(),
    mypToken:getMypToken(),
    autoSync:isAutoSyncEnabled()
  };
  downloadJsonFile("pokecolecao-config.json",data);
  const st=$("config-status");
  if(st)st.textContent="Configurações exportadas. Guarde o arquivo só neste aparelho — ele contém as suas chaves de acesso.";
  showToast("Configurações exportadas (com as chaves).");
}
async function importConfig(file){
  if(!file)return;
  let parsed;
  try{parsed=JSON.parse(await file.text())}catch{showToast("Esse arquivo não é um JSON válido.");return}
  if(!parsed||typeof parsed!=="object"){showToast("Arquivo inválido.");return}
  const applied=[];
  if(parsed.github&&typeof parsed.github==="object"){
    const g=parsed.github;
    if(g.owner&&g.repo){
      saveGhSettings({owner:String(g.owner),repo:String(g.repo),branch:String(g.branch||"main"),path:String(g.path||"pokecolecao-sync.json")});
      applied.push("repositório");
    }
  }
  if(typeof parsed.githubToken==="string"&&parsed.githubToken.trim()){setGhToken(parsed.githubToken);applied.push("chave do GitHub")}
  if(typeof parsed.proxyUrl==="string"){setProxyUrl(parsed.proxyUrl);applied.push("intermediário")}
  if(typeof parsed.mypToken==="string"&&parsed.mypToken.trim()){setMypToken(parsed.mypToken);applied.push("chave do MYP")}
  if(typeof parsed.autoSync==="boolean"){setAutoSyncEnabled(parsed.autoSync);applied.push("sincronização automática")}
  if(!applied.length){showToast("O arquivo não trouxe nenhuma configuração reconhecida.");return}
  refreshAdminFields();
  const st=$("config-status");
  if(st)st.textContent=`Configurações importadas: ${applied.join(", ")}.${applied.includes("chave do GitHub")?" Toque em “Testar conexão” para confirmar.":""}`;
  showToast("Configurações importadas: "+applied.join(", ")+".");
}

// --- Admin: carregar, salvar e exibir ---
function refreshAdminFields(){
  const s=loadGhSettings();
  const setVal=(id,v)=>{const el=$(id);if(el)el.value=v??""};
  setVal("gh-owner",s.owner);setVal("gh-repo",s.repo);setVal("gh-branch",s.branch);setVal("gh-sync-path",s.path);
  setVal("proxy-url",getProxyUrl());
  const ghTok=getGhToken(),mypTok=getMypToken();
  const ghInput=$("gh-token");if(ghInput&&document.activeElement!==ghInput)ghInput.value=ghTok;
  const mypInput=$("myp-token");if(mypInput&&document.activeElement!==mypInput)mypInput.value=mypTok;
  const ghSaved=$("gh-token-saved");if(ghSaved)ghSaved.textContent=ghTok?`Chave de acesso do GitHub salva neste aparelho: ${tokenTail(ghTok)} (só os últimos 4 caracteres são mostrados).`:"Nenhuma chave de acesso do GitHub salva neste aparelho.";
  const mypSaved=$("myp-token-saved");if(mypSaved)mypSaved.textContent=mypTok?`Chave de acesso do MYP salva neste aparelho: ${tokenTail(mypTok)} (só para copiar — o app nunca o envia ao MYP).`:"Nenhuma chave de acesso do MYP salva neste aparelho.";
  renderSyncInfo();
  const ps=$("proxy-status");
  if(ps)ps.textContent=getProxyUrl()?`Intermediário ativo: ${getProxyUrl()} — a cotação ao vivo passa pelo Worker (sem chave de acesso, 10 consultas/min, cache de 5 min por carta).`:"Intermediário não configurado — a cotação ao vivo tenta o MYP direto e pode falhar por CORS/403. O GitHub Actions continua como reserva.";
  const at=$("auto-sync-toggle");if(at)at.checked=isAutoSyncEnabled();
  renderAutoSyncStatus();
  renderUnrecognized();
}
function renderSyncInfo(){
  const el=$("sync-info");if(!el)return;
  const meta=getSyncMeta();
  const up=meta.lastUpAt?`Último envio: ${fmtDateTime(meta.lastUpAt)}`:"Nunca enviado.";
  const down=meta.lastDownAt?`Último download: ${fmtDateTime(meta.lastDownAt)}`:"Nunca baixado.";
  el.textContent=`Sincronização automática ${isAutoSyncEnabled()?"ligada":"desligada"} — as alterações são enviadas sozinhas. ${up} ${down}`;
  renderSyncDiag();
  renderAutoSyncStatus();
}
function bindPasswordToggle(inputId,btnId){
  const input=$(inputId),btn=$(btnId);
  if(!input||!btn)return;
  btn.addEventListener("click",()=>{
    const show=input.type==="password";
    input.type=show?"text":"password";
    btn.textContent=show?"Ocultar":"Mostrar";
  });
}
async function copyText(text,okMsg){
  try{await navigator.clipboard.writeText(text);showToast(okMsg);return true}
  catch{
    const ta=document.createElement("textarea");ta.value=text;ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();
    let ok=false;try{ok=document.execCommand("copy")}catch{}ta.remove();
    showToast(ok?okMsg:"Não foi possível copiar. Selecione o texto manualmente.");
    return ok;
  }
}
function initAdmin(){
  refreshAdminFields();
  $("admin-gh-save")?.addEventListener("click",()=>{
    const s={owner:$("gh-owner")?.value.trim()||"",repo:$("gh-repo")?.value.trim()||"",branch:$("gh-branch")?.value.trim()||"main",path:$("gh-sync-path")?.value.trim()||"pokecolecao-sync.json"};
    saveGhSettings(s);
    setGhToken($("gh-token")?.value||"");
    refreshAdminFields();
    showToast("Configurações do GitHub salvas neste aparelho.");
    autoSync("config");
  });
  const autoT=$("auto-sync-toggle");
  if(autoT){autoT.addEventListener("change",()=>{setAutoSyncEnabled(autoT.checked);refreshAdminFields();showToast(autoT.checked?"Sincronização automática ligada.":"Sincronização automática desligada — use os botões manuais.");if(autoT.checked)autoSync("toggle")})}
  $("admin-gh-test")?.addEventListener("click",testGhConnection);
  $("admin-gh-upload")?.addEventListener("click",uploadCollectionToGitHub);
  $("admin-gh-download")?.addEventListener("click",downloadCollectionFromGitHub);
  $("admin-gh-sync")?.addEventListener("click",smartSync);
  $("admin-gh-check-remote")?.addEventListener("click",checkRemoteDiag);
  $("admin-gh-copy-settings")?.addEventListener("click",copyGhSettings);
  $("admin-gh-paste-settings")?.addEventListener("click",()=>{const d=$("gh-paste-dialog");if(d&&typeof d.showModal==="function")d.showModal()});
  $("gh-paste-apply")?.addEventListener("click",applyPastedGhSettings);
  $("gh-paste-cancel")?.addEventListener("click",()=>$("gh-paste-dialog")?.close());
  document.querySelectorAll(".sync-banner-download").forEach(b=>b.addEventListener("click",()=>{hideRemoteBanner();downloadCollectionFromGitHub()}));
  document.querySelectorAll(".sync-banner-dismiss").forEach(b=>b.addEventListener("click",hideRemoteBanner));
  $("local-only-upload")?.addEventListener("click",()=>uploadCollectionToGitHub());
  $("local-only-dismiss")?.addEventListener("click",hideLocalOnlyBanner);
  $("admin-gh-clear-token")?.addEventListener("click",()=>{
    if(!confirm("Apagar a chave de acesso do GitHub salva neste aparelho? A sincronização vai parar de funcionar até você inserir outra chave."))return;
    setGhToken("");refreshAdminFields();showToast("Chave de acesso do GitHub apagada.");
  });
  $("sync-keep-local")?.addEventListener("click",async()=>{hideSyncConflict();await uploadCollectionToGitHub(true)});
  $("sync-use-remote")?.addEventListener("click",()=>{if(pendingRemote)applyRemoteSync(pendingRemote.data,"remote")});
  $("sync-merge")?.addEventListener("click",()=>{if(pendingRemote)applyRemoteSync(pendingRemote.data,"merge")});
  bindPasswordToggle("gh-token","gh-token-toggle");
  bindPasswordToggle("myp-token","myp-token-toggle");
  $("admin-myp-save")?.addEventListener("click",()=>{setMypToken($("myp-token")?.value||"");refreshAdminFields();showToast("Chave de acesso do MYP salva só neste aparelho (para copiar — nunca enviado ao MYP).")});
  $("admin-myp-copy")?.addEventListener("click",async()=>{
    const t=getMypToken()||$("myp-token")?.value.trim()||"";
    if(!t){showToast("Nenhuma chave de acesso do MYP para copiar.");return}
    await copyText(t,"Chave de acesso do MYP copiada. Cole-o como segredo MYP_API_TOKEN no GitHub Actions ou como variável no Worker.");
  });
  $("admin-myp-clear")?.addEventListener("click",()=>{setMypToken("");refreshAdminFields();showToast("Chave de acesso do MYP apagada deste aparelho.")});
  // Proxy Cloudflare — mesmos IDs e mesma chave da v11, agora só no Admin.
  const proxyInput=$("proxy-url");
  $("proxy-save")?.addEventListener("click",()=>{
    const v=proxyInput?.value.trim()||"";
    if(v&&!/^https:\/\//i.test(v)){showToast("O endereço do intermediário precisa começar com https://");return}
    setProxyUrl(v);refreshAdminFields();
    showToast(v?"Intermediário Cloudflare salvo. Teste com “Buscar cotação”.":"Intermediário removido.");
  });
  $("proxy-clear")?.addEventListener("click",()=>{if(proxyInput)proxyInput.value="";setProxyUrl("");refreshAdminFields();showToast("Intermediário removido.")});
  $("proxy-test")?.addEventListener("click",async()=>{
    const url=getProxyUrl();const st=$("proxy-status");
    if(!url){showToast("Configure o endereço do Worker primeiro.");return}
    if(st)st.textContent="Testando o intermediário com Pikachu…";
    try{
      const r=await fetch(`${url}/?nome=Pikachu`);
      const data=await r.json().catch(()=>null);
      if(!r.ok)throw new Error(`O intermediário respondeu HTTP ${r.status}.`);
      if(data&&data.error)throw new Error(data.error);
      if(st)st.textContent="Intermediário OK: devolveu o JSON do MYP para Pikachu. A cotação ao vivo está funcionando.";
      showToast("Intermediário Cloudflare OK.");
    }catch(err){
      if(st)st.textContent="Falha no teste do intermediário: "+(err.message||"erro de rede")+". Confira a URL em Administração.";
      showToast("Falha no teste do proxy.");
    }
  });
  $("backup-export")?.addEventListener("click",exportBackup);
  $("backup-import-file")?.addEventListener("change",async e=>{const f=e.target.files?.[0];e.target.value="";await importBackup(f)});
  $("config-export")?.addEventListener("click",exportConfig);
  $("config-import-file")?.addEventListener("change",async e=>{const f=e.target.files?.[0];e.target.value="";await importConfig(f)});
  // Zoom: clique na imagem ampliada ou no fundo fecha.
  $("zoom-dialog")?.addEventListener("click",e=>{if(e.target===$("zoom-dialog"))$("zoom-dialog").close()});
  $("card-dialog")?.addEventListener("click",e=>{const im=e.target.closest("img.zoomable");if(im)openZoom(im.dataset.zoom||im.src,im.alt||"")});
}

renderAll();
updateMypCounter();
refreshGhPricesIfStale(true);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshGhPricesIfStale(false)});
$("export-collection")?.addEventListener("click",exportCollection);
$("import-csv")?.addEventListener("click",()=>$("csv-import-file")?.click());
$("csv-import-file")?.addEventListener("change",async e=>{const f=e.target.files?.[0];e.target.value="";if(f)await handleCsvFile(f)});
initAdmin();
// v48: no computador, clicar fora do modal (no fundo escuro) fecha o
// modal. Vale para todos os diálogos: ficha da carta, confirmação de
// leitura, importação de CSV, conflito de sincronização, colar
// configurações e zoom. No celular a ficha é tela cheia, então não há
// "fora" para clicar. O clique só fecha quando o alvo é o próprio
// <dialog> (o fundo); cliques dentro do conteúdo não fecham.
function enableBackdropClose(dlg){
  if(!dlg||dlg.__backdropClose)return;
  dlg.__backdropClose=true;
  dlg.addEventListener("click",e=>{if(e.target===dlg)dlg.close()});
}
function initBackdropClose(){document.querySelectorAll("dialog").forEach(enableBackdropClose)}

initAutoSync();
initUpdateCheck();
initBackdropClose();
mypTicker=setInterval(updateMypCounter,500);
if("serviceWorker" in navigator && location.protocol!=="file:"){window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{}))}
