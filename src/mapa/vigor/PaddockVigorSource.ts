/**
 * Fonte de vigor (NDVI) dos piquetes.
 *
 * As telas do mapa usam SÓ esta interface. Implementações:
 *   - SentinelVigorSource (padrão): passagens reais do Sentinel-2 (nível L2A),
 *     lidas direto do acervo aberto na AWS, pixel a pixel, no navegador.
 *   - MockVigorSource: dados simulados, para testes e demonstração
 *     (VITE_VIGOR_FONTE=simulado).
 *
 * Próximo passo natural: uma Edge Function que faz a mesma conta no servidor,
 * grava a média de cada piquete em paddock_ndvi e deixa o histórico pronto.
 * As telas não mudam.
 */
import type { PolygonGeometry, Position } from "../geo/geometry";
import type { IndexId } from "../indices";

/** Área da fazenda: os piquetes que entram na conta. */
export interface FarmArea {
  /** Chave estável: muda quando algum contorno muda. */
  key: string;
  paddocks: Array<{ id: string; geometria: PolygonGeometry }>;
}

/** Uma passagem do satélite sobre a fazenda. */
export interface Scene {
  /** Data da passagem, "AAAA-MM-DD" (UTC). */
  date: string;
  /** Porcentagem de pixels válidos (sem nuvem nem sombra) nos piquetes, 0 a 100. */
  validPct: number;
  /** true enquanto validPct vem da nuvem do bloco inteiro da imagem, ainda sem conferir só a fazenda. */
  estimated?: boolean;
}

/** Média de um índice num piquete, numa passagem. */
export interface PaddockStat {
  /** Valor médio do índice no piquete. null quando a nuvem não deixou medir. */
  value: number | null;
  /** Porcentagem de pixels válidos dentro do piquete, 0 a 100. */
  validPct: number;
}

/** Valores ponto a ponto de uma passagem, recortados na área da fazenda. */
export interface VigorGrid {
  width: number;
  height: number;
  /** Valor do índice em cada pixel, linha a linha de cima para baixo. NaN = sem leitura (nuvem, sombra, fora da imagem). */
  values: Float32Array;
  /** Para cada pixel: posição do piquete em FarmArea.paddocks + 1; 0 = fora dos piquetes. */
  owner: Uint16Array;
  /** Cantos em lon/lat na ordem do MapLibre: superior esquerdo, superior direito, inferior direito, inferior esquerdo. */
  corners: [Position, Position, Position, Position];
  /** Lado do pixel em metros. */
  resolution: number;
  /** Índice do pixel sob o ponto (lon, lat), ou -1 fora da grade. */
  pixelAt(lon: number, lat: number): number;
}

export interface SceneVigor {
  date: string;
  index: IndexId;
  stats: Record<string, PaddockStat>;
  /** null quando a fonte não tem valores ponto a ponto (dados simulados). */
  grid: VigorGrid | null;
}

/** Foto em cor natural da passagem, já recortada em volta da fazenda. */
export interface TrueColorImage {
  /** Endereço da imagem (blob:). */
  url: string;
  corners: [Position, Position, Position, Position];
}

/** "detalhe": resolução máxima útil (mapa ponto a ponto). "resumo": mais leve, só para médias (histórico). */
export type Quality = "detalhe" | "resumo";

export interface PaddockVigorSource {
  readonly kind: "sentinel" | "simulado";
  /** Passagens dos últimos 12 meses, da mais antiga para a mais nova. */
  listScenes(area: FarmArea, signal?: AbortSignal): Promise<Scene[]>;
  /**
   * Confere, passagem a passagem, quanto da fazenda estava sem nuvem (troca as
   * estimativas por valores medidos). Chama onScene a cada passagem conferida.
   */
  refineScenes?(area: FarmArea, scenes: Scene[], onScene: (date: string, validPct: number) => void, signal?: AbortSignal): Promise<void>;
  /** Um índice (NDVI por padrão) em todos os piquetes numa passagem. */
  getSceneVigor(area: FarmArea, date: string, quality: Quality, index?: IndexId, signal?: AbortSignal): Promise<SceneVigor>;
  /** Foto em cor natural da passagem (null se a fonte não tem foto). */
  getTrueColor?(area: FarmArea, date: string, signal?: AbortSignal): Promise<TrueColorImage | null>;
}
