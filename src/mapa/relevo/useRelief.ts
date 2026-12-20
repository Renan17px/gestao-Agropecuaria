import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Paddock } from "../data/paddocks";
import { boundsOf, pointInPolygon, type PolygonGeometry } from "../geo/geometry";
import { elevRange, loadDem, reliefStats, slopePercent, type DemGrid, type ReliefStats } from "./dem";

export interface Relief {
  grid: DemGrid;
  slope: Float32Array;
  range: [number, number];
  /** Resumo de todos os Pastos juntos. */
  farm: ReliefStats | null;
  /** Resumo por Pasto (id -> resumo). */
  byPaddock: Record<string, ReliefStats | null>;
}

/**
 * Relevo da fazenda, calculado no navegador a partir do contorno dos Pastos.
 * Só baixa quando `enabled` (quem nunca abre o 3D/relevo não paga nada).
 */
export function useRelief(paddocks: Paddock[], enabled: boolean) {
  const polys = useMemo(() => paddocks.map((p) => p.geometria as PolygonGeometry), [paddocks]);
  const b = useMemo(() => boundsOf(polys), [polys]);
  // A grade depende só da caixa (arredondada); os resumos dependem dos contornos.
  const boxKey = b ? b.flat().map((v) => v.toFixed(3)).join(",") : "";
  const demQ = useQuery({
    queryKey: ["relevo-dem", boxKey],
    queryFn: async ({ signal }) => {
      const grid = await loadDem(b!, { signal });
      return { grid, slope: slopePercent(grid), range: elevRange(grid) };
    },
    enabled: enabled && !!b,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: 1,
  });
  const relief = useMemo<Relief | null>(() => {
    const d = demQ.data;
    if (!d) return null;
    const byPaddock: Record<string, ReliefStats | null> = {};
    for (const p of paddocks) byPaddock[p.id] = reliefStats(d.grid, d.slope, [p.geometria as PolygonGeometry], pointInPolygon);
    return { ...d, farm: polys.length ? reliefStats(d.grid, d.slope, polys, pointInPolygon) : null, byPaddock };
  }, [demQ.data, paddocks, polys]);
  return { relief, loading: demQ.isFetching && !demQ.data, error: demQ.isError ? demQ.error : null, refetch: demQ.refetch };
}
