/**
 * Leitura de pedaços (janelas) dos arquivos GeoTIFF otimizados para nuvem
 * (COG) do Sentinel-2. O navegador baixa só os blocos internos que cobrem a
 * fazenda, por requisições de intervalo de bytes, não o arquivo de 200 MB.
 */
import { fromUrl, type GeoTIFF, type GeoTIFFImage } from "geotiff";

/** Lado do bloco Sentinel-2 em metros (10 980 pixels de 10 m). */
export const TILE_SIZE_M = 109_800;

const tiffs = new Map<string, Promise<GeoTIFF>>();

function open(href: string, signal?: AbortSignal): Promise<GeoTIFF> {
  let t = tiffs.get(href);
  if (!t) {
    // Blocos de 64 KB: o cabeçalho e a tabela de blocos vêm numa requisição só
    // (sem isso a biblioteca faz uma requisição de 4 bytes por valor).
    // (a tipagem da biblioteca não lista blockSize/cacheSize, mas remote.js os repassa ao BlockedSource)
    t = fromUrl(href, { allowFullFile: false, blockSize: 65_536, cacheSize: 48 } as Parameters<typeof fromUrl>[1], signal);
    t.catch(() => tiffs.delete(href));
    tiffs.set(href, t);
    // Guarda poucos arquivos abertos; os blocos lidos ficam no cache do navegador.
    if (tiffs.size > 16) tiffs.delete(tiffs.keys().next().value!);
  }
  return t;
}

export interface CogLevel {
  image: GeoTIFFImage;
  /** Lado do pixel deste nível, em metros. */
  res: number;
  /** Canto superior esquerdo do bloco, em metros UTM. */
  originX: number;
  originY: number;
  width: number;
  height: number;
}

/**
 * Nível (resolução) do arquivo mais próximo de `targetRes` sem passar dele.
 * Nível 0 é a resolução cheia; cada nível seguinte tem a metade dos pixels.
 */
export async function openLevel(href: string, targetRes: number, signal?: AbortSignal): Promise<CogLevel> {
  const tiff = await open(href, signal);
  const base = await tiff.getImage(0);
  const [originX, originY] = base.getOrigin();
  const count = await tiff.getImageCount();
  let chosen = base;
  for (let i = 1; i < count; i++) {
    const img = await tiff.getImage(i);
    if (TILE_SIZE_M / img.getWidth() <= targetRes + 1e-6) chosen = img;
    else break;
  }
  return { image: chosen, res: TILE_SIZE_M / chosen.getWidth(), originX, originY, width: chosen.getWidth(), height: chosen.getHeight() };
}

export async function readWindow(
  level: CogLevel,
  win: { left: number; top: number; right: number; bottom: number },
  signal?: AbortSignal,
): Promise<ArrayLike<number>> {
  const r = await level.image.readRasters({ window: [win.left, win.top, win.right, win.bottom], samples: [0], interleave: true, signal });
  return r as unknown as ArrayLike<number>;
}

/** Leitura RGB (as 3 bandas juntas, intercaladas). */
export async function readWindowRgb(
  level: CogLevel,
  win: { left: number; top: number; right: number; bottom: number },
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const r = await level.image.readRasters({ window: [win.left, win.top, win.right, win.bottom], interleave: true, signal });
  return r as unknown as Uint8Array;
}
