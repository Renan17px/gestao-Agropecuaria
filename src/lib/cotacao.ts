// Cotação da arroba do boi (tela inicial): tipos e escolha da praça mais próxima da fazenda.
// A busca fica em useCotacao.ts (Edge Function "cotacao-arroba").
import { normalizar, type CotacaoIndicador, type CotacaoPracas, type PracaCotacao } from "../../supabase/functions/_shared/cotacoes";

export type { PracaCotacao };

export interface CotacaoArroba {
  pracas: CotacaoPracas | null;
  indicador: CotacaoIndicador | null;
  erro_pracas?: string;
  erro_indicador?: string;
  fonte_pracas: string;
  fonte_indicador: string;
  buscado_em: string;
}

export const chavePraca = (p: Pick<PracaCotacao, "uf" | "praca">) => `${p.uf} ${p.praca}`;

/** "C. Grande" casa com "Campo Grande"; "B.Horizonte" com "Belo Horizonte". */
function nomeCasa(praca: string, cidade: string): boolean {
  const p = normalizar(praca).split(" ");
  const c = normalizar(cidade).split(" ");
  if (!p.length || p.length !== c.length) return normalizar(praca) === normalizar(cidade);
  return p.every((t, i) => c[i].startsWith(t));
}

/**
 * Praça para a fazenda: a escolhida antes (se ainda existir); senão a que tem o nome
 * da cidade; senão a primeira praça do estado. Sem estado conhecido, nenhuma.
 */
export function escolherPraca(pracas: PracaCotacao[], cidade: string | null | undefined, uf: string | null | undefined, preferida?: string | null): PracaCotacao | null {
  if (preferida) {
    const p = pracas.find((x) => chavePraca(x) === preferida);
    if (p) return p;
  }
  const doEstado = uf ? pracas.filter((p) => p.uf === uf.toUpperCase()) : [];
  if (cidade) {
    const p = doEstado.find((x) => nomeCasa(x.praca, cidade));
    if (p) return p;
  }
  return doEstado.find((p) => p.unidade === "@") ?? doEstado[0] ?? null;
}
