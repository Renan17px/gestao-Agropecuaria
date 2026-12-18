import type { Cidade } from "./tipos";

const API = "https://servicodados.ibge.gov.br/api/v1/localidades";

export interface Estado {
  sigla: string;
  nome: string;
}

type Linha = [codigo: number, nome: string, uf: string, lat: number, lon: number];

let base: Promise<Linha[]> | null = null;
/** Base local (código IBGE e coordenadas). Usada na distância e como reserva se a API do IBGE cair. */
export function baseLocal(): Promise<Linha[]> {
  base ??= fetch("/data/municipios.json").then((r) => r.json());
  return base;
}

const NOMES_UF: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais",
  PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.json() as Promise<T>;
}

let estadosCache: Promise<Estado[]> | null = null;
export function estados(): Promise<Estado[]> {
  estadosCache ??= json<{ sigla: string; nome: string }[]>(`${API}/estados?orderBy=nome`)
    .then((l) => l.map((e) => ({ sigla: e.sigla, nome: e.nome })))
    .catch(() => Object.entries(NOMES_UF).map(([sigla, nome]) => ({ sigla, nome })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
  return estadosCache;
}

const cache = new Map<string, Promise<Cidade[]>>();
/** Cidades de um estado pela API do IBGE; sem estado, as do país todo. */
export function cidades(uf: string | null): Promise<Cidade[]> {
  const k = uf ?? "*";
  let p = cache.get(k);
  if (!p) {
    const pedido: Promise<Cidade[]> = uf
      ? json<{ id: number; nome: string }[]>(`${API}/estados/${uf}/municipios?orderBy=nome`).then((l) => l.map((m) => ({ codigo: m.id, nome: m.nome, uf })))
      : json<Record<string, string | number>[]>(`${API}/municipios?view=nivelado`).then((l) =>
          l.map((m) => ({ codigo: Number(m["municipio-id"]), nome: String(m["municipio-nome"]), uf: String(m["UF-sigla"]) })),
        );
    p = pedido
      .catch(async () => (await baseLocal()).filter((m) => !uf || m[2] === uf).map(([codigo, nome, u]) => ({ codigo, nome, uf: u })))
      .then((l) => l.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
    cache.set(k, p);
  }
  return p;
}

export const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export const nomeCidade = (c: Cidade | null | undefined) => (c ? `${c.nome} (${c.uf})` : "");

export interface Distancia {
  km: number;
  fonte: "rota" | "estimada";
}

function linhaReta(a: [number, number], b: [number, number]) {
  const rad = (g: number) => (g * Math.PI) / 180;
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Distância pela estrada (OSRM). Se o serviço não responder, estima pela linha reta com 30% a mais. */
export async function distancia(origem: Cidade, destino: Cidade): Promise<Distancia | null> {
  const b = await baseLocal();
  const o = b.find((m) => m[0] === origem.codigo);
  const d = b.find((m) => m[0] === destino.codigo);
  if (!o || !d) return null;
  if (o[0] === d[0]) return { km: 0, fonte: "rota" };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${o[4]},${o[3]};${d[4]},${d[3]}?overview=false`, { signal: ctrl.signal });
    clearTimeout(t);
    const j = await r.json();
    if (j.code === "Ok" && j.routes?.[0]) return { km: Math.round(j.routes[0].distance / 1000), fonte: "rota" };
  } catch {
    /* usa a estimativa */
  }
  return { km: Math.round(linhaReta([o[3], o[4]], [d[3], d[4]]) * 1.3), fonte: "estimada" };
}
