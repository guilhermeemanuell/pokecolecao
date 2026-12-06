const API = "https://api.tcgdex.net/v2/pt-br";
const DB_KEY = "pokecolecao.collection.v1";
let cameraStream = null;
let capturedDataUrl = "";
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
    cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
    $("camera-video").srcObject=cameraStream;
    $("camera-video").hidden=false;
    $("camera-placeholder").classList.add("hidden");
    $("capture-card").disabled=false;
    $("recognition-status").textContent="Câmera ativa. Enquadre uma carta e capture.";
  }catch(err){showToast("Não foi possível abrir a câmera. Verifique a permissão.");$("recognition-status").textContent="Câmera indisponível: "+err.message}
}
function stopCamera(){if(cameraStream){cameraStream.getTracks().forEach(t=>t.stop());cameraStream=null}if($("camera-video")){$("camera-video").srcObject=null;$("camera-video").hidden=true;$("camera-placeholder").classList.remove("hidden");$("capture-card").disabled=true}}
$("start-camera").addEventListener("click",startCamera);
$("capture-card").addEventListener("click",()=>{
  const v=$("camera-video"),c=$("capture-canvas");
  if(!v.videoWidth){showToast("Aguarde a câmera iniciar.");return}
  c.width=v.videoWidth;c.height=v.videoHeight;c.getContext("2d").drawImage(v,0,0);
  capturedDataUrl=c.toDataURL("image/jpeg",.88);
  identifyImage(capturedDataUrl);
});
$("photo-upload").addEventListener("change",async e=>{
  const file=e.target.files?.[0];if(!file)return;
  const reader=new FileReader();reader.onload=()=>{capturedDataUrl=reader.result;identifyImage(capturedDataUrl)};reader.readAsDataURL(file);e.target.value="";
});

