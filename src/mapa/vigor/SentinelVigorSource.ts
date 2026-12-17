/**
 * Vigor REAL a partir das passagens do Sentinel-2 (nível L2A, refletância de
 * superfície, 10 m). Tudo acontece no navegador:
 *   1. o catálogo STAC diz quais passagens cobrem a fazenda (stac.ts);
 *   2. de cada passagem baixamos só a janela da fazenda das bandas vermelha
 *      (B04), infravermelho próximo (B08) e da classificação da cena (SCL),
 *      que marca nuvem e sombra (cog.ts);
 *   3. NDVI = (B08 - B04) / (B08 + B04) em cada pixel sem nuvem; a média de
 *      cada piquete usa só os pixels dentro do contorno (grid.ts).
 *
 * Os resultados ficam guardados no IndexedDB (cache.ts): passagem antiga não muda.
 */
import proj4 from "proj4";
import type { PolygonGeometry } from "../geo/geometry";
import { INDICES, type Band, type IndexId } from "../indices";
import { todayIso } from "../ndvi";
import { cacheGet, cacheSet } from "../satelite/cache";
import { openLevel, readWindow, readWindowRgb, type CogLevel } from "../satelite/cog";
import {
  computeIndex,
  paddockStats,
  pixelIndex,
  rasterizePaddocks,
  utmBounds,
  validPctFromScl,
  windowCorners,
  type Projection,
  type UtmWindow,
} from "../satelite/grid";
import { pickPerDay, searchItems, type S2Item } from "../satelite/stac";
import type { FarmArea, PaddockStat, PaddockVigorSource, Quality, Scene, SceneVigor, TrueColorImage, VigorGrid } from "./PaddockVigorSource";

const projections = new Map<number, Projection>();
function projectionFor(epsg: number): Projection {
  let p = projections.get(epsg);
  if (!p) {
    const zone = epsg % 100;
    const south = epsg >= 32701 && epsg <= 32760;
    const conv = proj4("EPSG:4326", `+proj=utm +zone=${zone}${south ? " +south" : ""} +datum=WGS84 +units=m +no_defs`);
    p = { forward: (q) => conv.forward(q) as [number, number], inverse: (q) => conv.inverse(q) as [number, number] };
    projections.set(epsg, p);
  }
  return p;
}

function lonLatBounds(polys: PolygonGeometry[]): [number, number, number, number] {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const poly of polys)
    for (const [x, y] of poly.coordinates[0]) {
      w = Math.min(w, x);
      s = Math.min(s, y);
      e = Math.max(e, x);
      n = Math.max(n, y);
    }
  return [w, s, e, n];
}

/** Executa fn em cada item com no máximo `limit` ao mesmo tempo. */
async function pool<T>(items: T[], limit: number, fn: (it: T) => Promise<void>, signal?: AbortSignal): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      if (signal?.aborted) return;
      const it = items[next++];
      await fn(it);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

type PixWin = { left: number; top: number; right: number; bottom: number };

/** Lê a janela inteira; o que cai fora do bloco da imagem volta como 0 (sem dado). */
async function readPadded(level: CogLevel, win: PixWin, signal?: AbortSignal): Promise<ArrayLike<number>> {
  const w = win.right - win.left;
  const h = win.bottom - win.top;
  const clamped = {
    left: Math.max(0, win.left),
    top: Math.max(0, win.top),
    right: Math.min(level.width, win.right),
    bottom: Math.min(level.height, win.bottom),
  };
  if (clamped.right <= clamped.left || clamped.bottom <= clamped.top) return new Uint16Array(w * h);
  const data = await readWindow(level, clamped, signal);
  if (clamped.left === win.left && clamped.top === win.top && clamped.right === win.right && clamped.bottom === win.bottom) return data;
  const out = new Uint16Array(w * h);
  const cw = clamped.right - clamped.left;
  for (let r = clamped.top; r < clamped.bottom; r++)
    for (let c = clamped.left; c < clamped.right; c++) out[(r - win.top) * w + (c - win.left)] = data[(r - clamped.top) * cw + (c - clamped.left)];
  return out;
}

