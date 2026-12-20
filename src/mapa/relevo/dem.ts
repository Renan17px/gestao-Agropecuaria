/**
 * Relevo da fazenda a partir de um modelo digital de elevação público e gratuito
 * (Terrain Tiles do acervo aberto da AWS, codificação "terrarium", ~30 m no Brasil vindo do SRTM).
 *
 * Tudo é automático: para qualquer fazenda nova basta ter os Pastos desenhados.
 * As contas puras (decodificação, declividade, classes) ficam aqui; a rede fica em loadDem.
 */
import type { Bounds, PolygonGeometry, Position } from "../geo/geometry";

export const TERRAIN_TILES_URL: string =
  import.meta.env.VITE_TERRAIN_TILES_URL || "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

/** Crédito exigido pelas fontes do Terrain Tiles (SRTM/NASA e outras). */
export const TERRAIN_ATTRIBUTION =
  'Relevo: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles</a> (SRTM/NASA, USGS e outros)';

/** Maior zoom em que existem tiles de elevação. */
export const DEM_MAX_ZOOM = 15;
const TILE = 256;
const EARTH = 40075016.686;

// ---------- matemática de tiles (Web Mercator) ----------

export function lonToTileX(lon: number, z: number): number {
  return ((lon + 180) / 360) * 2 ** z;
}
export function latToTileY(lat: number, z: number): number {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}
export function tileXToLon(x: number, z: number): number {
  return (x / 2 ** z) * 360 - 180;
}
export function tileYToLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

/** Altitude em metros de um pixel "terrarium". */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** Grade de altitudes alinhada aos tiles, em Web Mercator. */
export interface DemGrid {
  width: number;
  height: number;
  zoom: number;
  /** Tile (fracionário: a grade é recortada na fazenda) do canto superior esquerdo. */
  x0: number;
  y0: number;
  /** Altitude em metros por pixel (linha a linha, de cima para baixo). */
  elev: Float32Array;
  /** Cantos em lon/lat (sup. esq., sup. dir., inf. dir., inf. esq.), como pede a fonte de imagem do MapLibre. */
  corners: [Position, Position, Position, Position];
}

/**
 * Zoom em que o pixel tem ~20 m, perto da resolução real do SRTM (30 m) no Brasil.
 * Mais fino que isso só repete o mesmo dado e a declividade sai em "manchas".
 */
export const DEM_GRID_ZOOM = 13;

/** Escolhe o zoom: o mais fino (até DEM_GRID_ZOOM) que mantém a grade com no máximo `maxPx` de lado. */
export function chooseZoom(b: Bounds, maxPx = 1024): number {
  for (let z = DEM_GRID_ZOOM; z > 8; z--) {
    const w = (lonToTileX(b[1][0], z) - lonToTileX(b[0][0], z)) * TILE;
    const h = (latToTileY(b[0][1], z) - latToTileY(b[1][1], z)) * TILE;
    if (Math.max(w, h) <= maxPx) return z;
  }
  return 9;
}

/** Lado do pixel em metros, na latitude dada. */
export function pixelMeters(lat: number, z: number): number {
  return (EARTH * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** z);
}

export function demLonLat(g: DemGrid, col: number, row: number): Position {
  return [tileXToLon(g.x0 + (col + 0.5) / TILE, g.zoom), tileYToLat(g.y0 + (row + 0.5) / TILE, g.zoom)];
}

/** Índice do pixel sob lon/lat (-1 fora). */
export function demIndex(g: DemGrid, lon: number, lat: number): number {
  const col = Math.floor((lonToTileX(lon, g.zoom) - g.x0) * TILE);
  const row = Math.floor((latToTileY(lat, g.zoom) - g.y0) * TILE);
  if (col < 0 || row < 0 || col >= g.width || row >= g.height) return -1;
  return row * g.width + col;
}

/**
 * Declividade em % (100 = 45°) pelo método de Horn (janela 3×3).
 * As bordas repetem o vizinho.
 */
