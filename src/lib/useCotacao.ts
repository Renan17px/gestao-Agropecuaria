import { useQuery } from "@tanstack/react-query";
import { callFunction } from "@/lib/db";
import type { CotacaoArroba } from "@/lib/cotacao";

/** Cotação da arroba (praças + indicador Cepea), guardada 30 min no navegador. */
export function useCotacaoArroba() {
  return useQuery({
    queryKey: ["cotacao-arroba"],
    queryFn: () => callFunction<CotacaoArroba>("cotacao-arroba", {}),
    staleTime: 30 * 60 * 1000,
    gcTime: 2 * 60 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
}