/** Janela de pixels que cobre os limites em metros (pode passar da borda do bloco). */
function fullWindow(bounds: [number, number, number, number], level: CogLevel): PixWin {
  const left = Math.floor((bounds[0] - level.originX) / level.res);
  const top = Math.floor((level.originY - bounds[3]) / level.res);
  return {
    left,
    top,
    right: Math.max(left + 1, Math.ceil((bounds[2] - level.originX) / level.res)),
    bottom: Math.max(top + 1, Math.ceil((level.originY - bounds[1]) / level.res)),
  };
}

function utmWindow(level: CogLevel, win: PixWin): UtmWindow {
  return {
    x0: level.originX + win.left * level.res,
    y0: level.originY - win.top * level.res,
    width: win.right - win.left,
    height: win.bottom - win.top,
    res: level.res,
  };
}

/**
 * Lê um arquivo na grade `win`: abre o nível mais próximo da resolução da grade
 * e encaixa cada pixel da grade no pixel do arquivo que contém o seu centro.
 * Serve para bandas de 20 m (B05, B8A, B11) e para a SCL numa grade de 10 m.
 */
async function readOnGrid(href: string, win: UtmWindow, signal?: AbortSignal): Promise<ArrayLike<number>> {
  const lvl = await openLevel(href, win.res, signal);
  const src = fullWindow([win.x0, win.y0 - win.height * win.res, win.x0 + win.width * win.res, win.y0], lvl);
  const data = await readPadded(lvl, src, signal);
  const sw = src.right - src.left;
  const sh = src.bottom - src.top;
  if (Math.abs(lvl.res - win.res) < 1e-6 && sw === win.width && sh === win.height) return data;
  const colMap = new Int32Array(win.width);
  for (let col = 0; col < win.width; col++)
    colMap[col] = Math.min(sw - 1, Math.max(0, Math.floor((win.x0 + (col + 0.5) * win.res - lvl.originX) / lvl.res) - src.left));
  const out = new Uint16Array(win.width * win.height);
  for (let row = 0; row < win.height; row++) {
    const r = Math.min(sh - 1, Math.max(0, Math.floor((lvl.originY - (win.y0 - (row + 0.5) * win.res)) / lvl.res) - src.top));
    for (let col = 0; col < win.width; col++) out[row * win.width + col] = data[r * sw + colMap[col]];
  }
  return out;
}

const RESOLUTIONS = [10, 20, 40, 80, 160];

/** Resolução de "detalhe": a mais fina que deixa a janela com até ~640 pixels de lado. */
function detailRes(sizeM: number): number {
  return RESOLUTIONS.find((r) => sizeM / r <= 640) ?? 160;
}

/** Resolução de "resumo": a mais grossa que ainda dá ~12 pixels ao menor piquete. */
function summaryRes(minAreaM2: number, sizeM: number): number {
  const fine = detailRes(sizeM);
  const ok = RESOLUTIONS.filter((r) => r >= fine && r <= 80 && r * r * 12 <= minAreaM2);
  return ok.length ? ok[ok.length - 1] : fine;
}

interface CachedIndex {
  v: 2;
  x0: number;
  y0: number;
  width: number;
  height: number;
  res: number;
  values: Float32Array;
}

interface CachedRgb {
  v: 1;
  x0: number;
  y0: number;
  width: number;
  height: number;
  res: number;
  rgba: Uint8ClampedArray;
}

export class SentinelVigorSource implements PaddockVigorSource {
  readonly kind = "sentinel" as const;
  /** Imagem escolhida para cada dia, por fazenda (área). */
  private items = new Map<string, Map<string, S2Item>>();
  private trueColorUrls = new Map<string, string>();

  constructor(private readonly days = 365) {}

  private geometry(area: FarmArea) {
    const polys = area.paddocks.map((p) => p.geometria);
    return { polys, bbox: lonLatBounds(polys) };
  }

  private item(area: FarmArea, date: string): S2Item {
    const it = this.items.get(area.key)?.get(date);
    if (!it) throw new Error("Passagem não encontrada. Recarregue a página.");
    return it;
  }

