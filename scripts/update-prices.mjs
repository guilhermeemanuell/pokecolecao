// PokéColeção — robô de preços (GitHub Actions)
// Lê collection.json, consulta o MYP Cards e grava prices.json.
// Node puro, sem dependências (fetch nativo do Node 20+).
// O token (MYP_API_TOKEN) é opcional e NUNCA é gravado em arquivo nem no log.
// Sem token: no máximo 10 requisições por minuto. Com token: até 60/min.
// Cartas com preço digitado à mão (manualPrice no collection.json, ou
// priceSource "Manual" no arquivo de sincronização) são consultadas primeiro,
// todo dia; o app (reconcileManualPrices) troca o valor manual pela cotação
// do catálogo assim que ela aparecer em prices.json.
// Em caso de 403/429/erro de rede, o preço anterior (se houver) é mantido
// e o robô continua com as próximas cartas. Preço nunca é inventado.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COLLECTION_PATH = path.join(__dirname, "..", "data", "collection.json");
const PRICES_PATH = path.join(__dirname, "..", "data", "prices.json");
// Opcional: arquivo de sincronização do app, se estiver neste repositório.
// Assim as cartas novas (e seus preços manuais) entram no robô sem exportar
// o collection.json à mão. Se o arquivo não existir, é ignorado.
const SYNC_PATH = path.join(__dirname, "..", process.env.SYNC_FILE || "pokecolecao-sync.json");
const MYP_API = "https://mypcards.com/api/v1";
const TOKEN = (process.env.MYP_API_TOKEN || "").trim();
const HAS_TOKEN = TOKEN.length > 0;
// Espera entre chamadas para respeitar o limite: 10/min sem token (6,5s),
// 60/min com token (1,1s).
const DELAY_MS = HAS_TOKEN ? 1100 : 6500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log(new Date().toISOString(), ...args);

