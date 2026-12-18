import { useMemo } from "react";
import { Link } from "react-router-dom";
import { BarChart3 } from "lucide-react";
import { addDays, fmtBRL, fmtDataCurta, fmtInt, fmtKg, fmtNum } from "@/lib/format";
import { EmptyState, ErrorNote, LineChart, Loading, Panel, Stat } from "@/components/ui";
import type { Confinamento } from "./contexto";
import type { ResultadoBaia } from "./calculos";

export function Resultados({ c, resultados, carregando, erro }: { c: Confinamento; resultados: Map<string, ResultadoBaia>; carregando: boolean; erro: unknown }) {
  // Consumo diário das baias nos últimos 30 dias
  const serie = useMemo(() => {
    // Até ontem: o dia de hoje ainda está em andamento.
    const fim = addDays(c.ref, -1);
    const ini = addDays(fim, -29);
    const porDia = new Map<string, number>();
    for (const t of c.tratos.data ?? []) if (t.data >= ini && t.data <= fim) porDia.set(t.data, (porDia.get(t.data) ?? 0) + Number(t.quantidade_kg));
    const out: Array<{ x: string; y: number; label: string }> = [];
    for (let i = 0; i < 30; i++) {
      const d = addDays(ini, i);
      if (porDia.has(d)) out.push({ x: d, y: porDia.get(d)!, label: fmtDataCurta(d) });
    }
    return out;
  }, [c.tratos.data, c.ref]);

  const total = useMemo(() => {
    let cab = 0, kg = 0, custo = 0, temCusto = true, ganho = 0, cabGanho = 0;
    for (const b of c.ocupadas) {
      const r = resultados.get(b.id);
      if (!r) continue;
      const n = c.cabecas(b);
      cab += n;
      kg += r.consumoTotalKg;
      if (r.custoTotal === null) temCusto = false;
      else custo += r.custoTotal;
      if (r.ganhoCab !== null) { ganho += r.ganhoCab * n; cabGanho += n; }
    }
    return { cab, kg, custo: temCusto ? custo : null, gmdMedio: null as number | null, conversao: ganho > 0 ? kg / ganho : null, ganhoCab: cabGanho ? ganho / cabGanho : null };
  }, [c, resultados]);

  if (c.carregando || carregando) return <Loading />;
  if (c.ocupadas.length === 0)
    return (
      <div className="painel">
        <EmptyState icon={<BarChart3 className="h-9 w-9" />} title="Nenhuma baia com lote" text="Os resultados aparecem quando houver lote nas baias e trato lançado." />
      </div>
    );

  return (
    <div className="space-y-5">
      <ErrorNote error={erro} />
      <div className="painel grid grid-cols-2 gap-x-6 gap-y-5 p-5 md:grid-cols-4">
        <Stat label="Trato fornecido" value={fmtKg(total.kg, 0)} sub="desde a entrada de cada lote" />
        <Stat label="Custo do trato" value={total.custo !== null ? fmtBRL(total.custo) : "—"} sub={total.custo === null ? "falta custo de algum ingrediente" : "pelo custo médio do estoque"} />
        <Stat label="Ganho médio por cabeça" value={total.ganhoCab !== null ? fmtKg(total.ganhoCab, 1) : "—"} sub="da entrada ao peso projetado" />
        <Stat label="Conversão" value={total.conversao !== null ? fmtNum(total.conversao, 2) : "—"} sub="kg de trato por kg ganho" />
      </div>

      <Panel flush title="Por baia">
        <div className="overflow-x-auto">
          <table className="tabela text-sm [&_td]:px-3 [&_th]:px-3">
            <thead>
              <tr>
                <th>Baia · lote</th>
                <th>Dias · fase</th>
                <th className="num">Cab</th>
                <th className="num">Consumo 7 dias</th>
                <th className="num">Trato total</th>
                <th className="num">Custo/cab/dia</th>
                <th className="num">Peso entrada</th>
                <th className="num">Peso projetado</th>
                <th className="num">GMD</th>
                <th className="num">Conversão</th>
                <th className="num">Custo @ produzida</th>
              </tr>
            </thead>
            <tbody>
              {c.ocupadas.map((b) => {
                const r = resultados.get(b.id);
                return (
                  <tr key={b.id}>
                    <td className="min-w-[9rem]"><span className="font-medium">{b.nome}</span> <Link to={`/lotes/${b.lot_id}`} className="text-stone-600 hover:underline">{c.lotMap.get(b.lot_id!)?.nome ?? "Lote"}</Link></td>
                    <td className="whitespace-nowrap">{fmtInt(r?.dias)} <span className="text-stone-500">· {c.fase(b)?.fase.nome ?? "—"}</span></td>
                    <td className="num">{fmtInt(c.cabecas(b))}</td>
                    <td className="num">{r?.consumoCabDia7 != null ? `${fmtNum(r.consumoCabDia7, 1)} kg/cab` : "—"}</td>
                    <td className="num">{fmtKg(r?.consumoTotalKg ?? null, 0)}</td>
                    <td className="num">{fmtBRL(r?.custoCabDia ?? null)}</td>
                    <td className="num">{fmtKg(r?.pesoEntrada ?? null, 0)}</td>
                    <td className="num">{fmtKg(r?.pesoAtual ?? null, 0)}</td>
                    <td className="num">{r?.gmd != null ? `${fmtNum(r.gmd, 2)} kg` : "—"}</td>
                    <td className="num">{fmtNum(r?.conversao ?? null, 2)}</td>
                    <td className="num">{fmtBRL(r?.custoArroba ?? null)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-stone-100 px-4 py-2.5 text-xs text-stone-500">
          Peso de entrada é a última pesagem do lote até o dia da entrada na baia (ou a primeira depois). GMD vai da entrada até a última pesagem; sem pesagem nova, não há ganho.
          Conversão em matéria natural. Custo da @ produzida = custo do trato ÷ arrobas ganhas, só alimentação.
        </p>
      </Panel>

      <Panel title="Trato fornecido por dia (30 dias até ontem)">
        {serie.length < 2 ? <p className="text-sm text-stone-500">Ainda não há dias suficientes de trato lançado nas baias.</p> : <LineChart points={serie} unit="kg" />}
      </Panel>
    </div>
  );
}
