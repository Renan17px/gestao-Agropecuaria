import { Link } from "react-router-dom";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Panel } from "@/components/ui";
import type { ArrobaRegiao } from "@/lib/arroba";
import { fmtBRL, fmtDataCurta, fmtNum } from "@/lib/format";

const UF_NOME: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AM: "Amazonas", AP: "Amapá", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MG: "Minas Gerais", MS: "Mato Grosso do Sul", MT: "Mato Grosso",
  PA: "Pará", PB: "Paraíba", PE: "Pernambuco", PI: "Piauí", PR: "Paraná", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RO: "Rondônia", RR: "Roraima", RS: "Rio Grande do Sul", SC: "Santa Catarina", SE: "Sergipe", SP: "São Paulo", TO: "Tocantins",
};
const nomeUf = (uf: string) => UF_NOME[uf] ?? uf;

/** Arroba do boi gordo da região da fazenda (Conab, preço recebido pelo produtor, semanal). */
export function CotacaoArrobaPanel({ q }: { q: { data?: ArrobaRegiao; isLoading: boolean; isError: boolean; error: unknown; isFetching: boolean; refetch: () => unknown } }) {
  const d = q.data;
  const [atual, anterior] = d?.semanas ?? [];
  const variacao = atual && anterior ? ((atual.valor_arroba - anterior.valor_arroba) / anterior.valor_arroba) * 100 : null;

  return (
    <Panel title="Arroba do boi na região">
      {q.isLoading ? (
        <div className="space-y-2" aria-busy="true">
          <div className="h-8 w-40 animate-pulse rounded bg-stone-100" />
          <div className="h-4 w-56 animate-pulse rounded bg-stone-100" />
        </div>
      ) : q.isError || !d ? (
        <div className="space-y-2 text-sm text-stone-600">
          <p>{q.error instanceof Error && q.error.message ? q.error.message : "Não deu para buscar a cotação agora."}</p>
          <button type="button" className="text-xs text-stone-500 underline hover:text-stone-800" onClick={() => q.refetch()} disabled={q.isFetching}>
            {q.isFetching ? "Buscando…" : "Tentar de novo"}
          </button>
        </div>
      ) : d.precisa_local ? (
        <p className="text-sm text-stone-600">
          Informe o município e o estado da fazenda em <Link to="/configuracoes" className="underline">Configurações</Link> para ver a arroba da região.
        </p>
      ) : !atual ? (
        <p className="text-sm text-stone-600">Sem cotação recente para {nomeUf(d.uf ?? "")}.</p>
      ) : (
        <div className="space-y-2.5">
          <div>
            <p className="text-xs text-stone-500">Boi gordo · {nomeUf(d.uf!)} · semana de {fmtDataCurta(atual.inicio)} a {fmtDataCurta(atual.fim)}</p>
            <div className="mt-0.5 flex items-baseline gap-2">
              <p className="numero text-3xl">{fmtBRL(atual.valor_arroba)}/@</p>
              {variacao !== null && Math.abs(variacao) >= 0.05 && (
                <span className={`inline-flex items-center gap-0.5 text-xs ${variacao > 0 ? "text-[#3f6a1f]" : "text-red-700"}`}>
                  {variacao > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                  {variacao > 0 ? "+" : ""}{fmtNum(variacao, 1)}% na semana
                </span>
              )}
            </div>
            {anterior && <p className="mt-0.5 text-xs text-stone-500">Semana anterior: {fmtBRL(anterior.valor_arroba)}/@</p>}
          </div>
          {d.distancia_km != null && d.uf_fazenda && (
            <p className="rounded-md bg-cal px-2.5 py-1.5 text-xs text-stone-600">
              A Conab não pesquisa o boi em {nomeUf(d.uf_fazenda)}. Mostrando {nomeUf(d.uf!)}, o estado pesquisado mais perto da fazenda (cerca de {fmtNum(d.distancia_km, 0)} km).
            </p>
          )}
          {d.aviso && <p className="text-xs text-amber-700">{d.aviso}</p>}
          <p className="text-[11px] leading-snug text-stone-400">
            Fonte: <a href="https://portaldeinformacoes.conab.gov.br/" target="_blank" rel="noreferrer" className="underline hover:text-stone-600">Conab</a>, preço recebido pelo produtor ({fmtBRL(atual.valor_kg)}/kg de carcaça; 1 @ = 15 kg). Atualiza toda semana.
          </p>
        </div>
      )}
    </Panel>
  );
}
