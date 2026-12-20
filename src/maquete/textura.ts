/**
 * Pintura da maquete: uma imagem do tamanho da área, desenhada em canvas, que
 * vira a "pele" do terreno. Satélite, vigor (NDVI) ou relevo, com os Pastos,
 * rios e estradas por cima.
 */
import type { DemGrid } from "@/mapa/relevo/dem";
import { latToTileY, lonToTileX, pixelMeters, tileYToLat } from "@/mapa/relevo/dem";
import type { Position, PolygonGeometry } from "@/mapa/geo/geometry";
import { labelPoint } from "@/mapa/geo/geometry";
import { INDICES, indexRgb } from "@/mapa/indices";
import type { TrueColorImage, VigorGrid } from "@/mapa/vigor";
import { SATELLITE_TILES_URL } from "@/mapa/mapConfig";
import type { OsmFeatures } from "./osm";

export type Pintura = "satelite" | "vigor" | "relevo";

export interface TextureInput {
  grid: DemGrid;
  range: [number, number];
  paddocks: Array<{ nome: string; geometria: PolygonGeometry }>;
  osm: OsmFeatures;
  ndvi: VigorGrid | null;
  trueColor: TrueColorImage | null;
  pintura: Pintura;
  nomes: boolean;
  linhas: boolean;
}

const MAX_TEX = 2048;
const TILE = 256;
const ALT = ["#2E6B4E", "#7FA65A", "#E1D98A", "#C9925A", "#8A5A3C"].map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);

/** Tamanho da textura e fator entre o pixel da grade de altitudes e o da textura. */
export function textureSize(g: DemGrid): { w: number; h: number; k: number } {
  const k = Math.max(1, Math.min(32, Math.floor(MAX_TEX / Math.max(g.width, g.height))));
  return { w: g.width * k, h: g.height * k, k };
}

/** lon/lat -> pixel da textura. */
export function texPoint(g: DemGrid, k: number, p: Position): [number, number] {
  return [(lonToTileX(p[0], g.zoom) - g.x0) * TILE * k, (latToTileY(p[1], g.zoom) - g.y0) * TILE * k];
}

/** Cor do relevo (verde no baixo, marrom no alto). */
function altitudeImage(g: DemGrid, range: [number, number], fade = 0): ImageData {
  const img = new ImageData(g.width, g.height);
  const [lo, hi] = range;
  for (let i = 0; i < g.elev.length; i++) {
    const t = Math.max(0, Math.min(1, (g.elev[i] - lo) / (hi - lo))) * (ALT.length - 1);
    const a = Math.floor(t), b = Math.min(ALT.length - 1, a + 1), f = t - a;
    for (let c = 0; c < 3; c++) {
      const v = ALT[a][c] + (ALT[b][c] - ALT[a][c]) * f;
      img.data[i * 4 + c] = v + (236 - v) * fade;
    }
    img.data[i * 4 + 3] = 255;
  }
  return img;
}

/** Desenha uma imagem georreferenciada pelos cantos (sup. esq., sup. dir., inf. dir., inf. esq.). */
function drawByCorners(ctx: CanvasRenderingContext2D, g: DemGrid, k: number, img: CanvasImageSource, iw: number, ih: number, corners: [Position, Position, Position, Position]) {
  const tl = texPoint(g, k, corners[0]), tr = texPoint(g, k, corners[1]), bl = texPoint(g, k, corners[3]);
  ctx.save();
  ctx.setTransform((tr[0] - tl[0]) / iw, (tr[1] - tl[1]) / iw, (bl[0] - tl[0]) / ih, (bl[1] - tl[1]) / ih, tl[0], tl[1]);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

/** Mosaico do satélite de fundo (o mesmo do mapa). Devolve false se não deu para baixar. */
async function drawSatellite(ctx: CanvasRenderingContext2D, g: DemGrid, k: number, signal?: AbortSignal): Promise<boolean> {
  // Zoom dos tiles: o que dá ~1 pixel de tile por pixel de textura (o mosaico vai até o 15).
  const zt = Math.min(15, g.zoom + Math.max(0, Math.floor(Math.log2(k))));
  const f = 2 ** (zt - g.zoom);
  // Em pixels de textura, um tile do zoom zt mede:
  const px = (TILE * k) / f;
  const ax = g.x0 * f, ay = g.y0 * f;
  const bx = (g.x0 + g.width / TILE) * f, by = (g.y0 + g.height / TILE) * f;
  const tiles: Array<Promise<void>> = [];
  let ok = 0;
  for (let Y = Math.floor(ay); Y < Math.ceil(by); Y++) for (let X = Math.floor(ax); X < Math.ceil(bx); X++) {
    const url = SATELLITE_TILES_URL.replace("{z}", String(zt)).replace("{x}", String(X)).replace("{y}", String(Y));
    tiles.push(
      fetch(url, { signal })
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
        .then((b) => createImageBitmap(b))
        .then((bmp) => {
          ctx.drawImage(bmp, (X - ax) * px, (Y - ay) * px, px, px);
          bmp.close();
          ok++;
        })
        .catch(() => undefined),
    );
  }
  await Promise.all(tiles);
  return ok > 0;
}

/** NDVI colorido dentro dos Pastos. */
function ndviCanvas(v: VigorGrid): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = v.width;
  c.height = v.height;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(v.width, v.height);
  for (let i = 0; i < v.values.length; i++) {
    if (!v.owner[i] || Number.isNaN(v.values[i])) continue;
    const [r, gg, b] = indexRgb(INDICES.ndvi, v.values[i]);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = gg;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

async function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = url;
  });
}

