// Cotação da arroba do boi para a tela inicial.
//
// Lê as tabelas públicas do Notícias Agrícolas:
//  - mercado físico por praça (Scot Consultoria), para mostrar a praça da fazenda;
//  - Indicador do Boi Gordo Cepea/Esalq (B3), como referência de São Paulo.
// Guarda o resultado em memória por 1 hora, para não bater no site a cada visita.
// Qualquer usuário logado pode chamar (o gateway confere o JWT); não lê nem grava o banco.
import { lerIndicador, lerPracas, type CotacaoIndicador, type CotacaoPracas } from "../_shared/cotacoes.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const BASE = "https://www.noticiasagricolas.com.br/cotacoes/boi-gordo";
export const URL_PRACAS = `${BASE}/boi-gordo-scot-consultoria`;
export const URL_INDICADOR = `${BASE}/boi-gordo-indicador-esalq-bmf`;
const VALIDADE_MS = 60 * 60 * 1000;

interface Resposta {
  pracas: CotacaoPracas | null;
  indicador: CotacaoIndicador | null;
  erro_pracas?: string;
  erro_indicador?: string;
  fonte_pracas: string;
  fonte_indicador: string;
  buscado_em: string;
}

let cache: { em: number; r: Resposta } | null = null;

async function pagina(url: string): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; KN3-cotacoes/1.0)", Accept: "text/html" },
    });
    if (!res.ok) throw new Error(`o site respondeu ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

async function buscar(): Promise<Resposta> {
  const [p, i] = await Promise.allSettled([pagina(URL_PRACAS).then(lerPracas), pagina(URL_INDICADOR).then(lerIndicador)]);
  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
  return {
    pracas: p.status === "fulfilled" ? p.value : null,
    indicador: i.status === "fulfilled" ? i.value : null,
    ...(p.status === "rejected" ? { erro_pracas: msg(p.reason) } : {}),
    ...(i.status === "rejected" ? { erro_indicador: msg(i.reason) } : {}),
    fonte_pracas: URL_PRACAS,
    fonte_indicador: URL_INDICADOR,
    buscado_em: new Date().toISOString(),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const agora = Date.now();
  if (!cache || agora - cache.em > VALIDADE_MS) {
    const r = await buscar();
    if (r.pracas || r.indicador) cache = { em: agora, r };
    else if (cache) {
      // Fonte fora do ar: devolve a última leitura boa, avisando.
      return new Response(JSON.stringify({ ...cache.r, erro_pracas: r.erro_pracas, erro_indicador: r.erro_indicador }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    } else {
      console.error("cotacao-arroba: sem dados", r.erro_pracas, r.erro_indicador);
      return new Response(JSON.stringify(r), { status: 502, headers: { ...cors, "Content-Type": "application/json" } });
    }
  }
  return new Response(JSON.stringify(cache.r), {
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "private, max-age=900" },
  });
});