  async listScenes(area: FarmArea, signal?: AbortSignal): Promise<Scene[]> {
    if (!area.paddocks.length) return [];
    const { bbox } = this.geometry(area);
    const to = todayIso();
    const from = new Date(Date.parse(`${to}T00:00:00Z`) - this.days * 86_400_000).toISOString().slice(0, 10);
    const items = pickPerDay(await searchItems(bbox, from, to, signal), bbox);
    this.items.set(area.key, new Map(items.map((it) => [it.date, it])));

    const scenes: Scene[] = await Promise.all(
      items.map(async (it) => {
        const cached = await cacheGet<number>(this.cloudKey(it, area));
        return cached != null ? { date: it.date, validPct: cached } : { date: it.date, validPct: Math.round(100 - it.cloud), estimated: true };
      }),
    );
    // Confere já as passagens mais recentes, para a data inicial ser uma imagem limpa de verdade.
    const recent = scenes.filter((s) => s.estimated).slice(-12);
    await this.refineScenes(
      area,
      recent,
      (date, pct) => {
        const s = scenes.find((x) => x.date === date);
        if (s) {
          s.validPct = pct;
          delete s.estimated;
        }
      },
      signal,
    );
    return scenes;
  }

  private cloudKey(it: S2Item, area: FarmArea) {
    return `nuvem|${it.id}|${area.key}`;
  }

  async refineScenes(area: FarmArea, scenes: Scene[], onScene: (date: string, validPct: number) => void, signal?: AbortSignal): Promise<void> {
    const todo = scenes.filter((s) => s.estimated).reverse(); // mais novas primeiro
    await pool(
      todo,
      4,
      async (s) => {
        try {
          const pct = await this.validPct(area, this.item(area, s.date), signal);
          onScene(s.date, pct);
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
          console.warn("Nuvem da passagem", s.date, e);
        }
      },
      signal,
    );
  }

