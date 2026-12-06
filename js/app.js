const API_EN = "https://api.tcgdex.net/v2/en";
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
let collection = loadCollection();
let toastTimer;
const MYP_LIMIT = 10;
const MYP_WINDOW_MS = 60_000;
const MYP_USAGE_KEY = "pokecolecao.mypcards.requests.v1";
let mypTicker = null;

const $ = (id) => document.getElementById(id);
const money = (value) => value == null || value === "" ? "—" : Number(value).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
function loadCollection(){try{return JSON.parse(localStorage.getItem(DB_KEY)||"[]")}catch{return []}}
function saveCollection(){localStorage.setItem(DB_KEY,JSON.stringify(collection));renderAll()}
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
  const titles={home:"Visão geral",scanner:"Scanner",collection:"Minha coleção",value:"Valorização"};
  $("page-title").textContent=titles[page]||"PokéColeção";
  if(page!=="scanner") stopCamera();
  if(page==="collection") renderCollection();
}
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
$("quick-scan").addEventListener("click",()=>navigate("scanner"));

function renderAll(){renderStats();renderRecent();renderCollection()}
function renderStats(){
  const count=collection.reduce((n,c)=>n+(Number(c.quantity)||1),0);
  $("stat-cards").textContent=count.toLocaleString("pt-BR");
  $("stat-unique").textContent=collection.length.toLocaleString("pt-BR");
  const values=collection.filter(c=>Number.isFinite(Number(c.referencePrice))).reduce((s,c)=>s+Number(c.referencePrice)*(Number(c.quantity)||1),0);
  $("stat-value").textContent=values?money(values):"—";
  $("collection-subtitle").textContent=`${count} ${count===1?"carta":"cartas"} na sua coleção`;
}
function tile(c){
  const img=c.image?`<img src="${escapeAttr(c.image)}" alt="${escapeAttr(c.name)}" loading="lazy">`:`<span class="tile-no-image">▧</span>`;
  const price=Number.isFinite(Number(c.referencePrice))?money(c.referencePrice):"Sem cotação";
  return `<article class="card-tile"><div class="tile-image">${img}</div><div class="tile-info"><strong title="${escapeAttr(c.name)}">${escapeHtml(c.name)}</strong><div class="tile-meta">${escapeHtml(c.setName||"Coleção não identificada")} · ${escapeHtml(c.localId||"")}</div><div class="tile-bottom"><span class="tile-qty">${Number(c.quantity)||1}x</span><span class="tile-price">${price}</span></div></div></article>`;
}
function renderRecent(){
  const items=[...collection].sort((a,b)=>b.addedAt-a.addedAt).slice(0,4);
  $("recent-grid").innerHTML=items.length?items.map(tile).join(""):`<div class="empty-state"><div class="empty-icon">▧</div><strong>Sua coleção começa aqui</strong><span>Escaneie sua primeira carta para adicioná-la.</span><button class="primary-btn" data-page="scanner">Abrir scanner</button></div>`;
  $("recent-grid").querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
}
function renderCollection(){
  const q=($("collection-search")?.value||"").toLocaleLowerCase("pt-BR");
  let items=collection.filter(c=>`${c.name} ${c.setName||""} ${c.localId||""}`.toLocaleLowerCase("pt-BR").includes(q));
  if($("sort-collection")?.value==="name")items.sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
  else items.sort((a,b)=>b.addedAt-a.addedAt);
  $("collection-grid").innerHTML=items.length?items.map(tile).join(""):`<div class="empty-state"><div class="empty-icon">▧</div><strong>${collection.length?"Nenhum resultado":"Nenhuma carta por enquanto"}</strong><span>${collection.length?"Tente outro termo de busca.":"Use o scanner para começar seu inventário."}</span></div>`;
}
$("collection-search").addEventListener("input",renderCollection);
$("sort-collection").addEventListener("change",renderCollection);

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
    liveRecognitionEnabled=true;lastLiveText="";
    $("recognition-status").textContent="Câmera ativa. Inicializando reconhecimento automático…";
    runLiveRecognition();
  }catch(err){
    stopCamera();showToast("Não foi possível abrir a câmera. Verifique a permissão.");
    $("recognition-status").textContent="Câmera indisponível: "+err.message;
  }
}
function stopCamera(){
  liveRecognitionEnabled=false;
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
  canvas.width=480;canvas.height=Math.round(480/cardRatio);
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(video,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
  return canvas;
}
async function runLiveRecognition(){
  if(!liveRecognitionEnabled||scanBusy)return;
  scanBusy=true;
  try{
    const frame=makeLiveFrame();
    if(frame){
      const worker=await getOcrWorker();
      if(!liveRecognitionEnabled)return;
      const result=await worker.recognize(frame);
      const text=(result.data.text||"").trim();
      const signature=normalize(text).replace(/\s/g,"").slice(0,180);
      if(text.length>=5&&signature&&signature!==lastLiveText){
        lastLiveText=signature;lastLiveScanAt=Date.now();
        $("ocr-preview").textContent=text;$("ocr-preview").classList.remove("hidden");
        $("recognition-status").textContent="Texto detectado. Conferindo possíveis cartas…";
        await searchCandidates(text);
      }else if(!text.length){
        $("recognition-status").textContent="Câmera ativa. Aproxime a carta e evite reflexos; procurando texto…";
      }
    }
  }catch(err){
    $("recognition-status").textContent="Reconhecimento contínuo em pausa: "+(err.message||"falha ao processar imagem");
  }finally{
    scanBusy=false;
    if(liveRecognitionEnabled)scanTimer=setTimeout(runLiveRecognition,2800);
  }
}
async function identifyImage(dataUrl){
  $("recognition-status").textContent="Analisando imagem…";
  $("candidate-list").innerHTML=`<div class="recognition-empty"><span>◌</span><strong>Processando imagem</strong><p>O reconhecimento local pode levar alguns segundos.</p></div>`;
  try{
    const worker=await getOcrWorker();
    const result=await worker.recognize(dataUrl);
    const text=result.data.text||"";
    $("ocr-preview").textContent=text||"Nenhum texto reconhecido.";
    $("ocr-preview").classList.remove("hidden");
    $("recognition-status").textContent="Texto extraído. Procurando correspondências no catálogo…";
    lastLiveText=normalize(text).replace(/\s/g,"").slice(0,180);
    await searchCandidates(text);
  }catch(err){
    $("recognition-status").textContent="Não foi possível concluir o reconhecimento. Tente melhorar a iluminação e enquadrar a carta inteira.";
    $("candidate-list").innerHTML=`<div class="recognition-empty"><strong>Falha no reconhecimento</strong><p>${escapeHtml(err.message||"Erro desconhecido")}</p></div>`;
  }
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
  if(!cards.length)throw new Error("Não foi possível carregar os catálogos TCGdex.");
  const unique=[...new Map(cards.map(c=>[`${c.lang}:${c.id}`,c])).values()];
  try{localStorage.setItem(cacheKey,JSON.stringify({time:Date.now(),cards:unique}))}catch{}
  return unique;
}
async function searchCandidates(ocrText){
  const lines=ocrText.split(/\r?\n/).map(x=>normalize(x)).filter(x=>x.length>=4);
  const fullText=` ${normalize(ocrText)} `;
  const numberHints=[...ocrText.matchAll(/\b([0-9]{1,3})\s*\/\s*([0-9]{1,3})\b/g)].map(m=>m[1].replace(/^0+(?=\d)/,""));
  const all=await getCatalogCards();
  const ranked=all.map(card=>{
    const name=normalize(card.name);
    if(!name)return null;
    const paddedName=` ${name} `;
    const exactInText=fullText.includes(paddedName);
    const exactLine=lines.some(line=>line===name);
    let fuzzy=0;
    if(!exactInText&&!exactLine&&name.length>=6){
      for(const line of lines){
        // Só tolera pequenos erros de OCR em linhas de tamanho semelhante ao nome.
        if(Math.abs(line.length-name.length)<=2){
          const distance=levenshtein(line,name);
          if(distance<=1)fuzzy=Math.max(fuzzy,78);
          else if(distance===2&&name.length>=9)fuzzy=Math.max(fuzzy,58);
        }
      }
    }
    let score=exactLine?145:exactInText?130:fuzzy;
    const local=String(card.localId||"").replace(/^0+(?=\d)/,"");
    const numberMatch=!!(local&&numberHints.includes(local));
    if(numberMatch)score+=110;
    return {...card,score,numberMatch,exactName:exactInText||exactLine};
  }).filter(Boolean).filter(c=>c.score>=58);
  ranked.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)||String(a.localId).localeCompare(String(b.localId),undefined,{numeric:true}));
  // Se o OCR leu o nome mas não o número, mostramos impressões do mesmo Pokémon
  // sem fingir que sabemos qual delas é a correta.
  const selected=ranked.slice(0,8);
  if(!selected.length){
    $("recognition-status").textContent="Não encontramos uma correspondência segura.";
    $("candidate-list").innerHTML=`<div class="recognition-empty"><strong>Nenhuma correspondência provável</strong><p>Tente aproximar a câmera do nome e do número da carta, melhorar a iluminação ou enviar uma foto mais nítida. A identificação automática ainda é experimental.</p></div>`;
    return;
  }
  const hasExact=selected.some(c=>c.exactName);
  const hasNumberMatch=selected.some(c=>c.numberMatch);
  $("recognition-status").textContent=hasExact
    ? (numberHints.length&&!hasNumberMatch?"Nome reconhecido, mas o número não coincidiu. Confira as diferentes impressões abaixo.":hasNumberMatch?"Nome e número compatíveis encontrados. Confira a imagem antes de adicionar.":"Nome reconhecido. Existem diferentes impressões; confira coleção e número.")
    :"Possíveis nomes semelhantes encontrados. Confirme cuidadosamente a carta.";
  const details=await Promise.all(selected.slice(0,8).map(async brief=>{
    const base=brief.lang==="pt-br"?API_PTBR:API_EN;
    try{const r=await fetch(`${base}/cards/${encodeURIComponent(brief.id)}`);return r.ok?{...(await r.json()),lang:brief.lang,numberMatch:brief.numberMatch}:brief}catch{return brief}
  }));
  $("candidate-list").innerHTML=details.map((c,i)=>`<div class="candidate"><img src="${escapeAttr((c.image||"")+(c.image?"/high.webp":""))}" onerror="this.onerror=null;this.src='${escapeAttr((c.image||"")+(c.image?".png":""))}'" alt=""><div class="candidate-info"><strong>${escapeHtml(c.name)}</strong><span>${escapeHtml(c.set?.name||"Coleção não informada")} · ${escapeHtml(c.localId||"")}</span><span>${escapeHtml(c.rarity||"Raridade não informada")}${c.numberMatch?" · Número compatível":""}</span></div><button class="secondary-btn" data-candidate="${i}">Selecionar</button></div>`).join("");
  $("candidate-list").querySelectorAll("[data-candidate]").forEach(btn=>btn.addEventListener("click",()=>openAddDialog(details[Number(btn.dataset.candidate)])));
}
function openAddDialog(card){
  stopCamera();
  const image=(card.image||"")+"/high.webp";
  $("dialog-content").innerHTML=`<div class="dialog-card"><img src="${escapeAttr(image)}" onerror="this.onerror=null;this.src='${escapeAttr((card.image||"")+".png")}'" alt=""><div class="dialog-fields"><label>Nome<input id="edit-name" value="${escapeAttr(card.name||"")}"></label><label>Coleção<input id="edit-set" value="${escapeAttr(card.set?.name||"")}"></label><label>Número<input id="edit-number" value="${escapeAttr(card.localId||"")}"></label><label>Quantidade<input id="edit-qty" type="number" min="1" value="1"></label><label>Conservação<select id="edit-condition"><option>NM</option><option>LP</option><option>MP</option><option>HP</option><option>DM</option></select></label></div></div><div class="dialog-actions"><button class="secondary-btn" id="cancel-add">Cancelar</button><button class="primary-btn" id="confirm-add">Adicionar à coleção</button></div>`;
  $("card-dialog").showModal();
  $("cancel-add").onclick=()=>$("card-dialog").close();
  $("confirm-add").onclick=()=>{
    const id=card.id;
    const selectedLang=card.lang||"pt-br";
    const existing=collection.find(c=>c.id===id&&(c.lang||"pt-br")===selectedLang&&c.condition===$("edit-condition").value);
    if(existing)existing.quantity+=Math.max(1,Number($("edit-qty").value)||1);
    else collection.push({id,lang:selectedLang,name:$("edit-name").value.trim(),setName:$("edit-set").value.trim(),localId:$("edit-number").value.trim(),image:card.image?card.image+"/high.webp":"",quantity:Math.max(1,Number($("edit-qty").value)||1),condition:$("edit-condition").value,addedAt:Date.now(),referencePrice:null});
    saveCollection();$("card-dialog").close();showToast("Carta adicionada à coleção.");navigate("collection");
  };
}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function escapeAttr(s){return escapeHtml(s)}
renderAll();
updateMypCounter();
mypTicker=setInterval(updateMypCounter,500);
if("serviceWorker" in navigator && location.protocol!=="file:"){window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}))}
