import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { PolygonGeometry } from "../geo/geometry";

export type PaddockStatus = "ativo" | "em_reforma" | "inativo";

export const STATUS_LABEL: Record<PaddockStatus, string> = {
  ativo: "Em uso",
  em_reforma: "Em reforma",
  inativo: "Fora de uso",
};

export interface Paddock {
  id: string;
  farm_id: string;
  nome: string;
  area_ha: number;
  tipo_capim: string | null;
  status: PaddockStatus;
  is_exemplo: boolean;
  geometria: PolygonGeometry;
}

export interface PaddockInput {
  id?: string;
  nome: string;
  geometria: PolygonGeometry;
  tipo_capim: string | null;
  status: PaddockStatus;
  is_exemplo?: boolean;
}

/** Lote ocupando o piquete (visão lot_overview, criada pela parte de rebanho). */
export interface PaddockLot {
  lot_id: string;
  nome: string;
  paddock_id: string;
  paddock_desde: string | null;
  cabecas: number | null;
}

/** Erro de tabela/visão que ainda não existe (migração não aplicada). */
function isMissingRelation(err: { code?: string; message?: string } | null): boolean {
  return !!err && (err.code === "PGRST205" || err.code === "42P01" || /does not exist|could not find the table/i.test(err.message ?? ""));
}

export class MissingTableError extends Error {}

async function listPaddocks(farmId: string): Promise<Paddock[]> {
  const { data, error } = await supabase
    .from("paddocks_geo")
    .select("id, farm_id, nome, area_ha, tipo_capim, status, is_exemplo, geometria")
    .eq("farm_id", farmId)
    .order("nome");
  if (isMissingRelation(error)) {
    throw new MissingTableError("A tabela de módulos ainda não existe no banco. Aplique a migração 20261217180000_piquetes.sql no Supabase.");
  }
  if (error) throw error;
  return (data ?? []).map((p) => ({ ...p, area_ha: Number(p.area_ha) })) as Paddock[];
}

async function listPaddockLots(farmId: string): Promise<PaddockLot[]> {
  const { data, error } = await supabase
    .from("lot_overview")
    .select("lot_id, nome, paddock_id, paddock_desde, cabecas")
    .eq("farm_id", farmId)
    .not("paddock_id", "is", null);
  // Antes da parte de rebanho entrar, a visão não existe: todos ficam "em descanso".
  if (isMissingRelation(error)) return [];
  if (error) throw error;
  return (data ?? []) as PaddockLot[];
}

// Chave própria: ["paddocks", farmId] é a lista simples (sem geometria) das
// telas de rebanho. Dividir a mesma chave fazia o mapa receber linhas sem
// polígono ao chegar pelo menu e a tela ficava em branco.
const geoKey = (farmId: string | undefined) => ["paddocks-geo", farmId] as const;

/** Depois de gravar ou apagar, atualiza o mapa e as listas das outras telas. */
function refreshPaddocks(qc: ReturnType<typeof useQueryClient>, farmId: string | undefined) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: geoKey(farmId) }),
    qc.invalidateQueries({ queryKey: ["paddocks", farmId] }),
  ]);
}

export function usePaddocks(farmId: string | undefined) {
  return useQuery({
    queryKey: geoKey(farmId),
    queryFn: () => listPaddocks(farmId!),
    enabled: !!farmId,
    retry: (count, err) => !(err instanceof MissingTableError) && count < 1,
  });
}

export function usePaddockLots(farmId: string | undefined) {
  return useQuery({
    queryKey: ["paddock-lots", farmId],
    queryFn: () => listPaddockLots(farmId!),
    enabled: !!farmId,
  });
}

export function useSavePaddock(farmId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: PaddockInput) => {
      const { data, error } = await supabase.rpc("save_paddock", {
        p_farm_id: farmId,
        p_nome: input.nome,
        p_geometria: input.geometria,
        p_tipo_capim: input.tipo_capim,
        p_status: input.status,
        p_id: input.id ?? null,
        p_is_exemplo: input.is_exemplo ?? false,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => refreshPaddocks(qc, farmId),
  });
}

export function useSavePaddocks(farmId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    /** Grava vários (importação ou exemplos). Para no primeiro erro e diz qual. */
    mutationFn: async (inputs: PaddockInput[]) => {
      const ids: string[] = [];
      for (const input of inputs) {
        const { data, error } = await supabase.rpc("save_paddock", {
          p_farm_id: farmId,
          p_nome: input.nome,
          p_geometria: input.geometria,
          p_tipo_capim: input.tipo_capim,
          p_status: input.status,
          p_id: null,
          p_is_exemplo: input.is_exemplo ?? false,
        });
        if (error) throw new Error(`${input.nome}: ${error.message}`);
        ids.push(data as string);
      }
      return ids;
    },
    onSettled: () => refreshPaddocks(qc, farmId),
  });
}

export function useDeletePaddock(farmId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, count } = await supabase.from("paddocks").delete({ count: "exact" }).eq("id", id).eq("farm_id", farmId!);
      if (error) throw error;
      if (!count) throw new Error("Só o dono ou o gerente da fazenda pode apagar módulos.");
    },
    onSuccess: () => refreshPaddocks(qc, farmId),
  });
}

export function useDeleteExamples(farmId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error, count } = await supabase
        .from("paddocks")
        .delete({ count: "exact" })
        .eq("farm_id", farmId!)
        .eq("is_exemplo", true);
      if (error) throw error;
      if (!count) throw new Error("Só o dono ou o gerente da fazenda pode apagar os módulos de exemplo.");
      return count;
    },
    onSuccess: () => refreshPaddocks(qc, farmId),
  });
}
