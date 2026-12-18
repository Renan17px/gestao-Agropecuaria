import { Link } from "react-router-dom";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Panel } from "@/components/ui";
import { chavePraca, escolherPraca, type PracaCotacao } from "@/lib/cotacao";
import { useCotacaoArroba } from "@/lib/useCotacao";
import { fmtBRL, fmtData, fmtNum } from "@/lib/format";
import { useLocalStorage } from "@/lib/useLocalStorage";

const preco = (v: number | null, unidade: "@" | "kg") => (v === null ? "—" : `${fmtBRL(v)}/${unidade}`);

/** Praça escolhida para a fazenda (salva no navegador) e a cotação dela. */
export function usePracaDaFazenda(farmId: string | undefined, cidade: string | null | undefined, uf: string | null | undefined) {
  const q = useCotacaoArroba();
  const [preferida, setPreferida] = useLocalStorage<string | null>(`praca-arroba:${farmId ?? ""}`, null);
  const pracas = q.data?.pracas?.pracas ?? [];
  const praca = escolherPraca(pracas, cidade, uf, preferida);
  return { q, pracas, praca, setPreferida };
}

export function CotacaoArrobaPanel({ farmId, cidade, uf }: { farmId: string | undefined; cidade: string | null | undefined; uf: string | null | undefined }) {
  const { q, pracas, praca, setPreferida } = usePracaDaFazenda(farmId, cidade, uf);
  const d = q.data;
  const ind = d?.indicador;

  const seletor = pracas.length > 0 && (
    <select
      aria-label="Praça da cotação"
      className="max-w-[11rem] rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-xs text-stone-600"
      value={praca ? chavePraca(praca) : ""}
      onChange={(e) => setPreferida(e.target.value || null)}
    >
      {!praca && <option value="">Escolha a praça</option>}
      {pracas.map((p) => (
        <option key={chavePraca(p)} value={chavePraca(p)}>{p.uf} · {p.praca}</option>
      ))}
    </select>
  );

  return (
    <Panel title="Arroba do boi na região" actions={seletor || undefined}>
      {q.isLoading ? (
        <div className="space-y-2" aria-busy="true">
          <div className="h-8 w-40 animate-pulse rounded bg-stone-100" />
          <div className="h-4 w-56 animate-pulse rounded bg-stone-100" />
        </div>
      ) : q.isError || (!d?.pracas && !ind) ? (
        <div className="space-y-2 text-sm text-stone-600">
          <p>Não deu para buscar a cotação agora. A fonte pode estar fora do ar; tente de novo mais tarde.</p>
          <button type="button" className="text-xs text-stone-500 underline hover:text-stone-800" onClick={() => q.refetch()} disabled={q.isFetching}>
            {q.isFetching ? "Buscando…" : "Tentar de novo"}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {praca ? (
            <PracaBloco p={praca} />
          ) : d?.pracas ? (
            <p className="text-sm text-stone-600">
              {uf ? <>Ainda não há praça cotada em {uf}. Escolha a mais próxima no seletor acima.</> : <>Informe o município e o estado da fazenda em <Link to="/configuracoes" className="underline">Configurações</Link>, ou escolha a praça no seletor acima.</>}
            </p>
          ) : (
            <p className="text-sm text-stone-600">As cotações por praça não responderam agora.</p>
          )}

          {ind && (
            <div className="flex items-baseline justify-between gap-3 border-t border-stone-200 pt-2.5 text-sm">
              <span className="text-stone-500">Indicador Cepea/B3 (SP)</span>
              <span className="flex items-baseline gap-2">
                <span className="numero-sm">{fmtBRL(ind.valor)}/@</span>
                {ind.variacao_pct !== null && ind.variacao_pct !== 0 && (
                  <span className={`inline-flex items-center gap-0.5 text-xs ${ind.variacao_pct > 0 ? "text-[#3f6a1f]" : "text-red-700"}`}>
                    {ind.variacao_pct > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                    {ind.variacao_pct > 0 ? "+" : ""}{fmtNum(ind.variacao_pct, 2)}%
                  </span>
                )}
              </span>
            </div>
          )}

          <p className="text-[11px] leading-snug text-stone-400">
            {d?.pracas && <>Praças: <a href={d.fonte_pracas} target="_blank" rel="noreferrer" className="underline hover:text-stone-600">Scot Consultoria</a>, fechamento de {fmtData(d.pracas.data)}. </>}
            {ind && <>Indicador: <a href={d!.fonte_indicador} target="_blank" rel="noreferrer" className="underline hover:text-stone-600">Cepea/Esalq</a>, {fmtData(ind.data)}. </>}
            Via Notícias Agrícolas.
          </p>
        </div>
      )}
    </Panel>
  );
}

function PracaBloco({ p }: { p: PracaCotacao }) {
  return (
    <div>
      <p className="text-xs text-stone-500">Boi gordo à vista · {p.uf} {p.praca}</p>
      <p className="numero mt-0.5 text-3xl">{preco(p.boi_vista, p.unidade)}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <div><dt className="text-xs text-stone-500">A prazo (30 dias)</dt><dd className="numero-sm">{preco(p.boi_prazo, p.unidade)}</dd></div>
        <div><dt className="text-xs text-stone-500">Vaca gorda à vista</dt><dd className="numero-sm">{preco(p.vaca_vista, p.unidade)}</dd></div>
      </dl>
      {p.unidade === "kg" && <p className="mt-1.5 text-xs text-stone-500">Esta praça cota por kg, não por arroba.</p>}
    </div>
  );
}