export function slopePercent(g: DemGrid): Float32Array {
  const { width: w, height: h } = g;
  const elev = smooth3(g.elev, w, h);
  const out = new Float32Array(w * h);
  const at = (c: number, r: number) => elev[Math.min(h - 1, Math.max(0, r)) * w + Math.min(w - 1, Math.max(0, c))];
  for (let r = 0; r < h; r++) {
    const lat = tileYToLat(g.y0 + (r + 0.5) / TILE, g.zoom);
    const cell = pixelMeters(lat, g.zoom);
    for (let c = 0; c < w; c++) {
      const a = at(c - 1, r - 1), b = at(c, r - 1), cc = at(c + 1, r - 1);
      const d = at(c - 1, r), f = at(c + 1, r);
      const gg = at(c - 1, r + 1), hh = at(c, r + 1), i = at(c + 1, r + 1);
      const dzdx = (cc + 2 * f + i - (a + 2 * d + gg)) / (8 * cell);
      const dzdy = (gg + 2 * hh + i - (a + 2 * b + cc)) / (8 * cell);
      out[r * w + c] = Math.hypot(dzdx, dzdy) * 100;
    }
  }
  return out;
}

/** Média 3×3: tira o "chiado" do modelo de elevação antes de medir o declive. */
export function smooth3(src: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(src.length);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let s = 0, n = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= h || cc >= w) continue;
      s += src[rr * w + cc];
      n++;
    }
    out[r * w + c] = s / n;
  }
  return out;
}

/** Classes de relevo da Embrapa (Sistema Brasileiro de Classificação de Solos). */
export interface SlopeClass {
  max: number;
  label: string;
  color: string;
  /** O que isso quer dizer para o manejo. */
  hint: string;
}
export const SLOPE_CLASSES: SlopeClass[] = [
  { max: 3, label: "Plano", color: "#E9EFD9", hint: "Máquina entra em qualquer lugar." },
  { max: 8, label: "Suave ondulado", color: "#C9DB9A", hint: "Bom para mecanizar e reformar pasto." },
  { max: 20, label: "Ondulado", color: "#E8C15A", hint: "Mecaniza com cuidado; atenção à erosão em trilhas e carreadores." },
  { max: 45, label: "Forte ondulado", color: "#D9822F", hint: "Difícil para máquina; risco de erosão e voçoroca." },
  { max: 75, label: "Montanhoso", color: "#B4503A", hint: "Só pasto com cobertura permanente; sem máquina." },
  { max: Infinity, label: "Escarpado", color: "#6E2A1E", hint: "Acima de 45° é área de preservação pela lei." },
];

export function slopeClass(pct: number): SlopeClass {
  return SLOPE_CLASSES.find((c) => pct < c.max) ?? SLOPE_CLASSES[SLOPE_CLASSES.length - 1];
}

export interface ReliefStats {
  min: number;
  max: number;
  mean: number;
  slopeMean: number;
  /** % da área em cada classe de declividade (mesma ordem de SLOPE_CLASSES). */
  classPct: number[];
}

/** Resumo do relevo dentro de um ou mais polígonos. */
export function reliefStats(g: DemGrid, slope: Float32Array, polys: PolygonGeometry[], inside: (p: Position, poly: PolygonGeometry) => boolean): ReliefStats | null {
  let n = 0, sum = 0, sSum = 0, min = Infinity, max = -Infinity;
  const counts = SLOPE_CLASSES.map(() => 0);
  // Varre só a caixa dos polígonos.
  for (const poly of polys) {
    let bw = Infinity, be = -Infinity, bs = Infinity, bn = -Infinity;
    for (const [x, y] of poly.coordinates[0]) {
      bw = Math.min(bw, x); be = Math.max(be, x); bs = Math.min(bs, y); bn = Math.max(bn, y);
    }
    const c0 = Math.max(0, Math.floor((lonToTileX(bw, g.zoom) - g.x0) * TILE));
    const c1 = Math.min(g.width - 1, Math.ceil((lonToTileX(be, g.zoom) - g.x0) * TILE));
    const r0 = Math.max(0, Math.floor((latToTileY(bn, g.zoom) - g.y0) * TILE));
    const r1 = Math.min(g.height - 1, Math.ceil((latToTileY(bs, g.zoom) - g.y0) * TILE));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (!inside(demLonLat(g, c, r), poly)) continue;
      const i = r * g.width + c;
      const e = g.elev[i];
      n++; sum += e; sSum += slope[i];
      if (e < min) min = e;
      if (e > max) max = e;
      counts[SLOPE_CLASSES.indexOf(slopeClass(slope[i]))]++;
    }
  }
  if (!n) return null;
  return { min, max, mean: sum / n, slopeMean: sSum / n, classPct: counts.map((k) => (k / n) * 100) };
}

/** Altitude mínima e máxima da grade (ignora valores absurdos de borda/mar). */
export function elevRange(g: DemGrid): [number, number] {
  let min = Infinity, max = -Infinity;
  for (const e of g.elev) {
    if (e < -500 || e > 9000) continue;
    if (e < min) min = e;
    if (e > max) max = e;
  }
  if (!Number.isFinite(min)) return [0, 1];
  return [min, Math.max(max, min + 1)];
}

