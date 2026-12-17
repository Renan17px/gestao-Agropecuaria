/**
 * Busca de passagens do Sentinel-2 L2A no catálogo STAC público Earth Search
 * (Element 84), que aponta para os arquivos abertos na AWS (registro de dados
 * abertos da AWS). Sem chave e sem conta. Os dados são do programa Copernicus,
 * de uso livre, inclusive comercial, com o crédito "Contém dados Copernicus
 * Sentinel modificados".
 */
import type { BandScale } from "./grid";
import type { Band } from "../indices";

const BANDS: Band[] = ["red", "nir", "rededge1", "nir08", "swir16"];

export const STAC_URL: string = import.meta.env.VITE_STAC_URL || "https://earth-search.aws.element84.com/v1";
export const STAC_COLLECTION = "sentinel-2-c1-l2a";

export interface S2Item {
  id: string;
  /** "AAAA-MM-DD" em UTC. */
  date: string;
  /** Nuvem no bloco inteiro de 110 km, 0 a 100. */
  cloud: number;
  /** Código EPSG da projeção UTM do bloco (ex.: 32720). */
  epsg: number;
  /** [oeste, sul, leste, norte] do bloco, em graus. */
  bbox: [number, number, number, number];
  /** Endereço do arquivo de cada banda espectral. */
  bands: Partial<Record<Band, string>>;
  scl: string;
  visual: string;
  /** Escala da refletância (com o deslocamento de -0,1 das linhas de base novas). */
  scale?: BandScale;
}

interface RawAsset {
  href: string;
  "raster:bands"?: Array<{ scale?: number; offset?: number }>;
}
interface RawItem {
  id: string;
  bbox?: number[];
  properties: Record<string, unknown>;
  assets: Record<string, RawAsset>;
}
interface RawLink {
  rel: string;
  href: string;
  method?: string;
  body?: Record<string, unknown>;
  merge?: boolean;
}

export class StacError extends Error {}

function parseItem(raw: RawItem): S2Item | null {
  const p = raw.properties;
  const a = raw.assets;
  const datetime = String(p.datetime ?? "");
  const epsg = Number(p["proj:epsg"] ?? String(p["proj:code"] ?? "").replace("EPSG:", ""));
  if (!datetime || !epsg || !a?.red || !a?.nir || !a?.scl || !raw.bbox) return null;
  const band = a.red["raster:bands"]?.[0];
  return {
    id: raw.id,
    date: datetime.slice(0, 10),
    cloud: Number(p["eo:cloud_cover"] ?? 100),
    epsg,
    bbox: raw.bbox.slice(0, 4) as S2Item["bbox"],
    bands: Object.fromEntries(BANDS.filter((b) => a[b]?.href).map((b) => [b, a[b].href])),
    scl: a.scl.href,
    visual: a.visual?.href ?? "",
    scale: band?.scale != null ? { scale: band.scale, offset: band.offset ?? 0 } : undefined,
  };
}

/** Todas as imagens que tocam o retângulo, entre as datas (inclusive). */
export async function searchItems(bbox: [number, number, number, number], from: string, to: string, signal?: AbortSignal): Promise<S2Item[]> {
  const out: S2Item[] = [];
  let url = `${STAC_URL}/search`;
  let body: Record<string, unknown> = {
    collections: [STAC_COLLECTION],
    bbox,
    datetime: `${from}T00:00:00Z/${to}T23:59:59Z`,
    limit: 200,
    fields: {
      include: ["id", "bbox", "properties.datetime", "properties.eo:cloud_cover", "properties.proj:epsg", "properties.proj:code", "assets.red", "assets.nir", "assets.rededge1", "assets.nir08", "assets.swir16", "assets.scl", "assets.visual"],
    },
  };
  for (let page = 0; page < 10; page++) {
    let res: Response;
    try {
      res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      throw new StacError("O catálogo de imagens do satélite não respondeu");
    }
    if (!res.ok) throw new StacError(`O catálogo de imagens do satélite respondeu ${res.status}`);
    const json = (await res.json()) as { features?: RawItem[]; links?: RawLink[] };
    for (const f of json.features ?? []) {
      const it = parseItem(f);
      if (it) out.push(it);
    }
    const next = json.links?.find((l) => l.rel === "next");
    if (!next) break;
    url = next.href;
    body = next.merge ? { ...body, ...(next.body ?? {}) } : (next.body ?? body);
  }
  return out;
}

function overlap(a: [number, number, number, number], b: [number, number, number, number]): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Uma imagem por dia: a que cobre a fazenda inteira (ou a maior parte) e tem
 * menos nuvem. Os blocos vizinhos se sobrepõem, então o mesmo dia pode vir
 * em mais de um bloco.
 */
export function pickPerDay(items: S2Item[], farm: [number, number, number, number]): S2Item[] {
  const farmArea = Math.max(1e-12, (farm[2] - farm[0]) * (farm[3] - farm[1]));
  const byDate = new Map<string, S2Item>();
  const score = (it: S2Item) => overlap(it.bbox, farm) / farmArea; // 1 = cobre tudo
  for (const it of items) {
    const cur = byDate.get(it.date);
    if (!cur) {
      byDate.set(it.date, it);
      continue;
    }
    const a = score(it);
    const b = score(cur);
    if (a > b + 0.01 || (Math.abs(a - b) <= 0.01 && it.cloud < cur.cloud)) byDate.set(it.date, it);
  }
  return [...byDate.values()].sort((x, y) => x.date.localeCompare(y.date));
}
