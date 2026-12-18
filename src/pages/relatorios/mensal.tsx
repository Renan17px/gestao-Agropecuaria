// Relatórios mês a mês: custos, resultado, movimentações e ganho de peso.
import { useMemo, useState } from "react";
import { useLots } from "@/lib/db";
import { useLotStats } from "@/lib/lotes";
import { fmtBRL, fmtInt, fmtNum } from "@/lib/format";
import { CATS_DESPESA, LANC_CAT_LABEL, MOV_LABEL, type TipoMov } from "@/lib/pecuaria";
import { Loading, Panel, Table } from "@/components/ui";
import { MESES_CURTOS, anoDe, anosDisponiveis, ganhoPorMes, mesDe, soma, useLancamentos, useRelBase, useSeries } from "./base";
import { AnoSelect, BarraFina, ColunasMes, Indicadores, Relatorio } from "./ui";

const brlCurto = (n: number) => (Math.abs(n) >= 10000 ? `R$ ${fmtNum(n / 1000, 0)} mil` : fmtBRL(n));

// ---------------------------------------------------------------------------
// Custos por mês
// ---------------------------------------------------------------------------
export function CustosMes() {
  const lanc = useLancamentos(true);
  const anos = anosDisponiveis((lanc.data ?? []).map((t) => t.data));
  const [ano, setAno] = useState(anos[0]);
  const desp = (lanc.data ?? []).filter((t) => t.tipo === "despesa" && anoDe(t.data) === ano);
  const porMes = MESES_CURTOS.map((_, i) => soma(desp.filter((t) => mesDe(t.data) === i).map((t) => Number(t.valor))));
  const cats = CATS_DESPESA.map((c) => {
    const linhas = desp.filter((t) => t.categoria === c);
    return { c, meses: MESES_CURTOS.map((_, i) => soma(linhas.filter((t) => mesDe(t.data) === i).map((t) => Number(t.valor)))), total: soma(linhas.map((t) => Number(t.valor))) };
  }).filter((x) => x.total > 0).sort((a, b) => b.total - a.total);
  const total = soma(porMes);
  const mesesComGasto = porMes.filter((v) => v > 0).length;

  if (lanc.isLoading) return <Loading />;
  return (
    <Relatorio
      titulo="Custos por mês"
      descricao="Despesas lançadas no Financeiro, mês a mês e por categoria."
      csv={() => ({ nome: `custos-${ano}`, cabecalho: ["Categoria", ...MESES_CURTOS, "Total"], linhas: [...cats.map((c) => [LANC_CAT_LABEL[c.c], ...c.meses, c.total]), ["Total", ...porMes, total]] })}
      filtros={<AnoSelect anos={anos} value={ano} onChange={setAno} />}
    >
      <Indicadores
        itens={[
          { label: "Custo no ano", valor: fmtBRL(total) },
          { label: "Média por mês", valor: fmtBRL(mesesComGasto ? total / mesesComGasto : null), sub: `${mesesComGasto} meses com despesa` },
          { label: "Maior categoria", valor: cats[0] ? LANC_CAT_LABEL[cats[0].c] : "—", sub: cats[0] ? `${fmtBRL(cats[0].total)}, ${fmtNum((cats[0].total / total) * 100, 0)}%` : undefined },
          { label: "Mês mais caro", valor: total ? MESES_CURTOS[porMes.indexOf(Math.max(...porMes))] : "—", sub: total ? fmtBRL(Math.max(...porMes)) : undefined, tom: "ouro" },
        ]}
      />
      <Panel title="Despesas por mês">
        <ColunasMes valores={porMes} rotulos={MESES_CURTOS} formato={brlCurto} />
      </Panel>
      <Panel title="Por categoria" flush>
        <Table head={<tr><th>Categoria</th>{MESES_CURTOS.map((m) => <th key={m} className="num hidden xl:table-cell">{m}</th>)}<th className="num">Total</th><th className="hidden w-32 sm:table-cell"></th></tr>}>
          {cats.map((c) => (
            <tr key={c.c}>
              <td>{LANC_CAT_LABEL[c.c]}</td>
              {c.meses.map((v, i) => <td key={i} className="num hidden text-xs xl:table-cell">{v ? fmtNum(v, 0) : <span className="text-stone-300">—</span>}</td>)}
              <td className="num numero-sm">{fmtBRL(c.total)}</td>
              <td className="hidden sm:table-cell"><BarraFina valor={c.total} max={cats[0].total} tom="ouro" /></td>
            </tr>
          ))}
        </Table>
        {!cats.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhuma despesa em {ano}.</p>}
      </Panel>
    </Relatorio>
  );
}