// --- Normalização / matching (mesma lógica do app.js) ---
function normalize(s) {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const stripZeros = (v) => String(v ?? "").trim().replace(/^0+(?=\d)/, "");
const escRe = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function mypField(p, ...keys) {
  for (const k of keys) if (p[k] != null && p[k] !== "") return p[k];
  return null;
}
function mypNormalizeProduct(p) {
  const codeText = [p.card_code, p.code, p.number, p.numero, p.card_number, p.collector_number]
    .filter((v) => v != null && v !== "")
    .join(" ");
  return {
    raw: p,
    names: [p.name_pt, p.name_en, p.name, p.nome].filter(Boolean).map(normalize),
    title: mypField(p, "name_pt", "name_en", "name", "nome") || "",
    edition: mypField(p, "edition_pt", "edition_en", "edition_name", "edition", "edition_code") || "Edição não informada",
    code: String(mypField(p, "card_code", "code", "number", "numero", "card_number") || ""),
    codeText: codeText.toLowerCase().replace(/\s/g, ""),
    min: mypField(p, "min_price", "lowest_price", "preco_minimo"),
    avg: mypField(p, "avg_price", "average_price", "preco_medio"),
  };
}
function mypNumberScore(np, num, total) {
  if (!num) return 0;
  const n = escRe(stripZeros(num));
  if (total) {
    const t = escRe(stripZeros(total));
    if (new RegExp(`(^|[^0-9])0*${n}/0*${t}([^0-9]|$)`).test(np.codeText)) return 2;
  }
  if (new RegExp(`(^|[^0-9a-z])0*${n}(/\\d+)?([^0-9]|$)`).test(np.codeText)) return 1;
  return 0;
}
function mypNameMatches(np, name) {
  const q = normalize(name);
  if (!q) return false;
  return np.names.some((n) => n === q || ` ${n} `.includes(` ${q} `) || ` ${q} `.includes(` ${n} `));
}
function extractMypProducts(data) {
  const list = Array.isArray(data)
    ? data
    : data?.cards || data?.results || data?.data || data?.products || data?.items || [];
  return Array.isArray(list) ? list : [];
}
function toPrice(v) {
  if (v == null || v === "") return null; // Number(null) === 0: sem estoque não é preço zero
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

async function fetchMypByName(name) {
  const headers = {
    Accept: "application/json",
    "Accept-Language": "pt-BR",
    "User-Agent": "Pokecolecao/59 (GitHub Actions price updater)",
  };
  if (HAS_TOKEN) headers["X-Api-Token"] = TOKEN;
  const response = await fetch(`${MYP_API}/pokemon/carta/${encodeURIComponent(name)}`, { headers });
  if (response.status === 404) return [];
  if (!response.ok) {
    const err = new Error(`MYP Cards respondeu HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }
  return extractMypProducts(await response.json()).map(mypNormalizeProduct);
}

function pickBestProduct(products, name, localId) {
  const named = products.filter((p) => mypNameMatches(p, name));
  // Sem o usuário para escolher, não dá para pegar uma impressão qualquer:
  // sem nome compatível, não há preço confiável.
  if (!named.length) return null;
  const qn = normalize(name);
  const scored = named
    .map((p) => ({
      p,
      score: mypNumberScore(p, localId, ""),
      exact: p.names.includes(qn) ? 1 : 0,
    }))
    .sort((x, y) => y.score - x.score || y.exact - x.exact);
  const withNumber = scored.filter((x) => x.score > 0);
  // Prefere impressão com o número certo; senão, a de nome exato que tenha preço.
  const pool = withNumber.length ? withNumber : scored.filter((x) => x.exact === 1);
  if (!pool.length) return null;
  const priced = pool.filter((x) => x.p.min != null || x.p.avg != null);
  return (priced.length ? priced[0] : pool[0]).p;
}

async function main() {
  log(`Iniciando atualização de preços. Token MYP: ${HAS_TOKEN ? "sim (limite até 60/min)" : "não (limite 10/min)"}.`);

  let collection;
  try {
    collection = JSON.parse(await readFile(COLLECTION_PATH, "utf8"));
  } catch (err) {
    console.error(`ERRO: não foi possível ler collection.json: ${err.message}`);
    console.error("Coloque o collection.json exportado pelo PWA na pasta data/ do repositório.");
    process.exit(1);
  }
  if (!Array.isArray(collection) || !collection.length) {
    console.error("ERRO: collection.json está vazio ou não é uma lista de cartas.");
    process.exit(1);
  }

  // Junta o arquivo de sincronização do app (opcional) ao collection.json.
  try {
    const sync = JSON.parse(await readFile(SYNC_PATH, "utf8"));
    const extra = Array.isArray(sync?.collection) ? sync.collection : [];
    for (const c of extra) {
      const n = Number(c.referencePrice);
      collection.push({
        id: c.id, name: c.name, localId: c.localId, setName: c.setName, setTotal: c.setTotal, lang: c.lang,
        manualPrice: c.priceSource === "Manual" && c.referencePrice != null && c.referencePrice !== "" && Number.isFinite(n) ? n : null,
      });
    }
    log(`${path.basename(SYNC_PATH)}: ${extra.length} item(ns) somados à lista.`);
  } catch {
    log(`Sem ${path.basename(SYNC_PATH)} neste repositório — usando só o collection.json.`);
  }

  // Deduplica por nome + número normalizado. Se algum duplicado tem preço
  // manual, o preço manual é preservado na carta única.
  const seen = new Map();
  const unique = [];
  for (const c of collection) {
    const key = `${normalize(c.name || "")}|${stripZeros(c.localId || "")}`;
    if (!key || key === "|") continue;
    const manual = Number.isFinite(Number(c.manualPrice)) && c.manualPrice != null ? Number(c.manualPrice) : null;
    if (seen.has(key)) {
      const first = seen.get(key);
      if (first.manualPrice == null && manual != null) first.manualPrice = manual;
      continue;
    }
    const entry = { ...c, manualPrice: manual };
    seen.set(key, entry);
    unique.push(entry);
  }
  // Cartas com preço manual são conferidas primeiro (garante a checagem diária
  // mesmo que o robô seja interrompido por limite de requisições).
  unique.sort((a, b) => (b.manualPrice != null) - (a.manualPrice != null));
  const manualCount = unique.filter((c) => c.manualPrice != null).length;
  log(`${collection.length} item(ns), ${unique.length} carta(s) única(s) para cotar, ${manualCount} com preço manual a conferir.`);

  // Preços anteriores, para manter em caso de erro (403/429/rede).
  let prevByKey = new Map();
  try {
    const prev = JSON.parse(await readFile(PRICES_PATH, "utf8"));
    for (const p of prev?.prices || []) {
      prevByKey.set(`${normalize(p.name || "")}|${stripZeros(p.localId || "")}`, p);
      if (p.id) prevByKey.set(`id:${p.id}`, p);
    }
    log(`prices.json anterior carregado com ${prev?.prices?.length || 0} preço(s) — será mantido onde a consulta falhar.`);
  } catch {
    log("Sem prices.json anterior — cartas com falha ficarão sem preço (null), sem inventar valores.");
  }

  const checkedAt = new Date().toISOString();
  const prices = [];
  let withPrice = 0;
  let errors = 0;
  for (let i = 0; i < unique.length; i++) {
    const card = unique[i];
    const name = String(card.name || "").trim();
    const localId = String(card.localId || "").trim();
    const key = `${normalize(name)}|${stripZeros(localId)}`;
    if (i > 0) await sleep(DELAY_MS);
    try {
      let products = await fetchMypByName(name);
      // Nome completo sem resultado: tenta só a primeira palavra (ex.: "Pikachu ex" -> "Pikachu").
      if (!products.length && name.includes(" ")) {
        await sleep(DELAY_MS);
        products = await fetchMypByName(name.split(" ")[0]);
      }
      const best = pickBestProduct(products, name, localId);
      if (best) {
        const min = toPrice(best.min);
        const avg = toPrice(best.avg);
        prices.push({
          id: card.id || null,
          name,
          localId,
          setName: card.setName || "",
          min_price: min,
          avg_price: avg,
          myp_internal_code: best.raw.internal_code ?? null,
          myp_card_code: best.raw.card_code ?? null,
          myp_edition_code: best.raw.edition_code ?? null,
          // v59: nome em inglês do MYP — o app usa para buscar a imagem no
          // catálogo quando o nome em português difere do inglês.
          name_en: best.raw.name_en ?? null,
          edition: best.edition,
          checkedAt,
        });
        if (min != null || avg != null) withPrice++;
        log(`OK ${name} (nº ${localId || "—"}): menor=${min ?? "—"} média=${avg ?? "—"} [${best.edition}]`);
      } else {
        prices.push({
          id: card.id || null,
          name,
          localId,
          setName: card.setName || "",
          min_price: null,
          avg_price: null,
          myp_internal_code: null,
          myp_card_code: null,
          myp_edition_code: null,
          edition: null,
          checkedAt,
        });
        log(`SEM PREÇO ${name} (nº ${localId || "—"}): MYP não retornou impressão compatível.`);
      }
    } catch (err) {
      errors++;
      const prev = prevByKey.get(key) || (card.id ? prevByKey.get(`id:${card.id}`) : null);
      if (prev) {
        prices.push(prev);
        log(`ERRO ${name} (nº ${localId || "—"}): ${err.message}. Mantido o preço anterior (${prev.min_price ?? prev.avg_price ?? "sem valor"}).`);
      } else {
        prices.push({
          id: card.id || null,
          name,
          localId,
          setName: card.setName || "",
          min_price: null,
          avg_price: null,
          myp_internal_code: null,
          myp_card_code: null,
          myp_edition_code: null,
          edition: null,
          checkedAt,
        });
        log(`ERRO ${name} (nº ${localId || "—"}): ${err.message}. Sem preço anterior; registrado sem preço.`);
      }
      // Em 429, espera uma janela inteira antes da próxima carta.
      if (err.status === 429) {
        log("Limite 429 atingido — aguardando 60s antes de continuar.");
        await sleep(60_000);
      }
    }
  }

  const out = {
    updatedAt: new Date().toISOString(),
    source: "MYP Cards",
    note: "Preços de cartas avulsas não graduadas (menor preço e média anunciados), em BRL. Valores podem não refletir a condição específica da carta física.",
    prices,
  };
  await writeFile(PRICES_PATH, JSON.stringify(out, null, 2) + "\n", "utf8");
  const finalWithPrice = prices.filter((p) => p.min_price != null || p.avg_price != null).length;
  log(`prices.json gravado: ${prices.length} carta(s), ${finalWithPrice} com preço (incluindo preços anteriores mantidos após erro), ${prices.length - finalWithPrice} sem preço, ${errors} erro(s).`);
}

main().catch((err) => {
  console.error("ERRO FATAL:", err);
  process.exit(1);
});
