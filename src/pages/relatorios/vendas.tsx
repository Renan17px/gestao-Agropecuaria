// Relatórios de venda: ganho de peso, financeiro e visão geral.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { byId, usePartners, useSettings, DEFAULT_SETTINGS, type Animal, type Movement } from "@/lib/db";
import { diasEntre, fmtBRL, fmtData, fmtInt, fmtKg, fmtNum, fmtPct } from "@/lib/format";
import { arrobas } from "@/lib/pecuaria";
import { Loading, Panel, Table } from "@/components/ui";
import { MESES_CURTOS, anoDe, anosDisponiveis, media, mesDe, soma, useRelBase, useSeries } from "./base";
import { AnoSelect, ColunasMes, Indicadores, Relatorio } from "./ui";

interface VendaAnimal {
  a: Animal;
  m: Movement;
  pesoSaida: number | null;
  valor: number | null;
}

/** Vendas de animais com brinco no ano (uma linha por animal) e vendas de cabeças sem brinco. */
function useVendas(ano: number) {
  const base = useRelBase();
  const series = useSeries(base.data);
  const r = useMemo(() => {
    const animais = byId(base.data?.animais);
    const vendas = (base.data?.movs ?? []).filter((m) => m.tipo === "venda" && anoDe(m.data) === ano);
    const individuais: VendaAnimal[] = [];
    const semBrinco: Movement[] = [];
    for (const m of vendas) {
      const a = m.animal_id ? animais.get(m.animal_id) : undefined;
      if (!a) {
        semBrinco.push(m);
        continue;
      }
      const pts = series.get(a.id) ?? [];
      const ultimoAntes = [...pts].reverse().find((p) => p.data <= m.data);
      individuais.push({ a, m, pesoSaida: m.peso_total_kg ? Number(m.peso_total_kg) : ultimoAntes?.peso ?? null, valor: m.valor_total !== null ? Number(m.valor_total) : null });
    }
    return { individuais, semBrinco };
  }, [base.data, series, ano]);
  const anos = anosDisponiveis((base.data?.movs ?? []).filter((m) => m.tipo === "venda").map((m) => m.data));
  return { ...r, anos, isLoading: base.isLoading };
}