// ---------- rede ----------

function tileUrl(z: number, x: number, y: number): string {
  return TERRAIN_TILES_URL.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
}

async function fetchTilePixels(z: number, x: number, y: number, signal?: AbortSignal): Promise<Uint8ClampedArray> {
  const res = await fetch(tileUrl(z, x, y), { signal });
  if (!res.ok) throw new Error(`Relevo: tile ${z}/${x}/${y} respondeu ${res.status}`);
  const bmp = await createImageBitmap(await res.blob());
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(TILE, TILE) : Object.assign(document.createElement("canvas"), { width: TILE, height: TILE });
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, TILE, TILE).data;
}

/**
 * Baixa a elevação que cobre `bounds` (com margem) e monta a grade.
 * Alinha aos tiles inteiros, então a grade casa pixel a pixel com o mapa.
 */
export async function loadDem(bounds: Bounds, opts: { maxPx?: number; marginPct?: number; signal?: AbortSignal } = {}): Promise<DemGrid> {
  const m = opts.marginPct ?? 0.15;
  const dx = (bounds[1][0] - bounds[0][0]) * m + 0.002;
  const dy = (bounds[1][1] - bounds[0][1]) * m + 0.002;
  const b: Bounds = [[bounds[0][0] - dx, bounds[0][1] - dy], [bounds[1][0] + dx, bounds[1][1] + dy]];
  const z = chooseZoom(b, opts.maxPx ?? 1024);
  const tx0 = Math.floor(lonToTileX(b[0][0], z));
  const tx1 = Math.floor(lonToTileX(b[1][0], z));
  const ty0 = Math.floor(latToTileY(b[1][1], z));
  const ty1 = Math.floor(latToTileY(b[0][1], z));
  const nx = tx1 - tx0 + 1;
  const ny = ty1 - ty0 + 1;
  const width = nx * TILE;
  const height = ny * TILE;
  const elev = new Float32Array(width * height);
  const jobs: Promise<void>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    jobs.push(
      fetchTilePixels(z, tx, ty, opts.signal).then((px) => {
        const ox = (tx - tx0) * TILE;
        const oy = (ty - ty0) * TILE;
        for (let r = 0; r < TILE; r++) for (let c = 0; c < TILE; c++) {
          const k = (r * TILE + c) * 4;
          elev[(oy + r) * width + ox + c] = decodeTerrarium(px[k], px[k + 1], px[k + 2]);
        }
      }),
    );
  }
  await Promise.all(jobs);
  // Recorta na caixa pedida (os tiles inteiros cobrem bem mais que a fazenda).
  const c0 = Math.max(0, Math.floor((lonToTileX(b[0][0], z) - tx0) * TILE));
  const c1 = Math.min(width, Math.ceil((lonToTileX(b[1][0], z) - tx0) * TILE));
  const r0 = Math.max(0, Math.floor((latToTileY(b[1][1], z) - ty0) * TILE));
  const r1 = Math.min(height, Math.ceil((latToTileY(b[0][1], z) - ty0) * TILE));
  const cw = c1 - c0, ch = r1 - r0;
  const crop = new Float32Array(cw * ch);
  for (let r = 0; r < ch; r++) crop.set(elev.subarray((r0 + r) * width + c0, (r0 + r) * width + c1), r * cw);
  const x0 = tx0 + c0 / TILE, y0 = ty0 + r0 / TILE;
  const W = tileXToLon(x0, z), E = tileXToLon(x0 + cw / TILE, z), N = tileYToLat(y0, z), S = tileYToLat(y0 + ch / TILE, z);
  return { width: cw, height: ch, zoom: z, x0, y0, elev: crop, corners: [[W, N], [E, N], [E, S], [W, S]] };
}

/** PNG da declividade colorida pelas classes da Embrapa (transparente onde não há dado). */
export function slopeToDataUrl(g: DemGrid, slope: Float32Array, alpha = 215): string {
  const canvas = document.createElement("canvas");
  canvas.width = g.width;
  canvas.height = g.height;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(g.width, g.height);
  const rgb = SLOPE_CLASSES.map((c) => {
    const n = parseInt(c.color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  });
  for (let i = 0; i < slope.length; i++) {
    const [r, gg, b] = rgb[SLOPE_CLASSES.indexOf(slopeClass(slope[i]))];
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = gg;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = alpha;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}
