// Relatórios de sanidade e reprodução.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { byId, useLots } from "@/lib/db";
import { diasEntre, fmtData, fmtInt, fmtNum, fmtPct, hoje, idade } from "@/lib/format";
import { SANIDADE_LABEL, type TipoSanidade } from "@/lib/pecuaria";
import { Loading, Panel, Table } from "@/components/ui";
import { MESES_CURTOS, anoDe, anosDisponiveis, media, mesDe, soma, useRelBase } from "./base";
import { AnoSelect, ColunasMes, Filtro, Indicadores, Relatorio } from "./ui";
import { QuemFez } from "@/components/QuemFez";

// ---------------------------------------------------------------------------
// Mapa sanitário
// ---------------------------------------------------------------------------
export function MapaSanitario() {
  const base = useRelBase();
  const lots = useLots(false);
  const lotMap = byId(lots.data);
  const animalMap = byId(base.data?.animais);
  const anos = anosDisponiveis((base.data?.sanidade ?? []).map((e) => e.data));
  const [ano, setAno] = useState(anos[0]);
  const [tipo, setTipo] = useState<"" | TipoSanidade>("");

  const eventos = useMemo(
    () => (base.data?.sanidade ?? []).filter((e) => anoDe(e.data) === ano && (!tipo || e.tipo === tipo)),
    [base.data, ano, tipo],
  );
  const porMes = MESES_CURTOS.map((_, m) => soma(eventos.filter((e) => mesDe(e.data) === m).map((e) => e.n_animais)));
  const porProduto = useMemo(() => {
    const g = new Map<string, { produto: string; tipo: TipoSanidade; aplicacoes: number; cabecas: number; ultima: string; meses: Set<number> }>();
    for (const e of eventos) {
      const k = `${e.tipo}|${e.produto.trim().toLowerCase()}`;
      const x = g.get(k) ?? { produto: e.produto, tipo: e.tipo, aplicacoes: 0, cabecas: 0, ultima: e.data, meses: new Set<number>() };
      x.aplicacoes += 1;
      x.cabecas += e.n_animais;
      if (e.data > x.ultima) x.ultima = e.data;
      x.meses.add(mesDe(e.data));
      g.set(k, x);
    }
    return [...g.values()].sort((a, b) => b.cabecas - a.cabecas);
  }, [eventos]);
  const proximas = (base.data?.sanidade ?? []).filter((e) => e.proxima_dose && e.proxima_dose >= hoje()).sort((a, b) => a.proxima_dose!.localeCompare(b.proxima_dose!)).slice(0, 8);

  if (base.isLoading) return <Loading />;
  const alvo = (e: { lot_id: string | null; animal_id: string | null }) =>
    e.lot_id ? `Lote ${lotMap.get(e.lot_id)?.nome ?? ""}` : e.animal_id ? `Animal ${animalMap.get(e.animal_id)?.brinco ?? ""}` : "—";

  return (
    <Relatorio
      titulo="Mapa sanitário"
      descricao="Vacinas, vermífugos e tratamentos do ano: o que foi aplicado, em quantas cabeças e em que meses."
      csv={() => ({
        nome: `mapa-sanitario-${ano}`,
        cabecalho: ["Data", "Tipo", "Produto", "Dose", "Aplicado em", "Cabeças", "Próxima dose", "Carência (dias)"],
        linhas: eventos.map((e) => [fmtData(e.data), SANIDADE_LABEL[e.tipo], e.produto, e.dose, alvo(e), e.n_animais, fmtData(e.proxima_dose), e.carencia_dias]),
      })}
      filtros={
        <>
          <AnoSelect anos={anos} value={ano} onChange={setAno} />
          <Filtro label="Tipo">
            <select className="input w-auto py-1.5" value={tipo} onChange={(e) => setTipo(e.target.value as TipoSanidade | "")}>
              <option value="">Todos</option>
              {Object.entries(SANIDADE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Filtro>
        </>
      }
    >
      <Indicadores
        itens={[
          { label: "Aplicações", valor: fmtInt(eventos.length) },
          { label: "Cabeças tratadas", valor: fmtInt(soma(eventos.map((e) => e.n_animais))), sub: "somando todas as aplicações" },
          { label: "Produtos", valor: fmtInt(porProduto.length) },
          { label: "Próxima dose", valor: proximas[0] ? fmtData(proximas[0].proxima_dose) : "—", sub: proximas[0]?.produto, tom: "ouro" },
        ]}
      />
      <Panel title="Cabeças tratadas por mês">
        <ColunasMes valores={porMes} rotulos={MESES_CURTOS} formato={(n) => `${fmtInt(n)} cab.`} />
      </Panel>
      <Panel title="Calendário por produto" flush>
        <Table
          head={
            <tr>
              <th>Produto</th>
              {MESES_CURTOS.map((m) => <th key={m} className="hidden px-1 text-center lg:table-cell">{m}</th>)}
              <th className="num">Aplicações</th>
              <th className="num">Cabeças</th>
            </tr>
          }
          empty={!porProduto.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhuma aplicação em {ano}.</p>}
        >
          {porProduto.map((p) => (
            <tr key={`${p.tipo}${p.produto}`}>
              <td><span className="font-medium">{p.produto}</span> <span className="text-xs text-stone-500">{SANIDADE_LABEL[p.tipo]}</span></td>
              {MESES_CURTOS.map((m, i) => (
                <td key={m} className="hidden px-1 text-center lg:table-cell">
                  {p.meses.has(i) ? <span className="inline-block h-2.5 w-2.5 rounded-full bg-pasto" aria-label="aplicado" /> : <span className="inline-block h-1 w-1 rounded-full bg-stone-300" />}
                </td>
              ))}
              <td className="num">{fmtInt(p.aplicacoes)}</td>
              <td className="num">{fmtInt(p.cabecas)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
      <Panel title="Aplicações do ano" flush>
        <Table head={<tr><th>Data</th><th>Produto</th><th className="hidden sm:table-cell">Tipo</th><th>Aplicado em</th><th className="num">Cabeças</th><th className="num hidden md:table-cell">Próxima dose</th></tr>}>
          {[...eventos].reverse().map((e) => (
            <tr key={e.id}>
              <td>{fmtData(e.data)}<QuemFez row={e} /></td>
              <td>{e.produto}{e.dose ? <span className="text-xs text-stone-500"> · {e.dose}</span> : null}</td>
              <td className="hidden sm:table-cell">{SANIDADE_LABEL[e.tipo]}</td>
              <td>{alvo(e)}</td>
              <td className="num">{fmtInt(e.n_animais)}</td>
              <td className="num hidden md:table-cell">{fmtData(e.proxima_dose)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Relatorio>
  );
}

// ---------------------------------------------------------------------------
// Desempenho reprodutivo
// ---------------------------------------------------------------------------
type Situacao = "prenhe" | "vazia" | "parida" | "sem_registro";
const SITUACAO_LABEL: Record<Situacao, string> = { prenhe: "Prenhe", vazia: "Vazia", parida: "Parida", sem_registro: "Sem registro" };

export function Reprodutivo() {
  const base = useRelBase();
  const lots = useLots();
  const lotMap = byId(lots.data);
  const [sit, setSit] = useState<"" | Situacao>("");
  const [loteId, setLoteId] = useState("");

  const linhas = useMemo(() => {
    if (!base.data) return [];
    const porAnimal = new Map<string, typeof base.data.repro>();
    for (const r of base.data.repro) {
      const arr = porAnimal.get(r.animal_id) ?? [];
      arr.push(r);
      porAnimal.set(r.animal_id, arr);
    }
    const filhos = new Map<string, number>();
    for (const a of base.data.animais) if (a.mae_id) filhos.set(a.mae_id, (filhos.get(a.mae_id) ?? 0) + 1);

    return base.data.animais
      .filter((a) => a.status === "ativo" && a.sexo === "F" && (a.categoria === "vaca" || a.categoria === "novilha" || porAnimal.has(a.id)))
      .map((a) => {
        const ev = (porAnimal.get(a.id) ?? []).sort((x, y) => x.data.localeCompare(y.data));
        const partos = ev.filter((e) => e.tipo === "parto").map((e) => e.data);
        const abortos = ev.filter((e) => e.tipo === "aborto").length;
        const servicos = ev.filter((e) => e.tipo === "cobertura" || e.tipo === "inseminacao").length;
        const prenhezes = ev.filter((e) => e.tipo === "diagnostico" && e.resultado === "prenhe").length;
        const intervalos = partos.slice(1).map((d, i) => diasEntre(partos[i], d));
        // Situação pelo evento mais recente que diz algo sobre o estado da vaca.
        const ultimo = [...ev].reverse().find((e) => e.tipo === "diagnostico" || e.tipo === "parto" || e.tipo === "aborto");
        let situacao: Situacao = "sem_registro";
        if (ultimo?.tipo === "diagnostico") situacao = ultimo.resultado === "prenhe" ? "prenhe" : "vazia";
        else if (ultimo?.tipo === "parto") situacao = "parida";
        else if (ultimo?.tipo === "aborto") situacao = "vazia";
        const previsao = ultimo?.tipo === "diagnostico" && ultimo.resultado === "prenhe" ? ultimo.previsao_parto : null;
        return {
          a,
          situacao,
          condicao: partos.length === 0 ? "Nulípara" : partos.length === 1 ? "Primípara" : "Multípara",
          partos: partos.length,
          filhos: Math.max(partos.length, filhos.get(a.id) ?? 0),
          abortos,
          servicos,
          prenhezes,
          iep: media(intervalos),
          ultimoParto: partos.at(-1) ?? null,
          previsao,
        };
      })
      .filter((r) => (!sit || r.situacao === sit) && (!loteId || r.a.lot_id === loteId))
      .sort((x, y) => x.a.brinco.localeCompare(y.a.brinco, "pt-BR", { numeric: true }));
  }, [base.data, sit, loteId]);

  if (base.isLoading) return <Loading />;
  const comDiag = linhas.filter((r) => r.situacao === "prenhe" || r.situacao === "vazia");
  const taxa = comDiag.length ? (linhas.filter((r) => r.situacao === "prenhe").length / comDiag.length) * 100 : null;
  const ieps = linhas.map((r) => r.iep).filter((x): x is number => x !== null);
  const servicos = soma(linhas.map((r) => r.servicos));
  const prenhezes = soma(linhas.map((r) => r.prenhezes));

  return (
    <Relatorio
      titulo="Desempenho reprodutivo"
      descricao="Situação de cada matriz, partos, abortos, serviços por prenhez e intervalo entre partos."
      csv={() => ({
        nome: `desempenho-reprodutivo-${hoje()}`,
        cabecalho: ["Brinco", "Lote", "Idade", "Situação", "Condição", "Partos", "Abortos", "Serviços", "Prenhezes", "Intervalo médio entre partos (dias)", "Último parto", "Parto previsto"],
        linhas: linhas.map((r) => [r.a.brinco, r.a.lot_id ? lotMap.get(r.a.lot_id)?.nome : "", idade(r.a.nascimento), SITUACAO_LABEL[r.situacao], r.condicao, r.partos, r.abortos, r.servicos, r.prenhezes, r.iep !== null ? Math.round(r.iep) : null, fmtData(r.ultimoParto), fmtData(r.previsao)]),
      })}
      filtros={
        <>
          <Filtro label="Situação">
            <select className="input w-auto py-1.5" value={sit} onChange={(e) => setSit(e.target.value as Situacao | "")}>
              <option value="">Todas</option>
              {Object.entries(SITUACAO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Filtro>
          <Filtro label="Lote">
            <select className="input w-auto py-1.5" value={loteId} onChange={(e) => setLoteId(e.target.value)}>
              <option value="">Todos</option>
              {lots.data?.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
            </select>
          </Filtro>
        </>
      }
    >
      <Indicadores
        itens={[
          { label: "Matrizes", valor: fmtInt(linhas.length), sub: "vacas e novilhas no rebanho" },
          { label: "Taxa de prenhez", valor: fmtPct(taxa, 0), sub: `${fmtInt(comDiag.length)} com diagnóstico`, tom: "pasto" },
          { label: "Intervalo entre partos", valor: ieps.length ? `${fmtInt(media(ieps))} dias` : "—", sub: ieps.length ? `${fmtNum(media(ieps)! / 30.4375, 1)} meses em média` : "precisa de 2 partos" },
          { label: "Serviços por prenhez", valor: prenhezes ? fmtNum(servicos / prenhezes, 1) : "—", sub: `${fmtInt(servicos)} coberturas e IA` },
        ]}
      />
      <Panel flush>
        <Table
          head={<tr><th>Brinco</th><th className="hidden md:table-cell">Lote</th><th className="num hidden sm:table-cell">Idade</th><th>Situação</th><th className="hidden sm:table-cell">Condição</th><th className="num">Partos</th><th className="num">Abortos</th><th className="num hidden md:table-cell">Serviços / prenhez</th><th className="num hidden lg:table-cell">Intervalo</th><th className="num">Parto previsto</th></tr>}
          empty={!linhas.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhuma matriz com esses filtros.</p>}
        >
          {linhas.map((r) => (
            <tr key={r.a.id}>
              <td><Link className="numero-sm hover:underline" to={`/animais/${r.a.id}`}>{r.a.brinco}</Link></td>
              <td className="hidden whitespace-nowrap md:table-cell">{r.a.lot_id ? lotMap.get(r.a.lot_id)?.nome : "—"}</td>
              <td className="num hidden whitespace-nowrap sm:table-cell">{idade(r.a.nascimento)}</td>
              <td className="whitespace-nowrap">
                <span className={`inline-flex items-center gap-1.5 ${r.situacao === "prenhe" ? "text-[#3f6a1f]" : r.situacao === "vazia" ? "text-[#8a6514]" : "text-stone-600"}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${r.situacao === "prenhe" ? "bg-pasto" : r.situacao === "vazia" ? "bg-ouro" : "bg-stone-400"}`} />
                  {SITUACAO_LABEL[r.situacao]}
                </span>
              </td>
              <td className="hidden sm:table-cell">{r.condicao}</td>
              <td className="num">{fmtInt(r.partos)}</td>
              <td className={`num ${r.abortos ? "text-red-700" : ""}`}>{fmtInt(r.abortos)}</td>
              <td className="num hidden md:table-cell">{r.servicos || r.prenhezes ? `${r.servicos}/${r.prenhezes}` : "—"}</td>
              <td className="num hidden lg:table-cell">{r.iep !== null ? `${fmtInt(r.iep)} d` : "—"}</td>
              <td className="num">{fmtData(r.previsao)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Relatorio>
  );
}
