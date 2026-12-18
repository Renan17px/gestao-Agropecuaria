// Leitura e escrita da rotação (rule_config, medições, calibrações, planos)
// e o vigor mais recente de cada Pasto.
import { useMemo } from "react";
import type { Autoria } from "@/lib/autoria";
import { useQueries } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useFarmQuery } from "@/lib/db";
import { addDays, hoje } from "@/lib/format";
import { vigorSource } from "@/mapa/vigor";
import { useFarmArea, useScenes } from "@/mapa/vigor/useVigor";
import type { Paddock as PaddockGeo } from "@/mapa/data/paddocks";
import { regrasDaFazenda, type Calibracao, type Confianca, type MovModulo, type Regras, type TipoReta } from "./calculos";
import { buscarTudo } from "@/lib/buscarTudo";

export type StatusPlano = "pendente" | "aceito" | "ignorado" | "executado" | "cancelado";

export interface RotationPlan extends Autoria {
  id: string;
  farm_id: string;
  lot_id: string;
  paddock_id: string;
  entrada_prevista: string;
  saida_prevista: string | null;
  origem: "sugestao" | "manual";
  status: StatusPlano;
  ajustado: boolean;
  regra: string | null;
  motivo: string | null;
  imagem_data: string | null;
  ndvi: number | null;
  massa_kg_ha: number | null;
  massa_min_kg_ha: number | null;
  massa_max_kg_ha: number | null;
  confianca: Confianca | null;
  calibracao: TipoReta | null;
  dias_descanso: number | null;
  observacao: string | null;
  decidido_por: string | null;
  decidido_em: string | null;
  executado_em: string | null;
  created_at: string;
}

export interface ForageSample extends Autoria {
  id: string;
  farm_id: string;
  paddock_id: string;
  data: string;
  massa_kg_ha: number;
  metodo: "corte" | "regua" | "outro";
  ndvi: number | null;
  imagem_data: string | null;
  tipo_capim: string | null;
  capim_chave: string;
  observacao: string | null;
  created_at: string;
}

export const METODO_LABEL: Record<ForageSample["metodo"], string> = {
  corte: "Corte de amostra (quadrado)",
  regua: "Régua de pastagem",
  outro: "Outro",
};

/** Tabela ou visão que ainda não existe (migração da rotação não aplicada). */
export function faltaMigracao(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return !!e && (e.code === "PGRST205" || e.code === "42P01" || /does not exist|could not find the table|schema cache/i.test(e.message ?? ""));
}

export function useRegras() {
  const q = useFarmQuery<Array<{ chave: string; valor: number }>>("rule_config", (f) => supabase.from("rule_config").select("chave, valor").eq("farm_id", f));
  const regras: Regras = useMemo(() => regrasDaFazenda(q.data), [q.data]);
  return { regras, linhas: q.data ?? [], isLoading: q.isLoading, error: q.error, semTabela: faltaMigracao(q.error) };
}

export const useCalibracoes = () =>
  useFarmQuery<Calibracao[]>("forage_calibrations", (f) => supabase.from("forage_calibrations").select("*").eq("farm_id", f));

export const useMedicoes = () =>
  useFarmQuery<ForageSample[]>("forage_samples", (f) =>
    buscarTudo("Medições de forragem", () => supabase.from("forage_samples").select("*").eq("farm_id", f).order("data", { ascending: false }), { teto: 2000 }),
  );

/** Planos em aberto e os decididos nos últimos 12 meses. */
export const usePlanos = () =>
  useFarmQuery<RotationPlan[]>("rotation_plans", (f) =>
    buscarTudo("Planos de rotação", () => supabase
      .from("rotation_plans")
      .select("*")
      .eq("farm_id", f)
      .or(`status.in.(pendente,aceito),created_at.gte.${addDays(hoje(), -365)}`)
      .order("entrada_prevista", { ascending: false }), { teto: 2000 }),
  );

/** Trocas de Pasto dos últimos 2 anos (para o histórico de ocupação e o descanso). */
export const useTrocasDeModulo = () =>
  useFarmQuery<MovModulo[]>("movements-modulo", (f) =>
    buscarTudo("Trocas de Pasto", () => supabase
      .from("movements")
      .select("data, lot_id, paddock_origem_id, paddock_destino_id, created_at")
      .eq("farm_id", f)
      .eq("tipo", "troca_piquete")
      .gte("data", addDays(hoje(), -730))
      .order("data"), { teto: 10_000 }),
  );