// ---------------------------------------------------------------------------
// Venda: ganho de peso
// ---------------------------------------------------------------------------
export function VendaGanho() {
  const [ano, setAno] = useState(new Date().getFullYear());
  const { individuais, anos, isLoading } = useVendas(ano);
  const cfg = useSettings().data ?? DEFAULT_SETTINGS;

  const linhas = individuais.map((v) => {
    const entrada = v.a.peso_entrada_kg ? Number(v.a.peso_entrada_kg) : null;
    const dias = diasEntre(v.a.data_entrada, v.m.data);
    const ganho = entrada !== null && v.pesoSaida !== null ? v.pesoSaida - entrada : null;
    return { ...v, entrada, dias, ganho, gmd: ganho !== null && dias > 0 ? ganho / dias : null };
  });
  const ganhos = linhas.map((l) => l.ganho).filter((x): x is number => x !== null);
  const gmds = linhas.map((l) => l.gmd).filter((x): x is number => x !== null);

  if (isLoading) return <Loading />;
  return (
    <Relatorio
      titulo="Venda: ganho de peso"
      descricao="Quanto cada animal vendido engordou desde que entrou na fazenda: peso de entrada, peso de saída, dias e GMD."
      csv={() => ({
        nome: `venda-ganho-${ano}`,
        cabecalho: ["Brinco", "Entrada", "Peso de entrada (kg)", "Venda", "Peso de saída (kg)", "Dias", "Ganho (kg)", "GMD (kg/dia)", "Arrobas produzidas"],
        linhas: linhas.map((l) => [l.a.brinco, fmtData(l.a.data_entrada), l.entrada, fmtData(l.m.data), l.pesoSaida, l.dias, l.ganho, l.gmd !== null ? Math.round(l.gmd * 1000) / 1000 : null, l.ganho !== null ? Math.round((arrobas(l.ganho, cfg.rendimento_carcaca_pct) ?? 0) * 10) / 10 : null]),
      })}
      filtros={<AnoSelect anos={anos} value={ano} onChange={setAno} />}
    >
      <Indicadores
        itens={[
          { label: "Animais vendidos", valor: fmtInt(linhas.length), sub: "com brinco" },
          { label: "Ganho médio", valor: fmtKg(media(ganhos), 0), sub: "por cabeça, entrada até a venda" },
          { label: "GMD médio", valor: gmds.length ? `${fmtNum(media(gmds), 3)} kg/d` : "—", tom: "pasto" },
          { label: "Arrobas produzidas", valor: ganhos.length ? `${fmtNum(arrobas(soma(ganhos), cfg.rendimento_carcaca_pct), 1)} @` : "—", sub: "ganho total convertido" },
        ]}
      />
      <Panel flush>
        <Table
          head={<tr><th>Brinco</th><th className="hidden sm:table-cell">Entrada</th><th className="num">Peso entrada</th><th className="hidden sm:table-cell">Venda</th><th className="num">Peso saída</th><th className="num hidden md:table-cell">Dias</th><th className="num">Ganho</th><th className="num">GMD</th></tr>}
          empty={!linhas.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhuma venda de animal com brinco em {ano}.</p>}
        >
          {linhas.map((l) => (
            <tr key={l.m.id}>
              <td><Link className="numero-sm hover:underline" to={`/animais/${l.a.id}`}>{l.a.brinco}</Link></td>
              <td className="hidden sm:table-cell">{fmtData(l.a.data_entrada)}</td>
              <td className="num">{fmtKg(l.entrada, 0)}</td>
              <td className="hidden sm:table-cell">{fmtData(l.m.data)}</td>
              <td className="num">{fmtKg(l.pesoSaida, 0)}</td>
              <td className="num hidden md:table-cell">{fmtInt(l.dias)}</td>
              <td className="num numero-sm">{fmtKg(l.ganho, 0)}</td>
              <td className={`num ${l.gmd !== null && l.gmd < 0 ? "text-red-700" : ""}`}>{l.gmd !== null ? fmtNum(l.gmd, 3) : "—"}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Relatorio>
  );
}

// ---------------------------------------------------------------------------
// Venda: financeiro (dono e gerente)
// ---------------------------------------------------------------------------
export function VendaFinanceiro() {
  const [ano, setAno] = useState(new Date().getFullYear());
  const { individuais, anos, isLoading } = useVendas(ano);
  const cfg = useSettings().data ?? DEFAULT_SETTINGS;

  const linhas = individuais.map((v) => {
    const compra = v.a.valor_compra !== null ? Number(v.a.valor_compra) : null;
    const arrSaida = arrobas(v.pesoSaida, cfg.rendimento_carcaca_pct);
    const arrEntrada = arrobas(v.a.peso_entrada_kg ? Number(v.a.peso_entrada_kg) : null, cfg.rendimento_carcaca_pct);
    const resultado = v.valor !== null && compra !== null ? v.valor - compra : null;
    return {
      ...v,
      compra,
      arrobaVenda: v.valor !== null && arrSaida ? v.valor / arrSaida : null,
      arrobaCompra: compra !== null && arrEntrada ? compra / arrEntrada : null,
      resultado,
      margem: resultado !== null && compra ? (resultado / compra) * 100 : null,
    };
  });
  const tot = {
    venda: soma(linhas.map((l) => l.valor ?? 0)),
    compra: soma(linhas.filter((l) => l.valor !== null).map((l) => l.compra ?? 0)),
    resultado: soma(linhas.map((l) => l.resultado ?? 0)),
    arrobaVenda: media(linhas.map((l) => l.arrobaVenda).filter((x): x is number => x !== null)),
  };

  if (isLoading) return <Loading />;
  return (
    <Relatorio
      titulo="Venda: financeiro"
      descricao="Valor de compra e de venda de cada animal vendido, preço da arroba na entrada e na saída e a diferença. Não inclui custos de trato e sanidade: veja o resultado por lote no Financeiro."
      csv={() => ({
        nome: `venda-financeiro-${ano}`,
        cabecalho: ["Brinco", "Venda", "Valor de compra", "R$/@ compra", "Valor de venda", "R$/@ venda", "Diferença", "Diferença %"],
        linhas: linhas.map((l) => [l.a.brinco, fmtData(l.m.data), l.compra, l.arrobaCompra !== null ? Math.round(l.arrobaCompra * 100) / 100 : null, l.valor, l.arrobaVenda !== null ? Math.round(l.arrobaVenda * 100) / 100 : null, l.resultado, l.margem !== null ? Math.round(l.margem * 10) / 10 : null]),
      })}
      filtros={<AnoSelect anos={anos} value={ano} onChange={setAno} />}
    >
      <Indicadores
        itens={[
          { label: "Vendido", valor: fmtBRL(tot.venda), sub: `${fmtInt(linhas.length)} animais` },
          { label: "Custo de compra", valor: fmtBRL(tot.compra), sub: "dos mesmos animais" },
          { label: "Diferença", valor: fmtBRL(tot.resultado), tom: tot.resultado < 0 ? "perigo" : "pasto", sub: tot.compra ? `${fmtPct((tot.resultado / tot.compra) * 100, 1)} sobre a compra` : undefined },
          { label: "Arroba média na venda", valor: tot.arrobaVenda ? fmtBRL(tot.arrobaVenda) : "—", tom: "ouro" },
        ]}
      />
      <Panel flush>
        <Table
          head={<tr><th>Brinco</th><th className="hidden sm:table-cell">Venda</th><th className="num">Compra</th><th className="num hidden md:table-cell">R$/@ compra</th><th className="num">Venda</th><th className="num hidden md:table-cell">R$/@ venda</th><th className="num">Diferença</th></tr>}
          empty={!linhas.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhuma venda de animal com brinco em {ano}.</p>}
        >
          {linhas.map((l) => (
            <tr key={l.m.id}>
              <td><Link className="numero-sm hover:underline" to={`/animais/${l.a.id}`}>{l.a.brinco}</Link></td>
              <td className="hidden sm:table-cell">{fmtData(l.m.data)}</td>
              <td className="num">{fmtBRL(l.compra)}</td>
              <td className="num hidden md:table-cell">{fmtBRL(l.arrobaCompra)}</td>
              <td className="num">{fmtBRL(l.valor)}</td>
              <td className="num hidden md:table-cell">{fmtBRL(l.arrobaVenda)}</td>
              <td className={`num numero-sm ${l.resultado !== null && l.resultado < 0 ? "text-red-700" : "text-[#3f6a1f]"}`}>{fmtBRL(l.resultado)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Relatorio>
  );
}

// ---------------------------------------------------------------------------
// Venda: geral (por mês e por comprador)
// ---------------------------------------------------------------------------
export function VendaGeral({ gestor }: { gestor: boolean }) {
  const [ano, setAno] = useState(new Date().getFullYear());
  const { individuais, semBrinco, anos, isLoading } = useVendas(ano);
  const partners = usePartners();
  const pMap = byId(partners.data);
  const cfg = useSettings().data ?? DEFAULT_SETTINGS;

  // Tudo vira "registro de venda": cabeças, peso, valor, comprador e mês.
  const regs = [
    ...individuais.map((v) => ({ data: v.m.data, cab: 1, peso: v.pesoSaida, valor: v.valor, comprador: v.m.partner_id })),
    ...semBrinco.map((m) => ({ data: m.data, cab: m.quantidade, peso: m.peso_total_kg !== null ? Number(m.peso_total_kg) : null, valor: m.valor_total !== null ? Number(m.valor_total) : null, comprador: m.partner_id })),
  ];
  const meses = MESES_CURTOS.map((_, i) => {
    const r = regs.filter((x) => mesDe(x.data) === i);
    const peso = soma(r.map((x) => x.peso ?? 0));
    const valor = soma(r.map((x) => x.valor ?? 0));
    const arr = arrobas(peso || null, cfg.rendimento_carcaca_pct);
    return { cab: soma(r.map((x) => x.cab)), peso, valor, arr, arroba: arr && valor ? valor / arr : null };
  });
  const compradores = useMemo(() => {
    const g = new Map<string, { nome: string; cab: number; valor: number; peso: number }>();
    for (const r of regs) {
      const k = r.comprador ?? "_";
      const x = g.get(k) ?? { nome: r.comprador ? pMap.get(r.comprador)?.nome ?? "Comprador removido" : "Sem comprador informado", cab: 0, valor: 0, peso: 0 };
      x.cab += r.cab;
      x.valor += r.valor ?? 0;
      x.peso += r.peso ?? 0;
      g.set(k, x);
    }
    return [...g.values()].sort((a, b) => b.cab - a.cab);
  }, [regs, pMap]);

  const totCab = soma(meses.map((m) => m.cab));
  const totPeso = soma(meses.map((m) => m.peso));
  const totValor = soma(meses.map((m) => m.valor));
  const totArr = arrobas(totPeso || null, cfg.rendimento_carcaca_pct);

  if (isLoading) return <Loading />;
  return (
    <Relatorio
      titulo="Venda: geral"
      descricao="Todas as vendas do ano, com e sem brinco: cabeças, peso, arrobas e valores mês a mês e por comprador."
      csv={() => ({
        nome: `vendas-${ano}`,
        cabecalho: gestor ? ["Mês", "Cabeças", "Peso total (kg)", "Arrobas", "Valor total", "R$/@"] : ["Mês", "Cabeças", "Peso total (kg)", "Arrobas"],
        linhas: meses.map((m, i) => [MESES_CURTOS[i], m.cab, Math.round(m.peso), m.arr !== null ? Math.round(m.arr * 10) / 10 : null, ...(gestor ? [m.valor || null, m.arroba !== null ? Math.round(m.arroba * 100) / 100 : null] : [])]),
      })}
      filtros={<AnoSelect anos={anos} value={ano} onChange={setAno} />}
    >
      <Indicadores
        itens={[
          { label: "Cabeças vendidas", valor: fmtInt(totCab) },
          { label: "Peso vendido", valor: totPeso ? `${fmtNum(totPeso / 1000, 1)} t` : "—", sub: totCab && totPeso ? `${fmtKg(totPeso / totCab, 0)} por cabeça` : undefined },
          { label: "Arrobas", valor: totArr ? `${fmtNum(totArr, 0)} @` : "—" },
          gestor
            ? { label: "Valor total", valor: fmtBRL(totValor), sub: totArr && totValor ? `${fmtBRL(totValor / totArr)}/@ em média` : undefined, tom: "pasto" as const }
            : { label: "Compradores", valor: fmtInt(compradores.length) },
        ]}
      />
      <Panel title={gestor ? "Valor vendido por mês" : "Cabeças vendidas por mês"}>
        <ColunasMes valores={meses.map((m) => (gestor ? m.valor : m.cab))} rotulos={MESES_CURTOS} formato={(n) => (gestor ? fmtBRL(n) : `${fmtInt(n)} cab.`)} />
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Mês a mês" flush>
          <Table head={<tr><th>Mês</th><th className="num">Cabeças</th><th className="num">Arrobas</th>{gestor && <th className="num">Valor</th>}{gestor && <th className="num">R$/@</th>}</tr>}>
            {meses.map((m, i) =>
              m.cab ? (
                <tr key={i}>
                  <td className="capitalize">{MESES_CURTOS[i]}</td>
                  <td className="num">{fmtInt(m.cab)}</td>
                  <td className="num">{fmtNum(m.arr, 1)}</td>
                  {gestor && <td className="num">{fmtBRL(m.valor)}</td>}
                  {gestor && <td className="num">{fmtBRL(m.arroba)}</td>}
                </tr>
              ) : null,
            )}
          </Table>
          {!totCab && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhuma venda em {ano}.</p>}
        </Panel>
        <Panel title="Por comprador" flush>
          <Table head={<tr><th>Comprador</th><th className="num">Cabeças</th><th className="num">Peso médio</th>{gestor && <th className="num">Valor</th>}</tr>}>
            {compradores.map((c) => (
              <tr key={c.nome}>
                <td>{c.nome}</td>
                <td className="num">{fmtInt(c.cab)}</td>
                <td className="num">{c.peso ? fmtKg(c.peso / c.cab, 0) : "—"}</td>
                {gestor && <td className="num">{fmtBRL(c.valor)}</td>}
              </tr>
            ))}
          </Table>
        </Panel>
      </div>
      <p className="text-xs text-stone-500">Arrobas com {fmtNum(cfg.rendimento_carcaca_pct, 0)}% de rendimento.</p>
    </Relatorio>
  );
}
