import { useQuery } from "@tanstack/react-query";
import { callFunction } from "@/lib/db";

export interface SemanaArroba {
  inicio: string;
  fim: string;
  valor_kg: number;
  valor_arroba: number;
}

export interface ArrobaRegiao {
  precisa_local?: boolean;
  uf?: string;
  uf_fazenda?: string;
  distancia_km?: number | null;
  semanas?: SemanaArroba[];
  ufs: string[];
  aviso?: string | null;
  fonte?: string;
}

/** Arroba do boi gordo da região da fazenda (Conab, semanal), pela Edge Function cotacao-arroba. */
export function useArrobaRegiao(farmId: string | undefined, local: string) {
  return useQuery({
    queryKey: ["arroba-regiao", farmId, local],
    queryFn: () => callFunction<ArrobaRegiao>("cotacao-arroba", { farm_id: farmId }),
    enabled: !!farmId,
    staleTime: 60 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
}
