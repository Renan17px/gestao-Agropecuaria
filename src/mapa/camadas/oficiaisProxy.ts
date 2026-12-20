/**
 * Regras do proxy das camadas oficiais (usado pelo Worker do site e pelos testes).
 * Sem nada de navegador nem de Vite aqui: o Worker importa este arquivo.
 */

export type OfficialSource = "car" | "embargo";

export const UFS = ["ac", "al", "am", "ap", "ba", "ce", "df", "es", "go", "ma", "mg", "ms", "mt", "pa", "pb", "pe", "pi", "pr", "rj", "rn", "ro", "rr", "rs", "sc", "se", "sp", "to"] as const;

interface SourceDef {
  /** Endereço OWS (WMS e WFS) do GeoServer. */
  ows: string;
  layer(uf: string): string;
  /** O CAR é uma camada por estado. */
  needsUf: boolean;
  /** Campos devolvidos no clique (nunca nome nem CPF/CNPJ). */
  fields: string[];
}

export const OFFICIAL_SOURCES: Record<OfficialSource, SourceDef> = {
  // SICAR: verificado por terceiros em 23/08/2026 (27 camadas sicar:sicar_imoveis_<uf>, EPSG:4674).
  car: {
    ows: "https://geoserver.car.gov.br/geoserver/sicar/ows",
    layer: (uf) => `sicar:sicar_imoveis_${uf}`,
    needsUf: true,
    fields: ["cod_imovel", "status_imovel", "area", "condicao", "municipio", "m_fiscal", "tipo_imovel"],
  },
  // SISCOM/IBAMA: embargos (polígonos), atualização diária.
  embargo: {
    ows: "https://siscom.ibama.gov.br/geoserver/ows",
    layer: () => "publica:vw_brasil_adm_embargo_a",
    needsUf: false,
    fields: [],
  },
};

const R = 6378137;
/** Caixa de um tile XYZ em EPSG:3857 (oeste, sul, leste, norte). */
export function tileBbox3857(z: number, x: number, y: number): [number, number, number, number] {
  const size = (2 * Math.PI * R) / 2 ** z;
  const w = -Math.PI * R + x * size;
  const n = Math.PI * R - y * size;
  return [w, n - size, w + size, n];
}

/** Endereço do servidor oficial para um tile (WMS GetMap). null se o pedido não é permitido. */
export function upstreamTileUrl(src: string, z: number, x: number, y: number, uf: string | null): string | null {
  const def = OFFICIAL_SOURCES[src as OfficialSource];
  if (!def || !Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 6 || z > 19) return null;
  if (x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return null;
  if (def.needsUf && !(uf && (UFS as readonly string[]).includes(uf))) return null;
  const q = new URLSearchParams({
    service: "WMS",
    version: "1.1.1",
    request: "GetMap",
    layers: def.layer(uf ?? ""),
    styles: "",
    format: "image/png",
    transparent: "true",
    srs: "EPSG:3857",
    width: "256",
    height: "256",
    bbox: tileBbox3857(z, x, y).map((v) => v.toFixed(2)).join(","),
  });
  return `${def.ows}?${q}`;
}

/** Endereço do servidor oficial para "o que há neste ponto" (WFS GetFeature numa caixinha de ~10 m). */
export function upstreamInfoUrl(src: string, lon: number, lat: number, uf: string | null): string | null {
  const def = OFFICIAL_SOURCES[src as OfficialSource];
  if (!def || !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
  if (def.needsUf && !(uf && (UFS as readonly string[]).includes(uf))) return null;
  const d = 0.0001;
  const q = new URLSearchParams({
    service: "WFS",
    version: "1.0.0",
    request: "GetFeature",
    typeName: def.layer(uf ?? ""),
    outputFormat: "application/json",
    srsName: "EPSG:4326",
    maxFeatures: "10",
    bbox: [lon - d, lat - d, lon + d, lat + d].map((v) => v.toFixed(6)).join(","),
  });
  if (def.fields.length) q.set("propertyName", def.fields.join(","));
  return `${def.ows}?${q}`;
}

/** Tira do que o servidor devolveu tudo o que identifica pessoa (nome, CPF, CNPJ) e a geometria. */
export function safeProperties(props: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === "") continue;
    if (/nom|cpf|cnpj|pessoa|autuad|infrator|geom|the_geom|shape/i.test(k)) continue;
    out[k] = String(v);
  }
  return out;
}