// ---------------------------------------------------------------------------
// Vigor recente de cada Pasto
// ---------------------------------------------------------------------------
/** Quantas passagens recentes entram (cada uma ~1 MB na primeira vez; depois fica no navegador). */
const PASSAGENS = 5;

export interface VigorModulo {
  ndvi: number;
  validPct: number;
  data: string;
  /** Medida anterior (10+ dias antes), para tendência. */
  anterior: { ndvi: number; data: string } | null;
}

/**
 * Para cada Pasto, a imagem válida mais recente (pouca nuvem dentro dele),
 * entre as últimas passagens do Sentinel-2 com chance de estar limpas.
 */
export function useVigorModulos(paddocks: PaddockGeo[] | undefined, pctMin: number) {
  const area = useFarmArea(paddocks ?? []);
  const scenes = useScenes(area);

  const datas = useMemo(() => {
    const lista = scenes.data ?? [];
    const boas = lista.filter((s) => (s.estimated ? s.validPct >= 40 : s.validPct >= 15));
    return boas.slice(-PASSAGENS).map((s) => s.date);
  }, [scenes.data]);

  const results = useQueries({
    queries: datas.map((d) => ({
      // Mesma chave do histórico do mapa: o que um baixou, o outro reaproveita.
      queryKey: ["vigor-cena", vigorSource.kind, area?.key, d, "resumo", "ndvi"],
      queryFn: ({ signal }: { signal: AbortSignal }) => vigorSource.getSceneVigor(area!, d, "resumo", "ndvi", signal),
      enabled: !!area,
      staleTime: Infinity,
      gcTime: 30 * 60_000,
      retry: 1,
    })),
  });

  const prontas = results.filter((r) => r.isSuccess).length;
  const carregando = scenes.isLoading || results.some((r) => r.isLoading);
  const erro = scenes.error ?? results.find((r) => r.error)?.error ?? null;

  const porModulo = useMemo(() => {
    const out = new Map<string, VigorModulo>();
    if (!area) return out;
    const pontos = results
      .map((r, i) => (r.data ? { data: datas[i], stats: r.data.stats } : null))
      .filter((x): x is { data: string; stats: Record<string, { value: number | null; validPct: number }> } => !!x)
      .sort((a, b) => b.data.localeCompare(a.data));
    for (const p of area.paddocks) {
      let atual: VigorModulo | null = null;
      for (const pt of pontos) {
        const st = pt.stats[p.id];
        if (!st || st.value == null || st.validPct < pctMin) continue;
        if (!atual) atual = { ndvi: st.value, validPct: st.validPct, data: pt.data, anterior: null };
        else if (!atual.anterior && Date.parse(atual.data) - Date.parse(pt.data) >= 10 * 86_400_000) {
          atual.anterior = { ndvi: st.value, data: pt.data };
          break;
        }
      }
      if (atual) out.set(p.id, atual);
    }
    return out;
    // results muda de identidade a cada render; `prontas` resume o que importa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, datas, prontas, pctMin]);

  const ultimaPassagem = datas.at(-1) ?? null;
  return { area, scenes: scenes.data ?? [], porModulo, carregando, erro, prontas, total: datas.length, ultimaPassagem, fonte: vigorSource.kind };
}

/** NDVI do Pasto na passagem limpa mais próxima de uma data (até ±10 dias). Usado ao lançar medição. */
export async function ndviNaData(
  area: ReturnType<typeof useFarmArea>,
  scenes: Array<{ date: string; validPct: number; estimated?: boolean }>,
  paddockId: string,
  data: string,
  pctMin: number,
  fetch: <T>(key: unknown[], fn: () => Promise<T>) => Promise<T>,
): Promise<{ ndvi: number; imagem_data: string } | null> {
  if (!area) return null;
  const alvo = Date.parse(data);
  const proximas = scenes
    .filter((s) => Math.abs(Date.parse(s.date) - alvo) <= 10 * 86_400_000 && s.validPct >= 15)
    .sort((a, b) => Math.abs(Date.parse(a.date) - alvo) - Math.abs(Date.parse(b.date) - alvo))
    .slice(0, 4);
  for (const s of proximas) {
    const r = await fetch(["vigor-cena", vigorSource.kind, area.key, s.date, "resumo", "ndvi"], () => vigorSource.getSceneVigor(area, s.date, "resumo", "ndvi"));
    const st = r.stats[paddockId];
    if (st && st.value != null && st.validPct >= pctMin) return { ndvi: Math.round(st.value * 10000) / 10000, imagem_data: s.date };
  }
  return null;
}
