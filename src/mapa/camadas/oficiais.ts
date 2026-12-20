/**
 * Camadas de órgãos oficiais: CAR (SICAR), embargos do IBAMA e uso do solo do MapBiomas.
 *
 * CAR e IBAMA são servidores GeoServer do governo que não liberam o navegador (CORS):
 * passam pelo Worker do site em /camadas/... (veja worker/index.ts), que só fala com os
 * endereços desta lista. O MapBiomas libera o navegador e é chamado direto.
 * Tudo funciona para qualquer fazenda: o estado (UF) sai da posição dos Pastos.
 */

import { safeProperties, type OfficialSource } from "./oficiaisProxy";
export { OFFICIAL_SOURCES, UFS, safeProperties, tileBbox3857, upstreamInfoUrl, upstreamTileUrl, type OfficialSource } from "./oficiaisProxy";

// ---------- no navegador ----------

/** Tiles pelo Worker do site. */
export function proxyTiles(src: OfficialSource, uf: string | null): string {
  return `/camadas/tile/${src}/{z}/{x}/{y}.png${uf ? `?uf=${uf}` : ""}`;
}

export interface OfficialFeature {
  src: OfficialSource;
  props: Record<string, string>;
}

/** O que o CAR e o IBAMA têm no ponto. */
export async function officialInfo(srcs: OfficialSource[], lon: number, lat: number, uf: string | null, signal?: AbortSignal): Promise<{ features: OfficialFeature[]; failed: OfficialSource[] }> {
  const features: OfficialFeature[] = [];
  const failed: OfficialSource[] = [];
  await Promise.all(
    srcs.map(async (src) => {
      try {
        const q = new URLSearchParams({ lon: lon.toFixed(6), lat: lat.toFixed(6) });
        if (uf) q.set("uf", uf);
        const r = await fetch(`/camadas/info/${src}?${q}`, { signal });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { features?: Array<{ properties?: Record<string, unknown> }> };
        for (const f of j.features ?? []) features.push({ src, props: safeProperties(f.properties ?? {}) });
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        failed.push(src);
      }
    }),
  );
  return { features, failed };
}

/** Estado (UF) do ponto: o da sede de município mais perto (lista do IBGE já usada no frete). */
let municipios: Promise<Array<[number, string, string, number, number]>> | null = null;
export async function ufAt(lon: number, lat: number): Promise<string | null> {
  municipios ??= fetch("/data/municipios.json").then((r) => r.json());
  const list = await municipios;
  let best: string | null = null;
  let bd = Infinity;
  const k = Math.cos((lat * Math.PI) / 180);
  for (const [, , uf, la, lo] of list) {
    const d = (la - lat) ** 2 + ((lo - lon) * k) ** 2;
    if (d < bd) {
      bd = d;
      best = uf;
    }
  }
  return best?.toLowerCase() ?? null;
}

// ---------- MapBiomas ----------

/** Classes da Coleção (folhas da legenda oficial, com as cores oficiais). */
export const MAPBIOMAS_CLASSES: Array<[number, string, string]> = [
  [3, "Formação Florestal", "#1f8d49"], [6, "Floresta Alagável", "#007785"], [4, "Formação Savânica", "#7dc975"],
  [7, "Savana Alagada", "#228c70"], [5, "Mangue", "#04381d"], [49, "Restinga Arbórea", "#02d659"],
  [12, "Formação Campestre", "#d6bc74"], [77, "Formação Herbáceo Arbustiva", "#86b074"], [11, "Campo Alagado e Área Pantanosa", "#519799"],
  [84, "Marisma", "#81dbbf"], [50, "Restinga Herbácea ou Arbustiva", "#ffaa5f"], [32, "Apicum", "#fc8114"],
  [29, "Afloramento Rochoso", "#ad5100"], [15, "Pastagem", "#edde8e"], [39, "Soja", "#f5b3c8"], [20, "Cana", "#db7093"],
  [40, "Arroz", "#c71585"], [62, "Algodão", "#ff69b4"], [41, "Outras Lavouras Temporárias", "#f54ca9"], [46, "Café", "#d68fe2"],
  [47, "Citrus", "#9932cc"], [35, "Dendê", "#9065d0"], [48, "Outras Lavouras Perenes", "#e6ccff"], [9, "Silvicultura", "#7a5900"],
  [21, "Mosaico de Usos", "#ffefc3"], [23, "Praia, Duna e Areal", "#ffa07a"], [24, "Área Urbanizada", "#d4271e"], [30, "Mineração", "#9c0027"],
  [75, "Usina Fotovoltaica", "#757272"], [91, "Parque Eólico", "#403d3e"], [25, "Outras Áreas não Vegetadas", "#db4d4f"],
  [33, "Rio, Lago e Oceano", "#2532e4"], [31, "Aquicultura", "#091077"],
];
/** Legenda curta mostrada no painel. */
export const MAPBIOMAS_LEGENDA: Array<[string, string]> = [
  ["Mata (floresta)", "#1f8d49"], ["Cerrado (savana)", "#7dc975"], ["Campo nativo", "#d6bc74"], ["Pastagem", "#edde8e"],
  ["Lavoura", "#f5b3c8"], ["Mosaico de usos", "#ffefc3"], ["Silvicultura", "#7a5900"], ["Água", "#2532e4"],
];
export const MAPBIOMAS_ANO = 2024;
const MAPBIOMAS_API = import.meta.env.VITE_MAPBIOMAS_API || "https://prd.plataforma.mapbiomas.org/api/v1/brazil";

export function mapbiomasRequestUrl(ano: number): string {
  const q = [`subthemeKey=coverage_coverage-30m-droufo`, `legendKey=coverage-bypu14`, `year=${ano}`, ...MAPBIOMAS_CLASSES.map(([v]) => `pixelValue=${v}`), `tenantId=mapbiomas`];
  return `${MAPBIOMAS_API}/maps/map?${q.join("&")}`;
}

/** Endereço dos tiles do mapa do ano (vale algumas horas). */
export async function mapbiomasTiles(ano: number, signal?: AbortSignal): Promise<string> {
  const r = await fetch(mapbiomasRequestUrl(ano), { signal });
  if (!r.ok) throw new Error(`MapBiomas: ${r.status}`);
  const j = (await r.json()) as { url?: string };
  if (!j.url || !j.url.startsWith("https://") || !j.url.includes("{z}")) throw new Error("MapBiomas: resposta sem mosaicos");
  return j.url;
}

export const MAPBIOMAS_ATTRIBUTION =
  'Uso do solo: <a href="https://brasil.mapbiomas.org" target="_blank" rel="noopener">MapBiomas</a> Coleção 10 (CC BY-SA 4.0)';
export const CAR_ATTRIBUTION = 'CAR: <a href="https://www.car.gov.br" target="_blank" rel="noopener">SICAR/SFB</a> (autodeclarado)';
export const IBAMA_ATTRIBUTION = 'Embargos: <a href="https://servicos.ibama.gov.br/ctf/publico/areasembargadas/ConsultaPublicaAreasEmbargadas.php" target="_blank" rel="noopener">IBAMA</a>';

/** Nome legível dos campos que o CAR devolve. */
export const FIELD_LABEL: Record<string, string> = {
  cod_imovel: "Código do CAR",
  status_imovel: "Situação",
  area: "Área declarada (ha)",
  condicao: "Condição",
  municipio: "Município",
  m_fiscal: "Módulos fiscais",
  tipo_imovel: "Tipo",
};
