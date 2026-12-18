// Arroba do boi da região da fazenda, para a tela inicial.
//
// Fonte: Conab, pesquisa semanal de preços recebidos pelo produtor (boi gordo, por UF;
// dado público). A tabela public.arroba_conab guarda as semanas e é renovada daqui
// a cada 12 horas. A fazenda é localizada pelo município/UF de Configurações (IBGE):
// usa a UF da fazenda se a Conab pesquisa nela; senão, a UF pesquisada mais próxima.
//
// POST { farm_id }  (qualquer membro da fazenda)
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { distanciaKm, KG_CARCACA_POR_ARROBA, lerLinhaBoi, normalizar, URL_CONAB_UF, type SemanaUF } from "../_shared/conab.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const RENOVAR_MS = 12 * 60 * 60 * 1000;
const IBGE = "https://servicodados.ibge.gov.br/api";

function admin(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
}

async function fetchTempo(url: string, ms = 60000): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "KN3-Agropecuaria/1.0" } });
    if (!res.ok) throw new Error(`${new URL(url).host} respondeu ${res.status}`);
    return res;
  } finally {
    clearTimeout(t);
  }
}

/** Baixa o arquivo da Conab (≈17 MB) lendo em fluxo e guarda só as linhas do boi gordo. */
async function renovarConab(db: SupabaseClient): Promise<void> {
  const res = await fetchTempo(URL_CONAB_UF, 90000);
  const linhas: SemanaUF[] = [];
  let resto = "";
  const dec = new TextDecoder("windows-1252");
  const reader = res.body!.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    resto += done ? dec.decode() : dec.decode(value, { stream: true });
    const partes = resto.split("\n");
    resto = done ? "" : partes.pop()!;
    for (const l of partes) {
      const r = lerLinhaBoi(l);
      if (r) linhas.push(r);
    }
    if (done) break;
  }
  if (!linhas.length) throw new Error("arquivo da Conab sem linhas do boi gordo");
  const agora = new Date().toISOString();
  const { error } = await db.from("arroba_conab").upsert(linhas.map((l) => ({ ...l, atualizado_em: agora })), { onConflict: "uf,semana_inicio" });
  if (error) throw error;
}

const centroides = new Map<string, { lat: number; lon: number } | null>();
async function centroide(nivel: "estados" | "municipios", id: string | number) {
  const k = `${nivel}/${id}`;
  if (centroides.has(k)) return centroides.get(k)!;
  const r = await (await fetchTempo(`${IBGE}/v3/malhas/${nivel}/${id}/metadados`, 15000)).json();
  const c = r?.[0]?.centroide;
  const v = c ? { lat: Number(c.latitude), lon: Number(c.longitude) } : null;
  centroides.set(k, v);
  return v;
}

const municipios = new Map<string, Array<{ id: number; nome: string }>>();
/** Centro do município da fazenda (IBGE); sem município, o centro do estado. */
async function localFazenda(cidade: string | null, uf: string) {
  if (cidade) {
    if (!municipios.has(uf)) {
      const r = await (await fetchTempo(`${IBGE}/v1/localidades/estados/${uf}/municipios`, 15000)).json();
      municipios.set(uf, (r as Array<{ id: number; nome: string }>).map((m) => ({ id: m.id, nome: normalizar(m.nome) })));
    }
    const m = municipios.get(uf)!.find((x) => x.nome === normalizar(cidade));
    if (m) return await centroide("municipios", m.id);
  }
  return await centroide("estados", uf);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { farm_id } = await req.json().catch(() => ({}));
    if (typeof farm_id !== "string" || !/^[0-9a-f-]{36}$/i.test(farm_id)) throw new HttpError(400, "Fazenda inválida.");
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const db = admin();
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) throw new HttpError(401, "Entre de novo para continuar.");
    const { data: farm } = await db
      .from("farms")
      .select("city, state, farm_members!inner(user_id)")
      .eq("id", farm_id)
      .eq("farm_members.user_id", u.user.id)
      .maybeSingle();
    if (!farm) throw new HttpError(403, "Você não é membro desta fazenda.");

    // Renova a cópia da Conab se estiver velha. Se a Conab cair, segue com o que tem.
    const { data: ult } = await db.from("arroba_conab").select("atualizado_em").order("atualizado_em", { ascending: false }).limit(1).maybeSingle();
    let aviso: string | null = null;
    if (!ult || Date.now() - new Date(ult.atualizado_em).getTime() > RENOVAR_MS) {
      try {
        await renovarConab(db);
      } catch (e) {
        console.error("conab", e);
        aviso = "A Conab não respondeu agora; mostrando a última leitura.";
      }
    }

    const { data: semanas, error } = await db.from("arroba_conab").select("uf, semana_inicio, semana_fim, valor_kg").order("semana_inicio", { ascending: false }).limit(2000);
    if (error) throw error;
    if (!semanas?.length) throw new HttpError(502, "A Conab não respondeu agora. Tente mais tarde.");
    const ufsComDado = [...new Set(semanas.map((s) => s.uf as string))];

    const ufFazenda = (farm.state as string | null)?.toUpperCase() ?? null;
    if (!ufFazenda) {
      return json({ precisa_local: true, ufs: ufsComDado });
    }

    // UF da cotação: a da fazenda, ou a pesquisada mais próxima do município da fazenda.
    let uf = ufFazenda;
    let distancia_km: number | null = null;
    if (!ufsComDado.includes(ufFazenda)) {
      const local = await localFazenda(farm.city as string | null, ufFazenda);
      if (!local) throw new HttpError(400, "Não achei a localização da fazenda. Confira município e estado em Configurações.");
      let melhor: { uf: string; d: number } | null = null;
      for (const x of ufsComDado) {
        const c = await centroide("estados", x);
        if (!c) continue;
        const d = distanciaKm(local, c);
        if (!melhor || d < melhor.d) melhor = { uf: x, d };
      }
      if (!melhor) throw new HttpError(502, "Não deu para achar o estado mais próximo agora.");
      uf = melhor.uf;
      distancia_km = Math.round(melhor.d);
    }

    const daUf = semanas.filter((s) => s.uf === uf).slice(0, 8).map((s) => ({
      inicio: s.semana_inicio,
      fim: s.semana_fim,
      valor_kg: Number(s.valor_kg),
      valor_arroba: Math.round(Number(s.valor_kg) * KG_CARCACA_POR_ARROBA * 100) / 100,
    }));
    return json({ uf, uf_fazenda: ufFazenda, distancia_km, semanas: daUf, ufs: ufsComDado, aviso, fonte: URL_CONAB_UF });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Não deu para buscar a cotação agora." }, 500);
  }
});
