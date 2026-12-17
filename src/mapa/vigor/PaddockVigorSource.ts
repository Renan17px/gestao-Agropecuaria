/**
 * Fonte de vigor (NDVI) dos piquetes.
 *
 * Todas as telas do mapa usam SÓ esta interface. Hoje a implementação é a
 * MockVigorSource (dados simulados). A próxima etapa (Sentinel-2) troca a
 * implementação por uma que lê a tabela paddock_ndvi do Supabase, sem mexer
 * nas telas: basta trocar a instância em ./index.ts.
 */

/** Uma passagem do satélite sobre a fazenda. */
export interface Scene {
  /** Data da passagem, "AAAA-MM-DD" (UTC). */
  date: string;
  /** Porcentagem de pixels válidos (sem nuvem nem sombra) na fazenda, 0 a 100. */
  validPct: number;
}

/** Vigor de um piquete numa passagem. */
export interface PaddockVigor {
  paddockId: string;
  date: string;
  /** NDVI médio do piquete, de -1 a 1. null quando a nuvem não deixou medir. */
  ndvi: number | null;
  /** Porcentagem de pixels válidos dentro do piquete, 0 a 100. */
  validPct: number;
}

export interface PaddockVigorSource {
  /** Passagens dos últimos 12 meses, da mais antiga para a mais nova. */
  listScenes(farmId: string): Promise<Scene[]>;
  /** Vigor de um piquete numa data de passagem. */
  getPaddockVigor(paddockId: string, sceneDate: string): Promise<PaddockVigor>;
}