async function identifyImage(dataUrl){
  $("recognition-status").textContent="Lendo o texto da carta…";
  $("candidate-list").innerHTML=`<div class="recognition-empty"><span>◌</span><strong>Processando imagem</strong><p>O reconhecimento pode levar alguns segundos.</p></div>`;
  try{
    if(!window.Tesseract){
      await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js");
    }
    const result=await Tesseract.recognize(dataUrl,"por+eng",{logger:m=>{if(m.status==="recognizing text")$("recognition-status").textContent=`Lendo texto: ${Math.round((m.progress||0)*100)}%`}});
    const text=result.data.text||"";
    $("ocr-preview").textContent=text||"Nenhum texto reconhecido.";
    $("ocr-preview").classList.remove("hidden");
    $("recognition-status").textContent="Texto extraído. Procurando correspondências no catálogo…";
    await searchCandidates(text);
  }catch(err){
    $("recognition-status").textContent="Não foi possível concluir o reconhecimento. Você pode tentar outra foto com mais luz.";
    $("candidate-list").innerHTML=`<div class="recognition-empty"><strong>Falha no reconhecimento</strong><p>${escapeHtml(err.message||"Erro desconhecido")}</p></div>`;
  }
}
function loadScript(src){return new Promise((resolve,reject)=>{const s=document.createElement("script");s.src=src;s.onload=resolve;s.onerror=()=>reject(new Error("Falha ao carregar o mecanismo OCR"));document.head.appendChild(s)})}
function normalize(s){return (s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9\s-]/g," ").replace(/\s+/g," ").trim()}
async function searchCandidates(ocrText){
  const tokens=ocrText.split(/\r?\n/).map(x=>x.trim()).filter(x=>x.length>=3);
  const nameLine=tokens.sort((a,b)=>b.length-a.length).slice(0,5);
  let all=[];
  // TCGdex exposes a multilingual catalogue. Fetch once and keep a browser cache.
  const cacheKey="pokecolecao.tcgdex.cards.ptbr.v1";
  try{
    const cached=localStorage.getItem(cacheKey);
    if(cached){const parsed=JSON.parse(cached);if(Date.now()-parsed.time<7*864e5)all=parsed.cards}
  }catch{}
  if(!all.length){
    const response=await fetch(`${API}/cards`);
    if(!response.ok)throw new Error("Catálogo TCGdex indisponível.");
    all=await response.json();
    try{localStorage.setItem(cacheKey,JSON.stringify({time:Date.now(),cards:all}))}catch{}
  }
  const normalizedLines=nameLine.map(normalize);
  const ranked=all.map(card=>{
    const n=normalize(card.name);
    let score=0;
    for(const line of normalizedLines){
      if(line===n)score=Math.max(score,100);
      else if(line.includes(n)||n.includes(line))score=Math.max(score,Math.min(90,30+n.length));
      else{
        const words=n.split(" ").filter(w=>w.length>2);
        const hits=words.filter(w=>line.includes(w)).length;
        score=Math.max(score,words.length?hits/words.length*65:0);
      }
    }
    return {...card,score};
  }).filter(c=>c.score>=35).sort((a,b)=>b.score-a.score).slice(0,8);
  if(!ranked.length){
    $("recognition-status").textContent="Não encontramos uma correspondência segura.";
    $("candidate-list").innerHTML=`<div class="recognition-empty"><strong>Nenhuma correspondência provável</strong><p>Tente aproximar a câmera do nome da carta, melhorar a iluminação ou enviar uma foto mais nítida. A identificação automática ainda é experimental.</p></div>`;
    return;
  }
  $("recognition-status").textContent=`Encontramos ${ranked.length} possíveis correspondências. Confirme a impressão correta.`;
  const details=await Promise.all(ranked.slice(0,6).map(async brief=>{
    try{const r=await fetch(`${API}/cards/${encodeURIComponent(brief.id)}`);return r.ok?await r.json():brief}catch{return brief}
  }));
  $("candidate-list").innerHTML=details.map((c,i)=>`<div class="candidate"><img src="${escapeAttr((c.image||"")+"/high.webp")}" onerror="this.onerror=null;this.src='${escapeAttr((c.image||"")+".png")}'" alt=""><div class="candidate-info"><strong>${escapeHtml(c.name)}</strong><span>${escapeHtml(c.set?.name||"Coleção não informada")} · ${escapeHtml(c.localId||"")}</span><span>${escapeHtml(c.rarity||"Raridade não informada")}</span></div><button class="secondary-btn" data-candidate="${i}">Selecionar</button></div>`).join("");
  $("candidate-list").querySelectorAll("[data-candidate]").forEach(btn=>btn.addEventListener("click",()=>openAddDialog(details[Number(btn.dataset.candidate)])));
}
function openAddDialog(card){
  const image=(card.image||"")+"/high.webp";
  $("dialog-content").innerHTML=`<div class="dialog-card"><img src="${escapeAttr(image)}" onerror="this.onerror=null;this.src='${escapeAttr((card.image||"")+".png")}'" alt=""><div class="dialog-fields"><label>Nome<input id="edit-name" value="${escapeAttr(card.name||"")}"></label><label>Coleção<input id="edit-set" value="${escapeAttr(card.set?.name||"")}"></label><label>Número<input id="edit-number" value="${escapeAttr(card.localId||"")}"></label><label>Quantidade<input id="edit-qty" type="number" min="1" value="1"></label><label>Conservação<select id="edit-condition"><option>NM</option><option>LP</option><option>MP</option><option>HP</option><option>DM</option></select></label></div></div><div class="dialog-actions"><button class="secondary-btn" id="cancel-add">Cancelar</button><button class="primary-btn" id="confirm-add">Adicionar à coleção</button></div>`;
  $("card-dialog").showModal();
  $("cancel-add").onclick=()=>$("card-dialog").close();
  $("confirm-add").onclick=()=>{
    const id=card.id;
    const existing=collection.find(c=>c.id===id&&c.condition===$("edit-condition").value);
    if(existing)existing.quantity+=Math.max(1,Number($("edit-qty").value)||1);
    else collection.push({id,name:$("edit-name").value.trim(),setName:$("edit-set").value.trim(),localId:$("edit-number").value.trim(),image:card.image?card.image+"/high.webp":"",quantity:Math.max(1,Number($("edit-qty").value)||1),condition:$("edit-condition").value,addedAt:Date.now(),referencePrice:null});
    saveCollection();$("card-dialog").close();showToast("Carta adicionada à coleção.");navigate("collection");
  };
}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function escapeAttr(s){return escapeHtml(s)}
renderAll();
updateMypCounter();
mypTicker=setInterval(updateMypCounter,500);
if("serviceWorker" in navigator && location.protocol!=="file:"){window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}))}