// ---------------------------------------------------------------------------
// Resultado por mês
// ---------------------------------------------------------------------------
export function ResultadoMes() {
  const lanc = useLancamentos(true);
  const anos = anosDisponiveis((lanc.data ?? []).map((t) => t.data));
  const [ano, setAno] = useState(anos[0]);
  const doAno = (lanc.data ?? []).filter((t) => anoDe(t.data) === ano);
  let acumulado = 0;
  const meses = MESES_CURTOS.map((_, i) => {
    const r = soma(doAno.filter((t) => t.tipo === "receita" && mesDe(t.data) === i).map((t) => Number(t.valor)));
    const d = soma(doAno.filter((t) => t.tipo === "despesa" && mesDe(t.data) === i).map((t) => Number(t.valor)));
    acumulado += r - d;
    return { r, d, saldo: r - d, acumulado };
  });
  const rec = soma(meses.map((m) => m.r));
  const desp = soma(meses.map((m) => m.d));

  if (lanc.isLoading) return <Loading />;
  return (
    <Relatorio
      titulo="Resultado por mês"
      descricao="Receitas menos despesas em cada mês e o saldo acumulado no ano."
      csv={() => ({ nome: `resultado-${ano}`, cabecalho: ["Mês", "Receitas", "Despesas", "Saldo", "Acumulado"], linhas: meses.map((m, i) => [MESES_CURTOS[i], m.r, m.d, m.saldo, m.acumulado]) })}
      filtros={<AnoSelect anos={anos} value={ano} onChange={setAno} />}
    >
      <Indicadores
        itens={[
          { label: "Receitas", valor: fmtBRL(rec), tom: "pasto" },
          { label: "Despesas", valor: fmtBRL(desp) },
          { label: "Resultado do ano", valor: fmtBRL(rec - desp), tom: rec - desp < 0 ? "perigo" : "pasto" },
          { label: "Meses no azul", valor: `${meses.filter((m) => m.saldo > 0).length} de ${meses.filter((m) => m.r || m.d).length}` },
        ]}
      />
      <Panel title="Saldo do mês">
        <ColunasMes valores={meses.map((m) => (m.r || m.d ? m.saldo : null))} rotulos={MESES_CURTOS} formato={brlCurto} />
        <p className="mt-2 text-xs text-stone-500">Verde: mês com sobra. Vermelho: mês em que as despesas passaram as receitas.</p>
      </Panel>
      <Panel flush>
        <Table head={<tr><th>Mês</th><th className="num">Receitas</th><th className="num">Despesas</th><th className="num">Saldo</th><th className="num">Acumulado</th></tr>}>
          {meses.map((m, i) => (
            <tr key={i} className={m.r || m.d ? "" : "text-stone-400"}>
              <td>{MESES_CURTOS[i]}</td>
              <td className="num">{m.r ? fmtBRL(m.r) : "—"}</td>
              <td className="num">{m.d ? fmtBRL(m.d) : "—"}</td>
              <td className={`num numero-sm ${m.saldo < 0 ? "text-red-700" : m.saldo > 0 ? "text-[#3f6a1f]" : ""}`}>{m.r || m.d ? fmtBRL(m.saldo) : "—"}</td>
              <td className={`num ${m.acumulado < 0 ? "text-red-700" : ""}`}>{fmtBRL(m.acumulado)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Relatorio>
  );
}

// ---------------------------------------------------------------------------
// Movimentações por mês
// ---------------------------------------------------------------------------
const ENTRADAS: TipoMov[] = ["compra", "nascimento", "transferencia_entrada"];
const SAIDAS: TipoMov[] = ["venda", "morte", "perda", "transferencia_saida"];
const INTERNAS: TipoMov[] = ["troca_lote", "troca_piquete", "ajuste"];

export function MovimentacoesMes() {
  const base = useRelBase();
  const anos = anosDisponiveis((base.data?.movs ?? []).map((m) => m.data));
  const [ano, setAno] = useState(anos[0]);
  const movs = (base.data?.movs ?? []).filter((m) => anoDe(m.data) === ano);
  const conta = (tipo: TipoMov, mes?: number) => soma(movs.filter((m) => m.tipo === tipo && (mes === undefined || mesDe(m.data) === mes)).map((m) => m.quantidade));
  const tipos = [...ENTRADAS, ...SAIDAS, ...INTERNAS].filter((t) => conta(t) > 0);
  const saldoMes = MESES_CURTOS.map((_, i) => soma(ENTRADAS.map((t) => conta(t, i))) - soma(SAIDAS.map((t) => conta(t, i))));
  const entradas = soma(ENTRADAS.map((t) => conta(t)));
  const saidas = soma(SAIDAS.map((t) => conta(t)));

  if (base.isLoading) return <Loading />;
  return (
    <Relatorio
      titulo="Movimentações por mês"
      descricao="Entradas (compras, nascimentos e chegadas de outra fazenda), saídas (vendas, mortes, perdas e transferências) e trocas internas, em cabeças, mês a mês."
      csv={() => ({ nome: `movimentacoes-${ano}`, cabecalho: ["Movimentação", ...MESES_CURTOS, "Total"], linhas: tipos.map((t) => [MOV_LABEL[t], ...MESES_CURTOS.map((_, i) => conta(t, i)), conta(t)]) })}
      filtros={<AnoSelect anos={anos} value={ano} onChange={setAno} />}
    >
      <Indicadores
        itens={[
          { label: "Entradas", valor: fmtInt(entradas), sub: `${fmtInt(conta("compra"))} compras, ${fmtInt(conta("nascimento"))} nascimentos${conta("transferencia_entrada") ? `, ${fmtInt(conta("transferencia_entrada"))} de outra fazenda` : ""}`, tom: "pasto" },
          { label: "Saídas", valor: fmtInt(saidas), sub: `${fmtInt(conta("venda"))} vendas, ${fmtInt(conta("morte"))} mortes${conta("perda") ? `, ${fmtInt(conta("perda"))} perdas` : ""}${conta("transferencia_saida") ? `, ${fmtInt(conta("transferencia_saida"))} para outra fazenda` : ""}` },
          { label: "Saldo do rebanho", valor: `${entradas - saidas > 0 ? "+" : ""}${fmtInt(entradas - saidas)}`, tom: entradas - saidas < 0 ? "perigo" : "pasto", sub: "cabeças no ano" },
          { label: "Trocas internas", valor: fmtInt(soma(INTERNAS.map((t) => conta(t)))), sub: "lote, Pasto e ajustes" },
        ]}
      />
      <Panel title="Entradas menos saídas">
        <ColunasMes valores={saldoMes.map((v, i) => (movs.some((m) => mesDe(m.data) === i) ? v : null))} rotulos={MESES_CURTOS} formato={(n) => `${n > 0 ? "+" : ""}${fmtInt(n)} cab.`} />
      </Panel>
      <Panel flush>
        <Table head={<tr><th>Movimentação</th>{MESES_CURTOS.map((m) => <th key={m} className="num hidden lg:table-cell">{m}</th>)}<th className="num">Total</th></tr>}>
          {tipos.map((t) => (
            <tr key={t}>
              <td>
                <span className={`mr-2 inline-block h-1.5 w-1.5 rounded-full ${ENTRADAS.includes(t) ? "bg-pasto" : SAIDAS.includes(t) ? "bg-[#b4412f]" : "bg-stone-400"}`} />
                {MOV_LABEL[t]}
              </td>
              {MESES_CURTOS.map((_, i) => {
                const v = conta(t, i);
                return <td key={i} className="num hidden lg:table-cell">{v ? fmtInt(v) : <span className="text-stone-300">—</span>}</td>;
              })}
              <td className="num numero-sm">{fmtInt(conta(t))}</td>
            </tr>
          ))}
        </Table>
        {!tipos.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhuma movimentação em {ano}.</p>}
      </Panel>
    </Relatorio>
  );
}

// ---------------------------------------------------------------------------
// Ganho por mês
// ---------------------------------------------------------------------------
export function GanhoMes() {
  const base = useRelBase();
  const series = useSeries(base.data);
  const lots = useLots(false);
  const { stats, isLoading } = useLotStats();
  const anos = anosDisponiveis((base.data?.pesagens ?? []).map((w) => w.data));
  const [ano, setAno] = useState(anos[0]);

  const meses = useMemo(() => {
    // Animais com brinco usam as próprias pesagens; lotes sem animais pesados um a um usam a média das amostras.
    const fontes: Array<{ pontos: Array<{ data: string; peso: number }>; cabecas: number }> = [];
    for (const pts of series.values()) if (pts.length > 1) fontes.push({ pontos: pts, cabecas: 1 });
    const loteDoAnimal = new Map((base.data?.animais ?? []).map((a) => [a.id, a.lot_id]));
    const lotesComIndividuais = new Set((base.data?.pesagens ?? []).filter((w) => w.animal_id).map((w) => loteDoAnimal.get(w.animal_id!) ?? ""));
    for (const l of lots.data ?? []) {
      const s = stats.get(l.id);
      if (!s || lotesComIndividuais.has(l.id) || s.serie.length < 2) continue;
      fontes.push({ pontos: s.serie, cabecas: s.cabecas });
    }
    return ganhoPorMes(fontes, ano);
  }, [series, base.data, lots.data, stats, ano]);

  const totalKg = soma(meses.map((m) => m.kg));
  const comDado = meses.filter((m) => m.animalDias > 0);
  const gmdAno = soma(comDado.map((m) => m.animalDias)) ? totalKg / soma(comDado.map((m) => m.animalDias)) : null;

  if (base.isLoading || isLoading) return <Loading />;
  return (
    <Relatorio
      titulo="Ganho por mês"
      descricao="Quilos ganhos pelo rebanho em cada mês, calculados entre as pesagens. Entre duas pesagens, o ganho é dividido igualmente pelos dias."
      csv={() => ({ nome: `ganho-mensal-${ano}`, cabecalho: ["Mês", "Kg ganhos", "GMD médio (kg/dia)", "Animais-dia"], linhas: meses.map((m) => [MESES_CURTOS[m.mes], Math.round(m.kg), m.gmd !== null ? Math.round(m.gmd * 1000) / 1000 : null, Math.round(m.animalDias)]) })}
      filtros={<AnoSelect anos={anos} value={ano} onChange={setAno} />}
    >
      <Indicadores
        itens={[
          { label: "Kg ganhos no ano", valor: totalKg ? `${fmtNum(totalKg / 1000, 1)} t` : "—", tom: "pasto" },
          { label: "GMD médio", valor: gmdAno !== null ? `${fmtNum(gmdAno, 3)} kg/d` : "—" },
          { label: "Melhor mês", valor: comDado.length ? MESES_CURTOS[[...comDado].sort((a, b) => (b.gmd ?? 0) - (a.gmd ?? 0))[0].mes] : "—", sub: comDado.length ? `${fmtNum([...comDado].sort((a, b) => (b.gmd ?? 0) - (a.gmd ?? 0))[0].gmd, 3)} kg/d` : undefined, tom: "ouro" },
          { label: "Pior mês", valor: comDado.length ? MESES_CURTOS[[...comDado].sort((a, b) => (a.gmd ?? 0) - (b.gmd ?? 0))[0].mes] : "—", sub: comDado.length ? `${fmtNum([...comDado].sort((a, b) => (a.gmd ?? 0) - (b.gmd ?? 0))[0].gmd, 3)} kg/d` : "precisa de pesagens" },
        ]}
      />
      <Panel title="GMD médio do rebanho por mês">
        <ColunasMes valores={meses.map((m) => m.gmd)} rotulos={MESES_CURTOS} formato={(n) => `${fmtNum(n, 3)} kg/d`} />
      </Panel>
      <Panel flush>
        <Table head={<tr><th>Mês</th><th className="num">Kg ganhos</th><th className="num">GMD médio</th><th className="num hidden sm:table-cell">Animais-dia</th></tr>}>
          {meses.map((m) => (
            <tr key={m.mes} className={m.animalDias ? "" : "text-stone-400"}>
              <td>{MESES_CURTOS[m.mes]}</td>
              <td className="num numero-sm">{m.animalDias ? fmtInt(m.kg) : "—"}</td>
              <td className={`num ${m.gmd !== null && m.gmd < 0 ? "text-red-700" : ""}`}>{m.gmd !== null ? fmtNum(m.gmd, 3) : "—"}</td>
              <td className="num hidden sm:table-cell">{m.animalDias ? fmtInt(m.animalDias) : "—"}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Relatorio>
  );
}
