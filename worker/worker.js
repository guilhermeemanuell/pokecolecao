// PokéColeção v11 — proxy Cloudflare Workers (plano gratuito, SEM token)
// ---------------------------------------------------------------------------
// Para que serve: o navegador do PWA não pode chamar o MYP Cards direto
// (CORS + Cloudflare, HTTP 403). Este Worker faz a chamada servidor-para-
// servidor, onde não existe CORS, e devolve o JSON já com CORS liberado
// para o PWA. O preço passa a ser AO VIVO na hora do scan.
// Sem token: a API do MYP é pública e o limite gratuito continua 10
// requisições por minuto — agora contado pelo IP do Worker, não pelo
// celular. Por isso o Worker guarda cada nome em cache por 5 minutos:
// escanear a mesma carta de novo não gasta uma nova consulta.
// NENHUM token aparece aqui: não há segredo para vazar. Se um dia você
// quiser o limite de 60/min, o token vai como variável do Worker
// (Settings → Variables), nunca neste arquivo.
//
// Como publicar (sem instalar nada, pelo painel da Cloudflare):
//   1. https://dash.cloudflare.com → Workers & Pages → Create →
//      Create Worker → dê um nome (ex.: pokecolecao-precos) → Deploy.
//   2. Edit code → apague o código de exemplo → cole TODO este arquivo
//      → Deploy.
//   3. Copie a URL do Worker, ex.: https://pokecolecao-precos.seu-nome.workers.dev
//   4. No PWA, abra Scanner e cole essa URL no campo "Proxy Cloudflare
//      (preço ao vivo)" → Salvar. Pronto: o botão "Buscar cotação" passa
//      a usar o proxy. O GitHub Actions continua como reserva.
// Alternativa com terminal: `npx wrangler deploy` usando o wrangler.toml
// que acompanha esta versão (mesmo código, mesmo arquivo).
//
// Teste rápido no navegador (depois do Deploy):
//   https://SEU-WORKER.workers.dev/?nome=Pikachu
//   Deve devolver JSON do MYP ou {"error":"...","status":403} se o
//   Cloudflare do MYP bloquear também o Worker. Nesse caso o PWA mostra
//   o erro e continua com o GitHub Actions / preço manual — nenhum preço
//   é inventado.

const MYP_API = "https://mypcards.com/api/v1";
const CACHE_SECONDS = 300; // 5 minutos por nome

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders, ...extraHeaders },
  });
}

export default {
  async fetch(request) {
    // Preflight do navegador (o PWA faz GET simples, mas o OPTIONS deixa
    // o endpoint robusto para qualquer cliente).
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== "GET") {
      return json({ error: "Use GET ?nome=NomeDaCarta" }, 405);
    }

    const url = new URL(request.url);
    // Aceita ?nome=Pikachu e também /pokemon/carta/Pikachu (mesmo caminho
    // da API do MYP), para o PWA não precisar mudar de formato.
    const nome = (url.searchParams.get("nome") || "").trim()
      || decodeURIComponent(url.pathname.replace(/^\/pokemon\/carta\//, "").replace(/^\//, "")).trim();
    if (!nome || nome === "pokemon" || nome.startsWith("pokemon/carta")) {
      return json({ error: "Informe o nome da carta: ?nome=Pikachu" }, 400);
    }

    // Cache por nome normalizado: mesma carta em 5 min não bate no MYP.
    const cacheKey = new Request(`https://proxy.local/preco?nome=${encodeURIComponent(nome.toLowerCase())}`, request);
    const cache = caches.default;
    const cached = await cache.match(cacheKey);
    if (cached) return cached;

    let myp;
    try {
      myp = await fetch(`${MYP_API}/pokemon/carta/${encodeURIComponent(nome)}`, {
        headers: {
          Accept: "application/json",
          "Accept-Language": "pt-BR",
          // Sem X-Api-Token de propósito: plano gratuito, sem segredo.
          "User-Agent": "Pokecolecao/11 (Cloudflare Workers proxy, sem token)",
        },
      });
    } catch (err) {
      return json({ error: `Falha de rede ao chamar o MYP Cards: ${err.message}` }, 502);
    }

    if (myp.status === 404) {
      // 404 do MYP = nome sem resultado. Devolve lista vazia no mesmo
      // formato que o PWA já entende, para não virar erro na tela.
      return json([]);
    }
    if (!myp.ok) {
      // Repassa o status real (403 do Cloudflare, 429 de limite etc.)
      // para o PWA distinguir o motivo — sem inventar preço.
      return json(
        { error: `MYP Cards respondeu HTTP ${myp.status}`, status: myp.status },
        myp.status,
      );
    }

    const data = await myp.json();
    const response = json(data, 200, { "Cache-Control": `public, max-age=${CACHE_SECONDS}` });
    // Só grava no cache respostas válidas (200).
    try { await cache.put(cacheKey, response.clone()); } catch { /* cache opcional */ }
    return response;
  },
};
