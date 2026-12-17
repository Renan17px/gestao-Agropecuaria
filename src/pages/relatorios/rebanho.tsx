// Relatórios do rebanho: inventário, pesagens do lote, origem (criadores) e raças.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { byId, useLots, type Animal } from "@/lib/db";
import { useLotStats } from "@/lib/lotes";
import { fmtData, fmtInt, fmtKg, fmtNum, hoje, idade, parseNum } from "@/lib/format";
import { CATEGORIAS, CATEGORIA_LABEL, SEXO_LABEL, gmdPorPeriodo } from "@/lib/pecuaria";
import { EmptyState, LineChart, Loading, Panel, Table } from "@/components/ui";
import { gmdAnimal, idadeMeses, media, soma, ultimoPeso, useRelBase, useSeries } from "./base";
import { BarraFina, Faixa, Filtro, Indicadores, Relatorio } from "./ui";

const fmtGmd = (g: number | null | undefined) => (g === null || g === undefined ? "—" : `${fmtNum(g, 3)} kg/d`);

// ---------------------------------------------------------------------------
// Inventário de animais
// ---------------------------------------------------------------------------
export function Inventario() {
  const base = useRelBase();
  const lots = useLots();
  const series = useSeries(base.data);
  const lotMap = byId(lots.data);
  const [lote, setLote] = useState("");
  const [cat, setCat] = useState("");
  const [sexo, setSexo] = useState("");
  const [idDe, setIdDe] = useState("");
  const [idAte, setIdAte] = useState("");
  const [pDe, setPDe] = useState("");
  const [pAte, setPAte] = useState("");

  const linhas = useMemo(() => {
    const ativos = (base.data?.animais ?? []).filter((a) => a.status === "ativo");
    const lim = { idDe: parseNum(idDe), idAte: parseNum(idAte), pDe: parseNum(pDe), pAte: parseNum(pAte) };
    return ativos
      .map((a) => {
        const s = series.get(a.id);
        return { a, peso: ultimoPeso(s)?.peso ?? null, gmd: gmdAnimal(s), meses: idadeMeses(a.nascimento) };
      })
      .filter((r) => {
        if (lote && (lote === "-" ? r.a.lot_id : r.a.lot_id !== lote)) return false;
        if (cat && r.a.categoria !== cat) return false;
        if (sexo && r.a.sexo !== sexo) return false;
        if (lim.idDe !== null && (r.meses === null || r.meses < lim.idDe)) return false;
        if (lim.idAte !== null && (r.meses === null || r.meses > lim.idAte)) return false;
        if (lim.pDe !== null && (r.peso === null || r.peso < lim.pDe)) return false;
        if (lim.pAte !== null && (r.peso === null || r.peso > lim.pAte)) return false;
        return true;
      })
      .sort((x, y) => x.a.brinco.localeCompare(y.a.brinco, "pt-BR", { numeric: true }));
  }, [base.data, series, lote, cat, sexo, idDe, idAte, pDe, pAte]);

  // Cabeças sem brinco entram no total quando não há filtro de animal individual.
  const semFiltroIndividual = !cat && !sexo && !idDe && !idAte && !pDe && !pAte;
  const semBrinco = semFiltroIndividual ? (lots.data ?? []).filter((l) => !lote || l.id === lote).reduce((s, l) => s + l.cabecas_sem_brinco, 0) : 0;

  const pesos = linhas.map((r) => r.peso).filter((p): p is number => p !== null);
  const gmds = linhas.map((r) => r.gmd).filter((g): g is number => g !== null);
  const porCat = CATEGORIAS.map((c) => ({ c, n: linhas.filter((r) => r.a.categoria === c).length })).filter((x) => x.n > 0);
  const total = linhas.length + semBrinco;
  const maxCat = Math.max(1, ...porCat.map((x) => x.n), semBrinco);

  if (base.isLoading || lots.isLoading) return <Loading />;

  return (
    <Relatorio
      titulo="Inventário de animais"
      descricao="Quem está no rebanho hoje, com peso e ganho de cada um. Filtre por lote, categoria, idade ou peso."
      csv={() => ({
        nome: `inventario-${hoje()}`,
        cabecalho: ["Brinco", "Lote", "Categoria", "Sexo", "Raça", "Idade (meses)", "Último peso (kg)", "GMD (kg/dia)"],
        linhas: linhas.map((r) => [r.a.brinco, r.a.lot_id ? lotMap.get(r.a.lot_id)?.nome : "", CATEGORIA_LABEL[r.a.categoria], SEXO_LABEL[r.a.sexo], r.a.raca, r.meses, r.peso, r.gmd !== null ? Math.round(r.gmd * 1000) / 1000 : null]),
      })}
      filtros={
        <>
          <Filtro label="Lote">
            <select className="input w-auto py-1.5" value={lote} onChange={(e) => setLote(e.target.value)}>
              <option value="">Todos</option>
              <option value="-">Sem lote</option>
              {lots.data?.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
            </select>
          </Filtro>
          <Filtro label="Categoria">
            <select className="input w-auto py-1.5" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Todas</option>
              {CATEGORIAS.map((c) => <option key={c} value={c}>{CATEGORIA_LABEL[c]}</option>)}
            </select>
          </Filtro>
          <Filtro label="Sexo">
            <select className="input w-auto py-1.5" value={sexo} onChange={(e) => setSexo(e.target.value)}>
              <option value="">Ambos</option>
              <option value="M">Macho</option>
              <option value="F">Fêmea</option>
            </select>
          </Filtro>
          <Faixa label="Idade" sufixo="meses" de={idDe} ate={idAte} onDe={setIdDe} onAte={setIdAte} />
          <Faixa label="Peso" sufixo="kg" de={pDe} ate={pAte} onDe={setPDe} onAte={setPAte} />
        </>
      }
    >
      <Indicadores
        itens={[
          { label: "Cabeças", valor: fmtInt(total), sub: semBrinco ? `${fmtInt(semBrinco)} sem brinco` : "identificadas" },
          { label: "Peso total", valor: pesos.length ? `${fmtNum(soma(pesos) / 1000, 1)} t` : "—", sub: `${fmtInt(pesos.length)} com peso` },
          { label: "Peso médio", valor: fmtKg(media(pesos), 0), sub: "último peso de cada um" },
          { label: "GMD médio", valor: fmtGmd(media(gmds)), sub: `${fmtInt(gmds.length)} com 2 pesagens ou mais`, tom: "pasto" },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
        <Panel title="Por categoria">
          {porCat.length || semBrinco ? (
            <table className="w-full text-sm">
              <tbody>
                {porCat.map((x) => (
                  <tr key={x.c}>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{CATEGORIA_LABEL[x.c]}</td>
                    <td className="w-full py-1.5"><BarraFina valor={x.n} max={maxCat} /></td>
                    <td className="numero-sm py-1.5 pl-3 text-right">{fmtInt(x.n)}</td>
                    <td className="py-1.5 pl-2 text-right text-xs text-stone-500">{fmtNum((x.n / Math.max(1, total)) * 100, 1)}%</td>
                  </tr>
                ))}
                {semBrinco > 0 && (
                  <tr>
                    <td className="py-1.5 pr-3 whitespace-nowrap">Sem brinco</td>
                    <td className="w-full py-1.5"><BarraFina valor={semBrinco} max={maxCat} tom="ouro" /></td>
                    <td className="numero-sm py-1.5 pl-3 text-right">{fmtInt(semBrinco)}</td>
                    <td className="py-1.5 pl-2 text-right text-xs text-stone-500">{fmtNum((semBrinco / Math.max(1, total)) * 100, 1)}%</td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-stone-500">Nenhum animal com esses filtros.</p>
          )}
        </Panel>
        <Panel title="Ganho de peso">
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-stone-500">Ganhando</dt><dd className="numero text-2xl text-[#3f6a1f]">{fmtInt(gmds.filter((g) => g > 0).length)}</dd></div>
            <div><dt className="text-stone-500">Perdendo</dt><dd className="numero text-2xl text-red-700">{fmtInt(gmds.filter((g) => g < 0).length)}</dd></div>
            <div><dt className="text-stone-500">Sem ganho ou sem dado</dt><dd className="numero text-2xl">{fmtInt(linhas.length - gmds.filter((g) => g !== 0).length)}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-stone-500">GMD das últimas pesagens de cada animal, contando o peso de entrada.</p>
        </Panel>
      </div>

      <Panel flush>
        <Table
          head={<tr><th>Brinco</th><th>Lote</th><th>Categoria</th><th className="hidden sm:table-cell">Sexo</th><th className="hidden md:table-cell">Raça</th><th className="num">Idade</th><th className="num">Peso</th><th className="num">GMD</th></tr>}
          empty={!linhas.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhum animal com esses filtros.</p>}
        >
          {linhas.slice(0, 1000).map((r) => (
            <tr key={r.a.id}>
              <td><Link className="numero-sm hover:underline" to={`/animais/${r.a.id}`}>{r.a.brinco}</Link></td>
              <td>{r.a.lot_id ? lotMap.get(r.a.lot_id)?.nome : <span className="text-stone-400">—</span>}</td>
              <td>{CATEGORIA_LABEL[r.a.categoria]}</td>
              <td className="hidden sm:table-cell">{SEXO_LABEL[r.a.sexo]}</td>
              <td className="hidden md:table-cell">{r.a.raca ?? "—"}</td>
              <td className="num">{idade(r.a.nascimento)}</td>
              <td className="num">{fmtKg(r.peso, 0)}</td>
              <td className={`num ${r.gmd !== null && r.gmd < 0 ? "text-red-700" : ""}`}>{r.gmd !== null ? fmtNum(r.gmd, 3) : "—"}</td>
            </tr>
          ))}
        </Table>
        {linhas.length > 1000 && <p className="px-4 py-3 text-xs text-stone-500">Mostrando 1.000 de {fmtInt(linhas.length)}. O CSV traz todos.</p>}
      </Panel>
    </Relatorio>
  );
}

// ---------------------------------------------------------------------------
// Pesagens do lote
// ---------------------------------------------------------------------------
export function PesagensLote() {
  const lots = useLots();
  const { stats, isLoading } = useLotStats();
  const [loteId, setLoteId] = useState("");
  const id = loteId || lots.data?.[0]?.id || "";
  const s = stats.get(id);
  const lot = lots.data?.find((l) => l.id === id);
  const periodos = useMemo(() => gmdPorPeriodo(s?.serie ?? []), [s]);

  if (lots.isLoading || isLoading) return <Loading />;
  if (!lots.data?.length) return <EmptyState title="Nenhum lote ativo" text="Crie um lote para acompanhar as pesagens." />;

  const linhas = (s?.serie ?? []).map((p, i) => ({ p, per: i > 0 ? periodos.find((x) => x.ate.data === p.data) : undefined }));

  return (
    <Relatorio
      titulo="Pesagens do lote"
      descricao="Peso médio de cada pesagem do lote e o ganho entre uma e outra."
      csv={() => ({
        nome: `pesagens-${lot?.nome ?? "lote"}-${hoje()}`,
        cabecalho: ["Data", "Animais pesados", "Peso médio (kg)", "Dias", "Ganho (kg)", "GMD (kg/dia)"],
        linhas: linhas.map(({ p, per }) => [fmtData(p.data), p.n, Math.round(p.peso * 10) / 10, per?.dias, per ? Math.round((per.ate.peso - per.de.peso) * 10) / 10 : null, per ? Math.round(per.gmd * 1000) / 1000 : null]),
      })}
      filtros={
        <Filtro label="Lote">
          <select className="input w-auto py-1.5" value={id} onChange={(e) => setLoteId(e.target.value)}>
            {lots.data.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
          </select>
        </Filtro>
      }
    >
      <Indicadores
        itens={[
          { label: "Cabeças", valor: fmtInt(s?.cabecas ?? 0) },
          { label: "Peso médio atual", valor: fmtKg(s?.pesoMedio, 0), sub: s?.ultimaPesagem ? `pesado em ${fmtData(s.ultimaPesagem)}` : "sem pesagem" },
          { label: "GMD do lote", valor: fmtGmd(s?.gmd), tom: "pasto", sub: "últimas pesagens" },
          { label: "Pesagens", valor: fmtInt(s?.serie.length ?? 0), sub: lot?.peso_alvo_kg ? `alvo ${fmtKg(lot.peso_alvo_kg, 0)}` : undefined },
        ]}
      />
      {(s?.serie.length ?? 0) > 1 && (
        <Panel title="Peso médio">
          <LineChart points={s!.serie.map((p) => ({ x: p.data, y: Math.round(p.peso) }))} target={lot?.peso_alvo_kg} />
        </Panel>
      )}
      <Panel flush>
        <Table
          head={<tr><th>Data</th><th className="num">Pesados</th><th className="num">Peso médio</th><th className="num">Dias</th><th className="num">Ganho</th><th className="num">GMD</th></tr>}
          empty={!linhas.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Esse lote ainda não tem pesagem.</p>}
        >
          {[...linhas].reverse().map(({ p, per }) => (
            <tr key={p.data}>
              <td>{fmtData(p.data)}</td>
              <td className="num">{fmtInt(p.n)}</td>
              <td className="num numero-sm">{fmtKg(p.peso, 1)}</td>
              <td className="num">{per ? fmtInt(per.dias) : "—"}</td>
              <td className="num">{per ? fmtKg(per.ate.peso - per.de.peso, 1) : "—"}</td>
              <td className={`num ${per && per.gmd < 0 ? "text-red-700" : ""}`}>{per ? fmtNum(per.gmd, 3) : "—"}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Relatorio>
  );
}

// ---------------------------------------------------------------------------
// Desempenho por agrupamento (criadores/origem e raças)
// ---------------------------------------------------------------------------
type Grupo = { chave: string; nome: string; animais: Animal[] };

function DesempenhoGrupos({ titulo, descricao, rotulo, agrupar, csvNome }: { titulo: string; descricao: string; rotulo: string; agrupar: (animais: Animal[], ctx: { compraPor: Map<string, string | null> }) => Grupo[]; csvNome: string }) {
  const base = useRelBase();
  const series = useSeries(base.data);
  const [soAtivos, setSoAtivos] = useState(true);

  const grupos = useMemo(() => {
    if (!base.data) return [];
    const compraPor = new Map<string, string | null>();
    for (const m of base.data.movs) if (m.tipo === "compra" && m.animal_id) compraPor.set(m.animal_id, m.partner_id);
    const animais = base.data.animais.filter((a) => !soAtivos || a.status === "ativo");
    return agrupar(animais, { compraPor })
      .map((g) => {
        const entrada = g.animais.map((a) => a.peso_entrada_kg).filter((p): p is number => p !== null).map(Number);
        const atual = g.animais.filter((a) => a.status === "ativo").map((a) => ultimoPeso(series.get(a.id))?.peso).filter((p): p is number => p !== undefined);
        const gmds = g.animais.map((a) => gmdAnimal(series.get(a.id))).filter((x): x is number => x !== null);
        const mortos = g.animais.filter((a) => a.status === "morto").length;
        return { ...g, n: g.animais.length, entrada: media(entrada), atual: media(atual), gmd: media(gmds), comGmd: gmds.length, mortos };
      })
      .sort((a, b) => b.n - a.n);
  }, [base.data, series, soAtivos, agrupar]);

  if (base.isLoading) return <Loading />;
  const maxGmd = Math.max(0.001, ...grupos.map((g) => g.gmd ?? 0));
  const melhor = grupos.filter((g) => g.comGmd >= 3 && g.gmd !== null).sort((a, b) => (b.gmd ?? 0) - (a.gmd ?? 0))[0];

  return (
    <Relatorio
      titulo={titulo}
      descricao={descricao}
      csv={() => ({
        nome: `${csvNome}-${hoje()}`,
        cabecalho: [rotulo, "Animais", "Peso médio de entrada (kg)", "Peso médio atual (kg)", "GMD médio (kg/dia)", "Animais com GMD", "Mortes"],
        linhas: grupos.map((g) => [g.nome, g.n, g.entrada ? Math.round(g.entrada) : null, g.atual ? Math.round(g.atual) : null, g.gmd !== null ? Math.round(g.gmd * 1000) / 1000 : null, g.comGmd, g.mortos]),
      })}
      filtros={
        <Filtro label="Animais">
          <select className="input w-auto py-1.5" value={soAtivos ? "a" : "t"} onChange={(e) => setSoAtivos(e.target.value === "a")}>
            <option value="a">Só os do rebanho</option>
            <option value="t">Todos, inclusive vendidos e mortos</option>
          </select>
        </Filtro>
      }
    >
      <Indicadores
        itens={[
          { label: rotulo === "Raça" ? "Raças" : "Origens", valor: fmtInt(grupos.length) },
          { label: "Animais", valor: fmtInt(soma(grupos.map((g) => g.n))) },
          { label: "Melhor GMD", valor: melhor ? fmtGmd(melhor.gmd) : "—", sub: melhor?.nome ?? "precisa de 3 animais pesados", tom: "pasto" },
          { label: "Mortes", valor: fmtInt(soma(grupos.map((g) => g.mortos))), tom: soma(grupos.map((g) => g.mortos)) ? "perigo" : undefined, sub: soAtivos ? "mostre todos para contar" : undefined },
        ]}
      />
      <Panel flush>
        <Table
          head={<tr><th>{rotulo}</th><th className="num">Animais</th><th className="num hidden sm:table-cell">Peso de entrada</th><th className="num">Peso atual</th><th className="num">GMD médio</th><th className="hidden w-40 md:table-cell"></th><th className="num hidden sm:table-cell">Mortes</th></tr>}
          empty={!grupos.length && <p className="px-4 py-8 text-center text-sm text-stone-500">Nenhum animal cadastrado.</p>}
        >
          {grupos.map((g) => (
            <tr key={g.chave}>
              <td className="font-medium">{g.nome}</td>
              <td className="num">{fmtInt(g.n)}</td>
              <td className="num hidden sm:table-cell">{fmtKg(g.entrada, 0)}</td>
              <td className="num">{fmtKg(g.atual, 0)}</td>
              <td className={`num numero-sm ${g.gmd !== null && g.gmd < 0 ? "text-red-700" : ""}`}>{g.gmd !== null ? fmtNum(g.gmd, 3) : "—"}</td>
              <td className="hidden md:table-cell">{g.gmd !== null && <BarraFina valor={Math.max(0, g.gmd)} max={maxGmd} />}</td>
              <td className="num hidden sm:table-cell">{g.mortos ? fmtInt(g.mortos) : "—"}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Relatorio>
  );
}

export function Origem({ parceiros }: { parceiros: Map<string, { nome: string }> }) {
  const agrupar = useMemo(
    () => (animais: Animal[], { compraPor }: { compraPor: Map<string, string | null> }) => {
      const g = new Map<string, Grupo>();
      for (const a of animais) {
        const pid = compraPor.get(a.id) ?? null;
        const chave = a.origem === "nascido" ? "_nascido" : pid ?? "_sem";
        const nome = a.origem === "nascido" ? "Nascidos na fazenda" : pid ? parceiros.get(pid)?.nome ?? "Vendedor removido" : "Compra sem vendedor informado";
        const x = g.get(chave) ?? { chave, nome, animais: [] };
        x.animais.push(a);
        g.set(chave, x);
      }
      return [...g.values()];
    },
    [parceiros],
  );
  return <DesempenhoGrupos titulo="Desempenho dos criadores" descricao="Como se saem os animais de cada vendedor (e os nascidos na fazenda): peso de entrada, peso atual e ganho diário." rotulo="Origem" agrupar={agrupar} csvNome="desempenho-criadores" />;
}

const agruparRaca = (animais: Animal[]) => {
  const g = new Map<string, Grupo>();
  for (const a of animais) {
    const nome = a.raca?.trim() || "Sem raça informada";
    const x = g.get(nome) ?? { chave: nome, nome, animais: [] };
    x.animais.push(a);
    g.set(nome, x);
  }
  return [...g.values()];
};

export function Racas() {
  return <DesempenhoGrupos titulo="Desempenho das raças" descricao="Peso e ganho diário médio de cada raça do rebanho." rotulo="Raça" agrupar={agruparRaca} csvNome="desempenho-racas" />;
}
