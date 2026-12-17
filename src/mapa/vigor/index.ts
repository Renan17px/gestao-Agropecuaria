import { MockVigorSource } from "./MockVigorSource";
import type { PaddockVigorSource } from "./PaddockVigorSource";

export type { PaddockVigor, PaddockVigorSource, Scene } from "./PaddockVigorSource";

/**
 * Instância única usada pelas telas. Na etapa do Sentinel-2, troque por
 * `new SupabaseVigorSource(supabase)` (leitura de paddock_ndvi).
 */
export const vigorSource: PaddockVigorSource = new MockVigorSource();
