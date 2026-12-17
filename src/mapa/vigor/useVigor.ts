import { useQuery } from "@tanstack/react-query";
import { vigorSource, type PaddockVigor, type Scene } from "./index";
import { CLEAN_PCT, daysBetween } from "../ndvi";

export function useScenes(farmId: string | undefined) {
  return useQuery({
    queryKey: ["vigor-scenes", farmId],
    queryFn: () => vigorSource.listScenes(farmId!),
    enabled: !!farmId,
    staleTime: 10 * 60_000,
  });
}

/** Série de 12 meses de cada piquete: { [paddockId]: PaddockVigor[] na ordem das cenas }. */
export function useVigorSeries(paddockIds: string[], scenes: Scene[] | undefined) {
  const key = paddockIds.slice().sort().join(",");
  return useQuery({
    queryKey: ["vigor-series", key, scenes?.[0]?.date, scenes?.length],
    queryFn: async () => {
      const out: Record<string, PaddockVigor[]> = {};
      await Promise.all(
        paddockIds.map(async (id) => {
          out[id] = await Promise.all(scenes!.map((s) => vigorSource.getPaddockVigor(id, s.date)));
        }),
      );
      return out;
    },
    enabled: !!scenes && scenes.length > 0 && paddockIds.length > 0,
    staleTime: 10 * 60_000,
    placeholderData: (prev) => prev,
  });
}

export type Trend = "sobe" | "desce" | "estavel" | null;

/** Compara com a última medida válida feita 10 a 40 dias antes. */
export function trendAt(series: PaddockVigor[] | undefined, date: string): Trend {
  if (!series) return null;
  const idx = series.findIndex((v) => v.date === date);
  const cur = series[idx];
  if (!cur || cur.ndvi == null) return null;
  for (let i = idx - 1; i >= 0; i--) {
    const gap = daysBetween(series[i].date, date);
    if (gap < 10) continue;
    if (gap > 40) break;
    const prev = series[i].ndvi;
    if (prev == null || series[i].validPct < CLEAN_PCT) continue;
    const d = cur.ndvi - prev;
    return d > 0.03 ? "sobe" : d < -0.03 ? "desce" : "estavel";
  }
  return null;
}

/** Cena padrão: a mais recente com imagem limpa. */
export function defaultSceneDate(scenes: Scene[]): string | null {
  for (let i = scenes.length - 1; i >= 0; i--) if (scenes[i].validPct >= CLEAN_PCT) return scenes[i].date;
  return scenes[scenes.length - 1]?.date ?? null;
}
