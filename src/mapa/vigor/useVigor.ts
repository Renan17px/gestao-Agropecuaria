import { useEffect, useMemo, useRef } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { vigorSource, type FarmArea, type PaddockStat, type Scene, type SceneVigor } from "./index";
import { CLEAN_PCT, daysBetween } from "../ndvi";
import type { Paddock } from "../data/paddocks";
import type { IndexId } from "../indices";

/** Hash FNV-1a curto, para a chave da área mudar quando um contorno muda. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function useFarmArea(paddocks: Paddock[]): FarmArea | null {
  return useMemo(() => {
    if (!paddocks.length) return null;
    const list = [...paddocks].sort((a, b) => a.id.localeCompare(b.id)).map((p) => ({ id: p.id, geometria: p.geometria }));
    return { key: hash(JSON.stringify(list)), paddocks: list };
  }, [paddocks]);
}

const scenesKey = (area: FarmArea | null) => ["vigor-cenas", vigorSource.kind, area?.key] as const;

/**
 * Passagens dos últimos 12 meses. As mais recentes já vêm conferidas; as
 * outras são conferidas em segundo plano e a linha do tempo se ajusta.
 */
export function useScenes(area: FarmArea | null) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: scenesKey(area),
    queryFn: ({ signal }) => vigorSource.listScenes(area!, signal),
    enabled: !!area,
    staleTime: 30 * 60_000,
    retry: 1,
  });
  const dataRef = useRef(q.data);
  dataRef.current = q.data;

  useEffect(() => {
    const scenes = dataRef.current;
    if (!area || !scenes || !vigorSource.refineScenes || !scenes.some((s) => s.estimated)) return;
    const ctl = new AbortController();
    let pending: Record<string, number> = {};
    let timer = 0;
    const flush = () => {
      const p = pending;
      pending = {};
      if (!Object.keys(p).length) return;
      qc.setQueryData<Scene[]>(scenesKey(area), (old) => old?.map((s) => (s.date in p ? { date: s.date, validPct: p[s.date] } : s)));
    };
    void vigorSource
      .refineScenes(
        area,
        scenes,
        (date, pct) => {
          pending[date] = pct;
          window.clearTimeout(timer);
          timer = window.setTimeout(flush, 400);
        },
        ctl.signal,
      )
      .then(flush);
    return () => {
      ctl.abort();
      window.clearTimeout(timer);
    };
  }, [area, q.isSuccess, qc]);

  return q;
}

/** Um índice (NDVI por padrão) em todos os piquetes na data, ponto a ponto quando a fonte permite. */
export function useSceneVigor(area: FarmArea | null, date: string | null, index: IndexId = "ndvi", enabled = true) {
  return useQuery({
    queryKey: ["vigor-cena", vigorSource.kind, area?.key, date, "detalhe", index],
    queryFn: ({ signal }) => vigorSource.getSceneVigor(area!, date!, "detalhe", index, signal),
    enabled: enabled && !!area && !!date,
    staleTime: Infinity,
    gcTime: 15 * 60_000,
    retry: 1,
    placeholderData: (prev) => prev,
  });
}

export function useTrueColor(area: FarmArea | null, date: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["cor-natural", vigorSource.kind, area?.key, date],
    queryFn: ({ signal }) => vigorSource.getTrueColor!(area!, date!, signal),
    enabled: enabled && !!area && !!date && !!vigorSource.getTrueColor,
    staleTime: Infinity,
    gcTime: 15 * 60_000,
    retry: 1,
    placeholderData: (prev) => prev,
  });
}

/** Quantas imagens limpas entram no histórico (cada uma custa ~1,5 MB na primeira vez). */
const HISTORY_SCENES = 8;

export interface HistoryPoint {
  date: string;
  ndvi: number | null;
  validPct: number;
}

/**
 * Histórico do vigor: as últimas imagens limpas até a data escolhida, numa
 * resolução mais leve. Nos dados simulados entram todas as passagens.
 */
export function useHistory(area: FarmArea | null, scenes: Scene[] | undefined, date: string | null, current: SceneVigor | undefined) {
  const dates = useMemo(() => {
    if (!scenes || !date) return [];
    if (vigorSource.kind === "simulado") return scenes.map((s) => s.date);
    const upTo = scenes.filter((s) => s.date < date && !s.estimated && s.validPct >= CLEAN_PCT);
    return upTo.slice(-HISTORY_SCENES).map((s) => s.date);
  }, [scenes, date]);

  const results = useQueries({
    queries: dates.map((d) => ({
      queryKey: ["vigor-cena", vigorSource.kind, area?.key, d, "resumo", "ndvi"],
      queryFn: ({ signal }: { signal: AbortSignal }) => vigorSource.getSceneVigor(area!, d, "resumo", "ndvi", signal),
      enabled: !!area,
      staleTime: Infinity,
      gcTime: 15 * 60_000,
      retry: 0,
    })),
  });

  const loaded = results.filter((r) => r.isSuccess).length;
  const loading = results.some((r) => r.isLoading);
  const series = useMemo(() => {
    const out: Record<string, HistoryPoint[]> = {};
    if (!area) return out;
    const points: Array<{ date: string; stats: Record<string, PaddockStat> }> = [];
    results.forEach((r, i) => r.data && points.push({ date: dates[i], stats: r.data.stats }));
    if (current && date && !points.some((p) => p.date === date)) points.push({ date, stats: current.stats });
    points.sort((a, b) => a.date.localeCompare(b.date));
    for (const p of area.paddocks) out[p.id] = points.map((pt) => ({ date: pt.date, ndvi: pt.stats[p.id]?.value ?? null, validPct: pt.stats[p.id]?.validPct ?? 0 }));
    return out;
    // results muda de identidade a cada render; `loaded` resume o que importa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, dates, loaded, current, date]);

  return { series, loading, total: dates.length, loaded };
}

export type Trend = "sobe" | "desce" | "estavel" | null;

/** Compara com a última medida válida feita 10 a 40 dias antes. */
export function trendAt(series: HistoryPoint[] | undefined, date: string): Trend {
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

/** Cena padrão: a mais recente com imagem limpa (já conferida). */
export function defaultSceneDate(scenes: Scene[]): string | null {
  for (let i = scenes.length - 1; i >= 0; i--) if (!scenes[i].estimated && scenes[i].validPct >= CLEAN_PCT) return scenes[i].date;
  return scenes[scenes.length - 1]?.date ?? null;
}
