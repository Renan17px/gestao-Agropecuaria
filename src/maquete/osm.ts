/**
 * Rios, represas, estradas e construções do OpenStreetMap para a maquete,
 * lidos direto dos tiles vetoriais (os mesmos do mapa claro), sem chave.
 */
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { OSM_TILEJSON_URL } from "@/mapa/camadas/publicas";
import { latToTileY, lonToTileX, tileXToLon, tileYToLat } from "@/mapa/relevo/dem";
import type { Position } from "@/mapa/geo/geometry";

export interface OsmFeatures {
  /** Polígonos de água (anel externo). */
  water: Position[][];
  /** Rios e córregos (linhas), com a classe do OSM. */
  waterways: Array<{ cls: string; line: Position[] }>;
  roads: Array<{ cls: string; line: Position[] }>;
  /** Construções: contorno e altura em metros. */
  buildings: Array<{ ring: Position[]; height: number }>;
}

export const EMPTY_OSM: OsmFeatures = { water: [], waterways: [], roads: [], buildings: [] };

let tileUrlTemplate: Promise<string> | null = null;
async function template(): Promise<string> {
  tileUrlTemplate ??= fetch(OSM_TILEJSON_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`OSM: ${r.status}`);
      return r.json();
    })
    .then((j: { tiles: string[] }) => j.tiles[0]);
  return tileUrlTemplate;
}

/** Converte coordenada do tile (0..extent) em lon/lat. */
function toLonLat(z: number, x: number, y: number, extent: number, p: { x: number; y: number }): Position {
  return [tileXToLon(x + p.x / extent, z), tileYToLat(y + p.y / extent, z)];
}

/** Tiles do OSM (no zoom 14, onde estão todos os detalhes) sobre a caixa [oeste, sul, leste, norte]. */
export async function loadOsm(box: [number, number, number, number], signal?: AbortSignal): Promise<OsmFeatures> {
  const tpl = await template();
  let z = 14;
  const count = (zz: number) =>
    (Math.floor(lonToTileX(box[2], zz)) - Math.floor(lonToTileX(box[0], zz)) + 1) * (Math.floor(latToTileY(box[1], zz)) - Math.floor(latToTileY(box[3], zz)) + 1);
  while (z > 10 && count(z) > 64) z--;
  const x0 = Math.floor(lonToTileX(box[0], z)), x1 = Math.floor(lonToTileX(box[2], z));
  const y0 = Math.floor(latToTileY(box[3], z)), y1 = Math.floor(latToTileY(box[1], z));
  const out: OsmFeatures = { water: [], waterways: [], roads: [], buildings: [] };
  const jobs: Promise<void>[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const url = tpl.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
    jobs.push(
      fetch(url, { signal })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((buf) => {
          if (!buf || !buf.byteLength) return;
          const vt = new VectorTile(new PbfReader(new Uint8Array(buf)));
          const each = (name: string, fn: (f: ReturnType<NonNullable<(typeof vt.layers)[string]>["feature"]>, ext: number) => void) => {
            const l = vt.layers[name];
            if (!l) return;
            for (let i = 0; i < l.length; i++) fn(l.feature(i), l.extent);
          };
          each("water", (f, ext) => {
            if (f.type !== 3) return;
            for (const ring of f.loadGeometry()) out.water.push(ring.map((p) => toLonLat(z, x, y, ext, p)));
          });
          each("waterway", (f, ext) => {
            if (f.type !== 2) return;
            for (const line of f.loadGeometry()) out.waterways.push({ cls: String(f.properties.class ?? ""), line: line.map((p) => toLonLat(z, x, y, ext, p)) });
          });
          each("transportation", (f, ext) => {
            if (f.type !== 2) return;
            for (const line of f.loadGeometry()) out.roads.push({ cls: String(f.properties.class ?? ""), line: line.map((p) => toLonLat(z, x, y, ext, p)) });
          });
          each("building", (f, ext) => {
            if (f.type !== 3) return;
            const h = Number(f.properties.render_height ?? 4) || 4;
            const rings = f.loadGeometry();
            // Só o anel externo (o primeiro); construção de fazenda raramente tem pátio interno.
            if (rings[0]) out.buildings.push({ ring: rings[0].map((p) => toLonLat(z, x, y, ext, p)), height: h });
          });
        })
        .catch((e) => {
          if ((e as Error).name === "AbortError") throw e;
          console.warn("OSM:", url, e);
        }),
    );
  }
  await Promise.all(jobs);
  return out;
}
