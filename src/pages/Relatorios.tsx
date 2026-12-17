import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { useActiveAnimals, useFarmQuery, useLots, usePaddocks, useSettings, DEFAULT_SETTINGS, byId } from "@/lib/db";
import { useLotStats } from "@/lib/lotes";
import { addDays, fmtData, fmtKg, fmtNum, fmtPct, hoje } from "@/lib/format";
import { CATEGORIAS, CATEGORIA_LABEL, SISTEMA_LABEL, arrobas, lotacao, projecaoAbate, unidadesAnimais } from "@/lib/pecuaria";
import { baixarCsv } from "@/lib/csv";
import { Bars, Loading, PageHeader, Panel, Stat, Table } from "@/components/ui";

export function Relatorios() {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const animais = useActiveAnimals();
  const lots = useLots();
  const paddocks = usePaddocks();
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const { stats, isLoading } = useLotStats();
  const lotMap = byId(lots.data);
  const padMap = byId(paddocks.data);

  const ano = useFarmQuery<{ mov: Array<{ tipo: string; quantidade: number }>; repro: Array<{ tipo: string; resultado: string | null }> }>("indicadores", async (f) => {
    const desde = addDays(hoje(), -365);
    const [m, r] = await Promise.all([
      supabase.from("movements").select("tipo, quantidade").eq("farm_id", f).gte("data", desde).in("tipo", ["compra", "nascimento", "venda", "morte"]).limit(50000),
      supabase.from("repro_events").select("tipo, resultado").eq("farm_id", f).gte("data", desde).limit(50000),
    ]);
    if (m.error || r.error) return { data: null, error: m.error || r.error };
    return { data: { mov: m.data ?? [], repro: r.data ?? [] }, error: null };
  });

  // Inventário: categoria x lote (cabeças sem brinco entram numa linha própria)
  const inventario = useMemo(() => {
    const porCat = new Map<string, number>();
    for (const a of animais.data ?? []) porCat.set(a.categoria, (porCat.get(a.categoria) ?? 0) + 1);
    const semBrinco = (lots.data ?? []).reduce((s, l) => s + l.cabecas_sem_brinco, 0);
    return { porCat, semBrinco, total: (animais.data?.length ?? 0) + semBrinco };
  }, [animais.data, lots.data]);

  const ind = useMemo(() => {
    const soma = (t: string) => (ano.data?.mov ?? []).filter((m) => m.tipo === t).reduce((s, m) => s + m.quantidade, 0);
    const vendas = soma("venda");
    const mortes = soma("morte");
    const nasc = soma("nascimento");
    const total = inventario.total;
    // Rebanho de referência: o atual mais o que saiu no período (aproximação simples do rebanho médio).
    const base = total + vendas + mortes;
    const vacas = (inventario.porCat.get("vaca") ?? 0) + (inventario.porCat.get("novilha") ?? 0);
    const diag = (ano.data?.repro ?? []).filter((r) => r.tipo === "diagnostico");
    return {
      vendas,
      mortes,
      nasc,
      mortalidade: base > 0 ? (mortes / base) * 100 : null,
      desfrute: base > 0 ? (vendas / base) * 100 : null,
      natalidade: vacas > 0 ? (nasc / vacas) * 100 : null,
      prenhez: diag.length ? (diag.filter((d) => d.resultado === "prenhe").length / diag.length) * 100 : null,
    };
  }, [ano.data, inventario]);

  const desempenho = (lots.data ?? []).map((l) => {
    const s = stats.get(l.id);
    const pad = l.paddock_id ? padMap.get(l.paddock_id) : null;
    const ua = unidadesAnimais(s?.pesoTotal ?? null, cfg.peso_ua_kg);
    const proj = projecaoAbate(s?.serie.at(-1) ?? null, s?.gmd ?? null, l.peso_alvo_kg);
    return { l, s, pad, ua, lotacao: lotacao(ua, pad?.area_ha ?? null), arr: arrobas(s?.pesoTotal ?? null, cfg.rendimento_carcaca_pct), proj };
  });

  if (animais.isLoading || lots.isLoading || isLoading) return <Loading />;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Relatórios" description="Inventário, desempenho e indicadores do rebanho. Todos podem ser baixados em CSV para abrir no Excel." />

      <Panel
        title="Inventário do rebanho"
        actions={
          <button
            className="btn-secondary btn-sm"
            onClick={() =>
              baixarCsv(`inventario-${hoje()}`, ["Brinco", "Categoria", "Sexo", "Raça", "Nascimento", "Lote"], [
                ...(animais.data ?? []).map((a) => [a.brinco, CATEGORIA_LABEL[a.categoria], a.sexo, a.raca, fmtData(a.nascimento), a.lot_id ? lotMap.get(a.lot_id)?.nome : ""]),
                ...(lots.data ?? []).filter((l) => l.cabecas_sem_brinco > 0).map((l) => [`(${l.cabecas_sem_brinco} sem brinco)`, l.categoria ?? "", "", "", "", l.nome]),
              ])
            }
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
        }
      >
        <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
          <div>
            <p className="numero text-5xl">{inventario.total.toLocaleString("pt-BR")}</p>
            <p className="mt-1 text-sm text-stone-500">cabeças em {fmtData(hoje())}</p>
            {inventario.semBrinco > 0 && <p className="mt-3 text-sm text-stone-600">{inventario.semBrinco.toLocaleString("pt-BR")} delas sem brinco, contadas nos lotes.</p>}
          </div>
          <Bars
            rows={[
              ...CATEGORIAS.filter((c) => inventario.porCat.get(c)).map((c) => ({ label: CATEGORIA_LABEL[c], value: inventario.porCat.get(c)!, tone: "pasto" as const })),
              ...(inventario.semBrinco ? [{ label: "Sem brinco", value: inventario.semBrinco, tone: "ouro" as const }] : []),
            ]}
          />
        </div>
      </Panel>

      <Panel title="Indicadores dos últimos 12 meses">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
          <Stat label="Taxa de desfrute" value={fmtPct(ind.desfrute, 1)} sub={`${ind.vendas} cabeças vendidas`} tone="ouro" />
          <Stat label="Mortalidade" value={fmtPct(ind.mortalidade, 1)} sub={`${ind.mortes} mortes`} tone={ind.mortes > 0 ? "perigo" : undefined} />
          <Stat label="Natalidade" value={fmtPct(ind.natalidade, 0)} sub={`${ind.nasc} nascimentos / vacas e novilhas`} tone="pasto" />
          <Stat label="Taxa de prenhez" value={fmtPct(ind.prenhez, 0)} sub="nos diagnósticos do período" tone="pasto" />
        </div>
        <p className="mt-4 text-xs text-stone-500">Desfrute e mortalidade usam como base o rebanho atual mais o que saiu no período. São uma aproximação; com mais histórico o cálculo passa a usar o rebanho médio.</p>
      </Panel>

      <Panel
        title="Desempenho por lote"
        flush
        actions={
          <button
            className="btn-secondary btn-sm"
            onClick={() =>
              baixarCsv(`desempenho-lotes-${hoje()}`, ["Lote", "Sistema", "Piquete", "Cabeças", "Peso médio (kg)", "GMD (kg/dia)", "Arrobas", "UA", "UA/ha", "Peso-alvo (kg)", "Saída prevista"], desempenho.map((d) => [d.l.nome, SISTEMA_LABEL[d.l.sistema], d.pad?.nome ?? "", d.s?.cabecas ?? 0, d.s?.pesoMedio ? Math.round(d.s.pesoMedio) : null, d.s?.gmd !== null && d.s?.gmd !== undefined ? Math.round(d.s.gmd * 1000) / 1000 : null, d.arr ? Math.round(d.arr * 10) / 10 : null, d.ua ? Math.round(d.ua * 10) / 10 : null, d.lotacao ? Math.round(d.lotacao * 100) / 100 : null, d.l.peso_alvo_kg, d.proj ? fmtData(d.proj.data) : ""]))
            }
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
        }
      >
        <Table head={<tr><th>Lote</th><th className="num">Cabeças</th><th className="num">Peso médio</th><th className="num">GMD</th><th className="num hidden sm:table-cell">Arrobas</th><th className="num hidden md:table-cell">UA/ha</th><th className="num">Saída prevista</th></tr>}>
          {desempenho.map((d) => (
            <tr key={d.l.id}>
              <td><Link to={`/lotes/${d.l.id}`} className="font-medium hover:underline">{d.l.nome}</Link></td>
              <td className="num">{d.s?.cabecas ?? 0}</td>
              <td className="num">{fmtKg(d.s?.pesoMedio, 0)}</td>
              <td className={`num numero-sm ${(d.s?.gmd ?? 0) < 0 ? "text-red-700" : ""}`}>{d.s?.gmd !== null && d.s?.gmd !== undefined ? fmtNum(d.s.gmd, 3) : "—"}</td>
              <td className="num hidden sm:table-cell">{fmtNum(d.arr, 1)}</td>
              <td className="num hidden md:table-cell">{fmtNum(d.lotacao, 2)}</td>
              <td className="num">{d.proj ? fmtData(d.proj.data) : "—"}</td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Panel title="Outros relatórios">
        <ul className="grid gap-2 text-sm sm:grid-cols-3">
          <li><Link className="underline decoration-stone-300 underline-offset-2 hover:decoration-stone-700" to="/movimentacoes">Movimentações (entradas, saídas, trocas)</Link></li>
          <li><Link className="underline decoration-stone-300 underline-offset-2 hover:decoration-stone-700" to="/manejo">Agenda sanitária e reprodução</Link></li>
          {gestor && <li><Link className="underline decoration-stone-300 underline-offset-2 hover:decoration-stone-700" to="/financeiro?aba=lotes">Resultado por lote e lançamentos</Link></li>}
        </ul>
      </Panel>
    </div>
  );
}