  /** % sem nuvem só dentro dos piquetes, pela camada SCL (arquivo leve). */
  private async validPct(area: FarmArea, it: S2Item, signal?: AbortSignal): Promise<number> {
    const key = this.cloudKey(it, area);
    const cached = await cacheGet<number>(key);
    if (cached != null) return cached;
    const { polys } = this.geometry(area);
    const proj = projectionFor(it.epsg);
    const bounds = utmBounds(polys, proj, 0);
    const minArea = Math.min(...area.paddocks.map((p) => polyAreaM2(p.geometria, proj)));
    const res = Math.max(20, summaryRes(minArea, Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1])));
    const lvl = await openLevel(it.scl, res, signal);
    const pw = fullWindow(bounds, lvl);
    const owner = rasterizePaddocks(polys, proj, utmWindow(lvl, pw));
    const scl = await readPadded(lvl, pw, signal);
    const pct = validPctFromScl(scl, owner);
    void cacheSet(key, pct);
    return pct;
  }

  async getSceneVigor(area: FarmArea, date: string, quality: Quality, index: IndexId = "ndvi", signal?: AbortSignal): Promise<SceneVigor> {
    const it = this.item(area, date);
    const def = INDICES[index];
    const { polys } = this.geometry(area);
    const proj = projectionFor(it.epsg);
    const bounds = utmBounds(polys, proj, 0);
    const size = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]);
    const minArea = Math.min(...area.paddocks.map((p) => polyAreaM2(p.geometria, proj)));
    const res = quality === "detalhe" ? detailRes(size) : summaryRes(minArea, size);

    const key = `indice|${index}|${it.id}|${area.key}|${res}`;
    let c = await cacheGet<CachedIndex>(key);
    if (!c || c.v !== 2) {
      const missing = def.bands.filter((b) => !it.bands[b]);
      if (missing.length) throw new Error(`Esta passagem não tem a banda necessária para o ${def.label}`);
      // A grade sai da banda vermelha (10 m); as bandas de 20 m e a SCL são lidas e
      // encaixadas pixel a pixel (vizinho mais próximo).
      const red = await openLevel(it.bands.red!, res, signal);
      const win = utmWindow(red, fullWindow(bounds, red));
      const [scl, ...vals] = await Promise.all([readOnGrid(it.scl, win, signal), ...def.bands.map((b) => readOnGrid(it.bands[b]!, win, signal))]);
      const bands = Object.fromEntries(def.bands.map((b, i) => [b, vals[i]])) as Record<Band, ArrayLike<number>>;
      const values = computeIndex(bands, def.calc, (i) => scl[i], it.scale);
      c = { v: 2, x0: win.x0, y0: win.y0, width: win.width, height: win.height, res: win.res, values };
      void cacheSet(key, c);
    }

    const win: UtmWindow = { x0: c.x0, y0: c.y0, width: c.width, height: c.height, res: c.res };
    const owner = rasterizePaddocks(polys, proj, win);
    const stats = paddockStats(c.values, owner, area.paddocks.length);
    const out: Record<string, PaddockStat> = {};
    area.paddocks.forEach((p, k) => {
      out[p.id] = { value: stats[k].value, validPct: stats[k].validPct };
    });
    const grid: VigorGrid = {
      width: c.width,
      height: c.height,
      values: c.values,
      owner,
      corners: windowCorners(win, proj),
      resolution: Math.round(c.res),
      pixelAt: (lon, lat) => pixelIndex(win, proj, lon, lat),
    };
    return { date, index, stats: out, grid };
  }

  async getTrueColor(area: FarmArea, date: string, signal?: AbortSignal): Promise<TrueColorImage | null> {
    const it = this.item(area, date);
    if (!it.visual) return null;
    const { polys } = this.geometry(area);
    const proj = projectionFor(it.epsg);
    const b = utmBounds(polys, proj, 0);
    const size = Math.max(b[2] - b[0], b[3] - b[1]);
    // Margem em volta da fazenda, para ver a vizinhança na foto.
    const m = Math.max(500, size * 0.25);
    const bounds: [number, number, number, number] = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
    const res = detailRes(size + 2 * m);
    const key = `rgb|${it.id}|${area.key}|${res}`;
    const memo = this.trueColorUrls.get(key);
    let c = await cacheGet<CachedRgb>(key);
    if (!c || c.v !== 1) {
      const lvl = await openLevel(it.visual, res, signal);
      const pw = fullWindow(bounds, lvl);
      const clamped = { left: Math.max(0, pw.left), top: Math.max(0, pw.top), right: Math.min(lvl.width, pw.right), bottom: Math.min(lvl.height, pw.bottom) };
      const width = pw.right - pw.left;
      const height = pw.bottom - pw.top;
      const rgba = new Uint8ClampedArray(width * height * 4);
      if (clamped.right > clamped.left && clamped.bottom > clamped.top) {
        const rgb = await readWindowRgb(lvl, clamped, signal);
        const cw = clamped.right - clamped.left;
        for (let r = clamped.top; r < clamped.bottom; r++)
          for (let col = clamped.left; col < clamped.right; col++) {
            const si = ((r - clamped.top) * cw + (col - clamped.left)) * 3;
            const di = ((r - pw.top) * width + (col - pw.left)) * 4;
            const R = rgb[si];
            const G = rgb[si + 1];
            const B = rgb[si + 2];
            rgba[di] = R;
            rgba[di + 1] = G;
            rgba[di + 2] = B;
            rgba[di + 3] = R || G || B ? 255 : 0; // preto puro = fora da imagem
          }
      }
      const win = utmWindow(lvl, pw);
      c = { v: 1, x0: win.x0, y0: win.y0, width, height, res: win.res, rgba };
      void cacheSet(key, c);
    }
    const win: UtmWindow = { x0: c.x0, y0: c.y0, width: c.width, height: c.height, res: c.res };
    const url = memo ?? (await rgbaToUrl(c.rgba, c.width, c.height));
    this.trueColorUrls.set(key, url);
    return { url, corners: windowCorners(win, proj) };
  }
}

/** Área do polígono em m², medida no plano UTM. */
function polyAreaM2(poly: PolygonGeometry, proj: Projection): number {
  const ring = poly.coordinates[0].map((p) => proj.forward(p));
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}

async function rgbaToUrl(rgba: Uint8ClampedArray, width: number, height: number): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  return blob ? URL.createObjectURL(blob) : canvas.toDataURL("image/png");
}