/** Pinta a textura. Devolve o canvas e se o satélite de fundo veio. */
export async function paintTexture(input: TextureInput, signal?: AbortSignal): Promise<{ canvas: HTMLCanvasElement; satelliteOk: boolean }> {
  const { grid: g } = input;
  const { w, h, k } = textureSize(g);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;

  // Fundo: relevo (sempre, para não ficar buraco se o satélite falhar)
  const alt = document.createElement("canvas");
  alt.width = g.width;
  alt.height = g.height;
  alt.getContext("2d")!.putImageData(altitudeImage(g, input.range, input.pintura === "vigor" ? 0.55 : 0), 0, 0);
  ctx.drawImage(alt, 0, 0, w, h);

  let satelliteOk = false;
  if (input.pintura === "satelite") {
    satelliteOk = await drawSatellite(ctx, g, k, signal);
    // Foto mais recente do Sentinel-2 por cima, só na área dos Pastos
    if (input.trueColor) {
      const im = await loadImage(input.trueColor.url);
      if (im) drawByCorners(ctx, g, k, im, im.naturalWidth, im.naturalHeight, input.trueColor.corners);
    }
  }
  if (input.pintura === "vigor" && input.ndvi) {
    const c = ndviCanvas(input.ndvi);
    ctx.imageSmoothingEnabled = false;
    drawByCorners(ctx, g, k, c, c.width, c.height, input.ndvi.corners);
    ctx.imageSmoothingEnabled = true;
  }

  // Larguras em metros no chão, convertidas para pixels da textura.
  const pxPerM = k / pixelMeters(tileYToLat(g.y0 + g.height / TILE / 2, g.zoom), g.zoom);
  const m = (metros: number) => Math.max(1.2, metros * pxPerM);
  const path = (pts: Position[], close: boolean) => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = texPoint(g, k, p);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    if (close) ctx.closePath();
  };

  if (input.linhas) {
    ctx.fillStyle = "#5E9CC2";
    for (const ring of input.osm.water) {
      path(ring, true);
      ctx.fill();
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const r of input.osm.roads) {
      if (!["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "track"].includes(r.cls)) continue;
      ctx.strokeStyle = r.cls === "track" ? "#B89B72" : "#D8C3A0";
      ctx.lineWidth = r.cls === "track" ? m(4) : m(8);
      path(r.line, false);
      ctx.stroke();
    }
    ctx.strokeStyle = "#3C89B8";
    for (const r of input.osm.waterways) {
      ctx.lineWidth = r.cls === "river" ? m(12) : m(5);
      path(r.line, false);
      ctx.stroke();
    }
  }

  // Pastos: contorno claro com sombra escura (lê bem sobre foto e sobre cor)
  ctx.lineJoin = "round";
  for (const p of input.paddocks) {
    path(p.geometria.coordinates[0], true);
    ctx.strokeStyle = "rgba(20,28,24,0.45)";
    ctx.lineWidth = Math.max(2.5, m(4) * 1.8);
    ctx.stroke();
    ctx.strokeStyle = "#FAFBF8";
    ctx.lineWidth = Math.max(1.2, m(4) * 0.8);
    ctx.stroke();
  }
  if (input.nomes) {
    const size = Math.round(Math.max(12, Math.min(m(40), w / 30)));
    ctx.font = `600 ${size}px "Hanken Grotesk Variable", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const p of input.paddocks) {
      const [x, y] = texPoint(g, k, labelPoint(p.geometria));
      ctx.lineWidth = size / 4;
      ctx.strokeStyle = "rgba(20,28,24,0.7)";
      ctx.strokeText(p.nome, x, y);
      ctx.fillStyle = "#FAFBF8";
      ctx.fillText(p.nome, x, y);
    }
  }
  return { canvas, satelliteOk };
}
