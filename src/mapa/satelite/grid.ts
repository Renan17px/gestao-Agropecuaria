/**
 * Contas puras sobre a grade de pixels de uma imagem Sentinel-2 (em UTM):
 * janela da fazenda, máscara dos piquetes, NDVI e médias. Sem rede aqui.
 */
import type { PolygonGeometry, Position } from "../geo/geometry";

/** Projeção lon/lat <-> UTM (metros). */
export interface Projection {
  forward(p: Position): Position;
  inverse(p: Position): Position;
}

/** Janela retangular em metros UTM, alinhada à grade da imagem. */
export interface UtmWindow {
  /** Canto superior esquerdo (x mínimo, y máximo). */
  x0: number;
  y0: number;
  width: number;
  height: number;
  /** Lado do pixel em metros. */
  res: number;
}

/** Retângulo em UTM que cobre todos os piquetes, com margem. */
export function utmBounds(polys: PolygonGeometry[], proj: Projection, marginM: number): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polys) {
    for (const p of poly.coordinates[0]) {
      const [x, y] = proj.forward(p);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return [minX - marginM, minY - marginM, maxX + marginM, maxY + marginM];
}

/**
 * Pinta a máscara dos piquetes na grade: owner[i] = posição do piquete + 1.
 * Varredura por linha no centro de cada pixel, regra par-ímpar (respeita buracos).
 * Se dois piquetes se sobrepõem, fica o último.
 */
export function rasterizePaddocks(polys: PolygonGeometry[], proj: Projection, win: UtmWindow): Uint16Array {
  const owner = new Uint16Array(win.width * win.height);
  polys.forEach((poly, k) => {
    // Anéis em coordenadas de pixel (fracionárias).
    const rings = poly.coordinates.map((ring) =>
      ring.map((p) => {
        const [x, y] = proj.forward(p);
        return [(x - win.x0) / win.res, (win.y0 - y) / win.res] as Position;
      }),
    );
    let minRow = Infinity;
    let maxRow = -Infinity;
    for (const r of rings) for (const [, py] of r) {
      minRow = Math.min(minRow, py);
      maxRow = Math.max(maxRow, py);
    }
    const r0 = Math.max(0, Math.floor(minRow));
    const r1 = Math.min(win.height - 1, Math.ceil(maxRow));
    const xs: number[] = [];
    for (let row = r0; row <= r1; row++) {
      const cy = row + 0.5;
      xs.length = 0;
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i];
          const [xj, yj] = ring[j];
          if (yi > cy !== yj > cy) xs.push(xi + ((cy - yi) / (yj - yi)) * (xj - xi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        // pixels cujo centro (col + 0.5) cai entre as duas bordas
        const c0 = Math.max(0, Math.ceil(xs[i] - 0.5));
        const c1 = Math.min(win.width - 1, Math.floor(xs[i + 1] - 0.5));
        for (let col = c0; col <= c1; col++) owner[row * win.width + col] = k + 1;
      }
    }
  });
  return owner;
}

/**
 * Classes da camada de cena (SCL) que contam como leitura válida:
 * 4 vegetação, 5 solo exposto, 6 água, 7 sem classe, 11 neve.
 * Ficam de fora: 0 sem dado, 1 saturado, 2 área escura, 3 sombra de nuvem,
 * 8 e 9 nuvem, 10 cirro.
 */
export const SCL_VALID = new Set([4, 5, 6, 7, 11]);

/** Banda de refletância do L2A: valor digital -> refletância (com o deslocamento das linhas de base 04.00+). */
export interface BandScale {
  scale: number;
  offset: number;
}
export const DEFAULT_SCALE: BandScale = { scale: 0.0001, offset: -0.1 };

/**
 * Valor de um índice em cada pixel. `bands` traz os valores digitais de cada
 * banda já na mesma grade; `sclAt(i)` dá a classe SCL do pixel i. Pixel sem
 * dado em alguma banda, com nuvem ou sombra = NaN.
 */
export function computeIndex<B extends string>(
  bands: Record<B, ArrayLike<number>>,
  calc: (refl: Record<B, number>) => number,
  sclAt: (i: number) => number,
  scale: BandScale = DEFAULT_SCALE,
): Float32Array {
  const names = Object.keys(bands) as B[];
  const n = bands[names[0]].length;
  const out = new Float32Array(n);
  const refl = {} as Record<B, number>;
  pixels: for (let i = 0; i < n; i++) {
    if (!SCL_VALID.has(sclAt(i))) {
      out[i] = NaN;
      continue;
    }
    for (const k of names) {
      const dn = bands[k][i];
      if (dn === 0) {
        out[i] = NaN;
        continue pixels;
      }
      refl[k] = dn * scale.scale + scale.offset;
    }
    const v = calc(refl);
    out[i] = Number.isFinite(v) ? v : NaN;
  }
  return out;
}

/** NDVI de cada pixel (atalho de computeIndex). */
export function computeNdvi(red: ArrayLike<number>, nir: ArrayLike<number>, sclAt: (i: number) => number, scale: BandScale = DEFAULT_SCALE): Float32Array {
  return computeIndex({ red, nir }, (b) => (b.nir + b.red <= 0 ? NaN : Math.max(-1, Math.min(1, (b.nir - b.red) / (b.nir + b.red)))), sclAt, scale);
}

/** Média e porcentagem válida de cada piquete. */
export function paddockStats(values: Float32Array, owner: Uint16Array, count: number): Array<{ value: number | null; validPct: number; pixels: number }> {
  const sum = new Float64Array(count);
  const valid = new Uint32Array(count);
  const total = new Uint32Array(count);
  for (let i = 0; i < owner.length; i++) {
    const k = owner[i];
    if (!k) continue;
    total[k - 1]++;
    const v = values[i];
    if (!Number.isNaN(v)) {
      valid[k - 1]++;
      sum[k - 1] += v;
    }
  }
  return Array.from({ length: count }, (_, k) => {
    const pct = total[k] ? Math.round((valid[k] / total[k]) * 100) : 0;
    // Com menos de 1/4 do piquete visível a média não representa o piquete.
    const ok = valid[k] > 0 && pct >= 25;
    return { value: ok ? Math.round((sum[k] / valid[k]) * 1000) / 1000 : null, validPct: pct, pixels: total[k] };
  });
}

/** Porcentagem de pixels válidos dentro dos piquetes, só pela SCL. */
export function validPctFromScl(scl: ArrayLike<number>, owner: Uint16Array): number {
  let total = 0;
  let ok = 0;
  for (let i = 0; i < owner.length; i++) {
    if (!owner[i]) continue;
    total++;
    if (SCL_VALID.has(scl[i])) ok++;
  }
  return total ? Math.round((ok / total) * 100) : 0;
}

/** Cantos da janela em lon/lat, na ordem do MapLibre. */
export function windowCorners(win: UtmWindow, proj: Projection): [Position, Position, Position, Position] {
  const x1 = win.x0 + win.width * win.res;
  const y1 = win.y0 - win.height * win.res;
  return [proj.inverse([win.x0, win.y0]), proj.inverse([x1, win.y0]), proj.inverse([x1, y1]), proj.inverse([win.x0, y1])];
}

/** Índice do pixel sob (lon, lat), ou -1. */
export function pixelIndex(win: UtmWindow, proj: Projection, lon: number, lat: number): number {
  const [x, y] = proj.forward([lon, lat]);
  const col = Math.floor((x - win.x0) / win.res);
  const row = Math.floor((win.y0 - y) / win.res);
  if (col < 0 || row < 0 || col >= win.width || row >= win.height) return -1;
  return row * win.width + col;
}
