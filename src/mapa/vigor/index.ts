import { MockVigorSource } from "./MockVigorSource";
import { SentinelVigorSource } from "./SentinelVigorSource";
import type { PaddockVigorSource } from "./PaddockVigorSource";

export type { FarmArea, PaddockStat, PaddockVigorSource, Quality, Scene, SceneVigor, TrueColorImage, VigorGrid } from "./PaddockVigorSource";

/**
 * Instância única usada pelas telas. Padrão: passagens reais do Sentinel-2.
 * VITE_VIGOR_FONTE=simulado usa os dados simulados (testes e demonstração).
 */
export const vigorSource: PaddockVigorSource =
  import.meta.env.VITE_VIGOR_FONTE === "simulado" ? new MockVigorSource() : new SentinelVigorSource();
