// Leitura dos dados do confinamento (baias, dias, tratos, tarefas, pesagens).
import { useMemo } from "react";
import type { Autoria } from "@/lib/autoria";
import { supabase } from "@/lib/supabase";
import { useFarmQuery, type Feeding, type Task } from "@/lib/db";
import { CONFIG_PADRAO, type ConfigConfinamento, type Fase, type NotaEscore } from "./calculos";

export interface Baia extends Autoria {
  id: string;
  farm_id: string;
  nome: string;
  capacidade_cab: number | null;
  area_m2: number | null;
  lot_id: string | null;
  entrada_data: string | null;
  responsavel_id: string | null;
  ordem: number;
  ativo: boolean;
  observacao: string | null;
}

export interface DiaBaia extends Autoria {
  id: string;
  farm_id: string;
  pen_id: string;
  data: string;
  escore: number | null;
  escore_por: string | null;
  escore_em: string | null;
  diet_id: string | null;
  kg_programado: number | null;
  kg_sugerido: number | null;
  n_animais: number | null;
  origem: "regra" | "gestor" | null;
}

export type TratoBaia = Feeding & { pen_id: string | null; trato_num: number | null };

export type TarefaConf = Task & { pen_id: string | null; trato_num: number | null; diet_id: string | null; origem: string | null };

interface LinhaConfig {
  farm_id: string;
  tratos_pct: number[];
  fabricacao_responsavel_id: string | null;
  fases: Fase[];
  escala: NotaEscore[];
}

/** Parâmetros do confinamento. Sem linha no banco = padrões. */
export function useConfig() {
  const q = useFarmQuery<LinhaConfig | null>("feedlot_settings", (f) => supabase.from("feedlot_settings").select("*").eq("farm_id", f).maybeSingle());
  const config: ConfigConfinamento = useMemo(() => {
    const r = q.data;
    if (!r) return CONFIG_PADRAO;
    return {
      tratos_pct: (r.tratos_pct ?? CONFIG_PADRAO.tratos_pct).map(Number),
      fabricacao_responsavel_id: r.fabricacao_responsavel_id,
      fases: r.fases?.length ? r.fases : CONFIG_PADRAO.fases,
      escala: (r.escala?.length ? r.escala : CONFIG_PADRAO.escala).map((n) => ({ ...n, nota: Number(n.nota), ajuste_pct: Number(n.ajuste_pct) })).sort((a, b) => a.nota - b.nota),
    };
  }, [q.data]);
  return { ...q, config, salvo: !!q.data };
}

export const useBaias = () =>
  useFarmQuery<Baia[]>("feedlot_pens", (f) => supabase.from("feedlot_pens").select("*").eq("farm_id", f).order("ordem").order("nome"));

export const useDiasBaia = (desde: string, ate: string) =>
  useFarmQuery<DiaBaia[]>(
    "feedlot_days",
    (f) => emPaginas<DiaBaia>((de, a) => supabase.from("feedlot_days").select("*").eq("farm_id", f).gte("data", desde).lte("data", ate).order("id").range(de, a)),
    [desde, ate],
  );

/**
 * A API devolve no máximo 1.000 linhas por pedido: busca em páginas, com
 * desempate por id para não pular nem repetir linhas.
 */
async function emPaginas<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>, teto = 50_000) {
  const out: T[] = [];
  for (let de = 0; de < teto; de += 1000) {
    const { data, error } = await pagina(de, de + 999);
    if (error) return { data: null, error };
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { data: out, error: null };
}

/** Tratos lançados nas baias desde uma data. */
export const useTratosBaia = (desde: string) =>
  useFarmQuery<TratoBaia[]>(
    "feedings-baias",
    (f) => emPaginas<TratoBaia>((de, ate) => supabase.from("feedings").select("*").eq("farm_id", f).not("pen_id", "is", null).gte("data", desde).order("data").order("id").range(de, ate)),
    [desde],
  );

export const useTarefasConf = (desde: string, ate: string) =>
  useFarmQuery<TarefaConf[]>(
    "tasks-confinamento",
    (f) => emPaginas<TarefaConf>((de, a) => supabase.from("tasks").select("*").eq("farm_id", f).not("origem", "is", null).gte("data_prevista", desde).lte("data_prevista", ate).order("id").range(de, a)),
    [desde, ate],
  );

export interface LoteResumo {
  lot_id: string;
  nome: string;
  cabecas: number;
  peso_medio_kg: number | null;
}

export const useLotesResumo = () =>
  useFarmQuery<LoteResumo[]>("lot_overview-conf", (f) => supabase.from("lot_overview").select("lot_id, nome, cabecas, peso_medio_kg").eq("farm_id", f));

/** Pesagens desde uma data (individuais e por amostra), para montar a série de cada lote. */
export const usePesagensDesde = (desde: string, enabled = true) =>
  useFarmQuery<Array<{ data: string; animal_id: string | null; lot_id: string | null; peso_kg: number; n_animais: number }>>(
    "weighings-conf",
    (f) => emPaginas((de, ate) => supabase.from("weighings").select("id, data, animal_id, lot_id, peso_kg, n_animais").eq("farm_id", f).gte("data", desde).order("data").order("id").range(de, ate)),
    [desde],
    enabled,
  );
