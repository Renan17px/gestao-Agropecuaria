// Tela Manutenção de Pastos: o satélite com os Pastos pintados pela situação,
// o que falta fazer em cada um e o histórico completo (manutenções, produtos,
// gado que entrou e saiu, medições de capim e tarefas).
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, Ban, CalendarPlus, Check, ClipboardCheck, Download, History, ListTodo, Map as MapIcon, Pencil, Sprout, Trash2, X,
} from "lucide-react";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { addDays, diasEntre, fmtBRL, fmtData, fmtDataCurta, fmtNum, hoje, relativo } from "@/lib/format";
import { baixarCsv } from "@/lib/csv";
import { STATUS_LABEL, usePaddockLots, usePaddocks, type Paddock } from "@/mapa/data/paddocks";
import { Badge, EmptyState, ErrorNote, Loading, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { QuemFez } from "@/components/QuemFez";
import { UsoPastoModal, type UsoAlvo } from "@/pages/EstoquePastos";
import type { PaddockApplication } from "@/lib/db";
import { MapaManutencao } from "./MapaManutencao";
import { useApagarManutencao, useManutencaoDados, useMudarStatus } from "./dados";
import { FeitaModal, ManutencaoModal, type ManutAlvo } from "./modais";
import {
  EVENTO_LABEL, ORDEM_SITUACAO, SITUACAO, TIPO_LABEL,
  atraso, ordenarPendentes, situacaoDoPasto, tempoDesde, ultimaPorTipo, ultimoCuidadoPorPasto,
  type Evento, type Manutencao, type Pendente, type Situacao, type TipoEvento, type TipoManutencao,
} from "./regras";

type Aba = "fazer" | "historico" | "pastos";

/** Colunas "última vez" da tabela Por Pasto. */
const ULTIMAS: TipoManutencao[] = ["rocada", "adubacao", "calagem", "invasoras", "cerca", "agua"];

const TOM_SITUACAO: Record<Situacao, "perigo" | "ouro" | "pasto" | "neutro" | "alerta"> = {
  atrasada: "perigo",
  a_fazer: "ouro",
  em_dia: "pasto",
  reforma: "alerta",
  sem_registro: "neutro",
};

function Bolinha({ cor }: { cor: string }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: cor }} aria-hidden />;
}

function quando(d: string | null, ref: string): ReactNode {
  if (!d) return <span className="text-stone-500">Sem data</span>;
  const a = diasEntre(d, ref);
  if (a > 0) return <span className="font-medium text-red-700">{fmtDataCurta(d)} · atrasada {a === 1 ? "1 dia" : `${a} dias`}</span>;
  return <span>{fmtDataCurta(d)} · {relativo(d, ref)}</span>;
}

export default function ManutencaoPage() {
  const { current } = useFarm();
  const pode = usePode();
  const podeMexer = pode.editar("pastos");
  const podeApagar = podeMexer && canManageMembers(current?.role);
  const H = hoje();

  const paddocksQ = usePaddocks(current?.id);
  const lotsQ = usePaddockLots(current?.id);
  const pastos = useMemo(() => paddocksQ.data ?? [], [paddocksQ.data]);
  const pastoPorId = useMemo(() => new Map(pastos.map((p) => [p.id, p])), [pastos]);
  const nomeDoPasto = useCallback((id: string | null) => (id ? pastoPorId.get(id)?.nome ?? "" : ""), [pastoPorId]);
  const dados = useManutencaoDados(nomeDoPasto);

  const [selId, setSelId] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("fazer");
  const [alvo, setAlvo] = useState<ManutAlvo>(null);
  const [feita, setFeita] = useState<Manutencao | null>(null);
  const [uso, setUso] = useState<UsoAlvo>(null);
  const [filtroEv, setFiltroEv] = useState<TipoEvento | "todos">("todos");
  const [periodo, setPeriodo] = useState<"tudo" | "12m" | "30d">("tudo");
  const mudar = useMudarStatus();
  const apagar = useApagarManutencao();

  const sel = selId ? pastoPorId.get(selId) ?? null : null;

  // ---- situação de cada Pasto
  const pendPorPasto = useMemo(() => {
    const m = new Map<string, Pendente[]>();
    for (const p of dados.pendentes) {
      if (!p.paddockId) continue;
      m.set(p.paddockId, [...(m.get(p.paddockId) ?? []), p]);
    }
    return m;
  }, [dados.pendentes]);
  const ultimoCuidado = useMemo(() => ultimoCuidadoPorPasto(dados.eventos), [dados.eventos]);
  const situacao = useMemo(() => {
    const r: Record<string, Situacao> = {};
    for (const p of pastos) r[p.id] = situacaoDoPasto(p, pendPorPasto.get(p.id) ?? [], ultimoCuidado.get(p.id) ?? null, H);
    return r;
  }, [pastos, pendPorPasto, ultimoCuidado, H]);
  const cores = useMemo(() => Object.fromEntries(Object.entries(situacao).map(([id, s]) => [id, SITUACAO[s].cor])), [situacao]);
  const legendas = useMemo(() => {
    const r: Record<string, string> = {};
    for (const p of pastos) {
      const pend = pendPorPasto.get(p.id) ?? [];
      const atr = pend.filter((x) => x.data && x.data < H).length;
      r[p.id] = atr ? `${atr} atrasada${atr > 1 ? "s" : ""}` : pend.length ? `${pend.length} a fazer` : SITUACAO[situacao[p.id]].label;
    }
    return r;
  }, [pastos, pendPorPasto, situacao, H]);
  const contagem = useMemo(() => {
    const c = Object.fromEntries(ORDEM_SITUACAO.map((s) => [s, 0])) as Record<Situacao, number>;
    for (const s of Object.values(situacao)) c[s] += 1;
    return c;
  }, [situacao]);

  // ---- números do topo
  const um_ano = addDays(H, -365);
  const resumo = useMemo(() => {
    const atrasadas = dados.pendentes.filter((p) => p.data && p.data < H).length;
    const proximas = dados.pendentes.filter((p) => !p.data || (p.data >= H && p.data <= addDays(H, 30))).length;
    const feitas = dados.eventos.filter((e) => (e.tipo === "manutencao" || e.tipo === "produto") && e.data >= um_ano);
    const gasto = feitas.reduce((s, e) => s + (e.custo ?? 0), 0);
    return { atrasadas, proximas, feitas: feitas.length, gasto };
  }, [dados.pendentes, dados.eventos, H, um_ano]);

  // ---- listas filtradas pelo Pasto escolhido
  const pendentes = useMemo(() => ordenarPendentes(dados.pendentes.filter((p) => !sel || p.paddockId === sel.id)), [dados.pendentes, sel]);
  const desde = periodo === "30d" ? addDays(H, -30) : periodo === "12m" ? um_ano : "";
  const eventos = useMemo(
    () => dados.eventos.filter((e) => (!sel || e.paddockId === sel.id) && (filtroEv === "todos" || e.tipo === filtroEv) && (!desde || e.data >= desde)),
    [dados.eventos, sel, filtroEv, desde],
  );
  const tiposPresentes = useMemo(() => {
    const s = new Set<TipoEvento>();
    for (const e of dados.eventos) if (!sel || e.paddockId === sel.id) s.add(e.tipo);
    return (Object.keys(EVENTO_LABEL) as TipoEvento[]).filter((t) => s.has(t));
  }, [dados.eventos, sel]);

  const lotePorPasto = useMemo(() => {
    const m = new Map<string, { nome: string; desde: string | null; cabecas: number | null }[]>();
    for (const l of lotsQ.data ?? []) m.set(l.paddock_id, [...(m.get(l.paddock_id) ?? []), { nome: l.nome, desde: l.paddock_desde, cabecas: l.cabecas }]);
    return m;
  }, [lotsQ.data]);

  const escolher = (id: string | null) => setSelId((atual) => (id && atual === id ? null : id));

  const exportar = () => {
    baixarCsv(
      `historico-pastos${sel ? `-${sel.nome}` : ""}-${H}`,
      ["Data", "Pasto", "O que", "Detalhe", "Custo (R$)", "Tipo"],
      eventos.map((e) => [fmtData(e.data), e.pastoNome, e.titulo, e.detalhe ?? "", e.custo ?? null, EVENTO_LABEL[e.tipo]]),
    );
  };

  const editarEvento = (e: Evento) => {
    if (e.tipo === "manutencao") setAlvo({ modo: "editar", manutencao: e.ref as Manutencao });
    else if (e.tipo === "produto") setUso({ uso: e.ref as PaddockApplication });
  };

  if (paddocksQ.isLoading) return <Loading />;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Manutenção de Pastos"
        description="Tudo o que foi feito em cada Pasto e o que ainda falta fazer: roçada, adubação, cerca, água, reforma. Clique num Pasto no mapa para ver só ele."
        actions={podeMexer && pastos.length > 0 && (
          <>
            <button className="btn-secondary" onClick={() => setAlvo({ modo: "registrar", pastos: sel ? [sel.id] : [] })}><ClipboardCheck className="h-4 w-4" /> Registrar feita</button>
            <button className="btn-primary" onClick={() => setAlvo({ modo: "planejar", pastos: sel ? [sel.id] : [] })}><CalendarPlus className="h-4 w-4" /> Planejar manutenção</button>
          </>
        )}
      />
      <ErrorNote error={paddocksQ.error || dados.error || mudar.error || apagar.error} />

      {pastos.length === 0 ? (
        <div className="painel">
          <EmptyState
            icon={<MapIcon className="h-9 w-9" />}
            title="Nenhum Pasto desenhado ainda"
            text="Desenhe os Pastos no mapa da tela Pastos. Depois eles aparecem aqui no satélite para planejar e registrar a manutenção."
            action={<Link className="btn-primary" to="/mapa">Ir para Pastos</Link>}
          />
        </div>
      ) : (
        <>
          <div className="painel mb-5 grid grid-cols-2 gap-4 p-4 md:grid-cols-4">
            <Stat label="Atrasadas" value={resumo.atrasadas} tone={resumo.atrasadas ? "perigo" : undefined} sub={resumo.atrasadas ? "data já passou" : "nada vencido"} />
            <Stat label="A fazer em 30 dias" value={resumo.proximas} tone={resumo.proximas ? "ouro" : undefined} sub="inclui as sem data" />
            <Stat label="Feitas em 12 meses" value={resumo.feitas} tone="pasto" sub="manutenções e produtos" />
            <Stat label="Gasto em 12 meses" value={fmtBRL(resumo.gasto)} sub="custo lançado nas manutenções" />
          </div>

          <div className="mb-5 grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div>
              <div className="h-[340px] sm:h-[440px] lg:h-[540px]">
                <MapaManutencao paddocks={pastos} cores={cores} legendas={legendas} selectedId={selId} onSelect={escolher} />
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-stone-600" aria-label="Legenda do mapa">
                {ORDEM_SITUACAO.map((s) => (
                  <li key={s} className="flex items-center gap-1.5" title={SITUACAO[s].texto}>
                    <Bolinha cor={SITUACAO[s].cor} /> {SITUACAO[s].label} <span className="text-stone-400">{contagem[s]}</span>
                  </li>
                ))}
              </ul>
            </div>

            {sel ? (
              <FichaPasto
                pasto={sel}
                situacao={situacao[sel.id]}
                pendentes={pendentes}
                eventos={dados.eventos}
                lotes={lotePorPasto.get(sel.id) ?? []}
                ultimo={ultimoCuidado.get(sel.id) ?? null}
                podeMexer={podeMexer}
                onFechar={() => setSelId(null)}
                onPlanejar={(tipo) => setAlvo({ modo: "planejar", pastos: [sel.id], tipo })}
                onRegistrar={(tipo) => setAlvo({ modo: "registrar", pastos: [sel.id], tipo })}
                onUsarProduto={() => setUso({ pasto: sel.id })}
                onFeita={setFeita}
                onEditar={(m) => setAlvo({ modo: "editar", manutencao: m })}
              />
            ) : (
              <ListaPastos
                pastos={pastos}
                situacao={situacao}
                pendPorPasto={pendPorPasto}
                ultimoCuidado={ultimoCuidado}
                onEscolher={escolher}
              />
            )}
          </div>

          {sel && (
            <div className="mb-3 flex items-center gap-2 text-sm">
              <span className="text-stone-600">Mostrando só</span>
              <button className="inline-flex items-center gap-1 rounded-full bg-carvao px-3 py-1 text-cal" onClick={() => setSelId(null)}>
                {sel.nome} <X className="h-3.5 w-3.5" aria-label="Ver todos" />
              </button>
            </div>
          )}

          <Tabs<Aba>
            value={aba}
            onChange={setAba}
            tabs={[
              { id: "fazer", label: "O que falta fazer", count: pendentes.length },
              { id: "historico", label: "Histórico", count: eventos.length },
              { id: "pastos", label: "Por Pasto" },
            ]}
          />

          {aba === "fazer" && (
            <Panel flush>
              {dados.isLoading ? <Loading /> : (
                <Table
                  head={<tr><th>Fazer até</th><th>Pasto</th><th>O que</th><th className="hidden md:table-cell">Responsável</th><th className="num hidden md:table-cell">Custo previsto</th><th className="w-44" /></tr>}
                  empty={!pendentes.length && (
                    <EmptyState
                      icon={<ListTodo className="h-8 w-8" />}
                      title={sel ? `Nada pendente no Pasto ${sel.nome}` : "Nada pendente nos Pastos"}
                      text="Planeje a próxima roçada, adubação ou conserto de cerca e ela aparece aqui e no mapa."
                      action={podeMexer && <button className="btn-primary" onClick={() => setAlvo({ modo: "planejar", pastos: sel ? [sel.id] : [] })}>Planejar manutenção</button>}
                    />
                  )}
                >
                  {pendentes.map((p) => (
                    <LinhaPendente
                      key={p.key}
                      p={p}
                      hoje={H}
                      podeMexer={podeMexer}
                      podeApagar={podeApagar}
                      onPasto={() => p.paddockId && setSelId(p.paddockId)}
                      onFeita={setFeita}
                      onEditar={(m) => setAlvo({ modo: "editar", manutencao: m })}
                      onCancelar={(m) => confirmar(`Cancelar "${TIPO_LABEL[m.tipo]}" em ${p.pastoNome}?`) && mudar.mutate({ id: m.id, status: "cancelada" })}
                      onApagar={(m) => confirmar("Apagar esta manutenção? Ela some de vez.") && apagar.mutate(m.id)}
                    />
                  ))}
                </Table>
              )}
            </Panel>
          )}

          {aba === "historico" && (
            <Panel
              flush
              title={
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["todos", ...tiposPresentes] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setFiltroEv(t)}
                      className={`rounded-full px-3 py-1 text-xs ${filtroEv === t ? "bg-carvao text-cal" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:ring-stone-400"}`}
                    >
                      {t === "todos" ? "Tudo" : EVENTO_LABEL[t]}
                    </button>
                  ))}
                </div>
              }
              actions={<>
                <select className="input w-auto py-1 text-xs" value={periodo} onChange={(e) => setPeriodo(e.target.value as typeof periodo)} aria-label="Período">
                  <option value="tudo">Desde o começo</option>
                  <option value="12m">12 meses</option>
                  <option value="30d">30 dias</option>
                </select>
                <button className="btn-secondary btn-sm livre" onClick={exportar} disabled={!eventos.length} title="Baixar planilha"><Download className="h-3.5 w-3.5" /><span className="hidden sm:inline">Planilha</span></button>
              </>}
            >
              {dados.isLoading ? <Loading /> : (
                <Table
                  head={<tr><th>Data</th><th>Pasto</th><th>O que aconteceu</th><th className="hidden md:table-cell">Detalhe</th><th className="num hidden sm:table-cell">Custo</th><th className="w-20" /></tr>}
                  empty={!eventos.length && (
                    <EmptyState
                      icon={<History className="h-8 w-8" />}
                      title="Nada no histórico ainda"
                      text="Manutenções feitas, produtos usados, gado que entrou e saiu e medições de capim aparecem aqui."
                    />
                  )}
                >
                  {eventos.map((e) => (
                    <tr key={e.key}>
                      <td className="whitespace-nowrap">{fmtData(e.data)}{e.autoria && <QuemFez row={e.autoria} />}</td>
                      <td>
                        {e.paddockId ? <button className="text-left font-medium hover:underline" onClick={() => setSelId(e.paddockId)}>{e.pastoNome}</button> : <span>{e.pastoNome || "—"} <span className="text-xs text-stone-400">(apagado)</span></span>}
                      </td>
                      <td><span className="inline-flex items-center gap-2"><IconeEvento tipo={e.tipo} />{e.titulo}</span></td>
                      <td className="hidden max-w-xs text-stone-600 md:table-cell">{e.detalhe ?? "—"}</td>
                      <td className="num hidden sm:table-cell">{e.custo ? fmtBRL(e.custo) : "—"}</td>
                      <td className="whitespace-nowrap text-right">
                        {podeMexer && (e.tipo === "manutencao" || e.tipo === "produto") && (
                          <button className="btn-ghost btn-sm" title="Editar" aria-label="Editar" onClick={() => editarEvento(e)}><Pencil className="h-3.5 w-3.5" /></button>
                        )}
                        {podeApagar && e.tipo === "manutencao" && (
                          <button className="text-stone-400 hover:text-red-700" aria-label="Apagar" onClick={() => confirmar("Apagar este registro do histórico?") && apagar.mutate((e.ref as Manutencao).id)}><Trash2 className="h-4 w-4" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Panel>
          )}

          {aba === "pastos" && (
            <Panel flush>
              <Table
                head={
                  <tr>
                    <th>Pasto</th>
                    <th>Situação</th>
                    {ULTIMAS.map((t) => <th key={t} className="hidden lg:table-cell">{TIPO_LABEL[t].replace("Controle de invasoras", "Invasoras").replace("Bebedouro e água", "Água")}</th>)}
                    <th>Próxima</th>
                    <th className="num hidden md:table-cell">Gasto 12 meses</th>
                  </tr>
                }
              >
                {pastos.filter((p) => !sel || p.id === sel.id).map((p) => {
                  const ult = ultimaPorTipo(dados.eventos, p.id);
                  const prox = ordenarPendentes(pendPorPasto.get(p.id) ?? [])[0];
                  const gasto = dados.eventos.filter((e) => e.paddockId === p.id && e.data >= um_ano).reduce((s, e) => s + (e.custo ?? 0), 0);
                  const s = situacao[p.id];
                  return (
                    <tr key={p.id}>
                      <td><button className="text-left font-medium hover:underline" onClick={() => setSelId(p.id)}>{p.nome}</button><span className="block text-xs text-stone-500">{fmtNum(p.area_ha, 1)} ha{p.tipo_capim ? ` · ${p.tipo_capim}` : ""}</span></td>
                      <td className="whitespace-nowrap"><Badge tone={TOM_SITUACAO[s]}>{SITUACAO[s].label}</Badge></td>
                      {ULTIMAS.map((t) => (
                        <td key={t} className="hidden whitespace-nowrap text-stone-600 lg:table-cell">{ult[t] ? <span title={fmtData(ult[t])}>{tempoDesde(ult[t]!, H)}</span> : <span className="text-stone-400">nunca</span>}</td>
                      ))}
                      <td>{prox ? <><span className="block">{prox.titulo}</span><span className="text-xs">{quando(prox.data, H)}</span></> : <span className="text-stone-400">nada marcado</span>}</td>
                      <td className="num hidden md:table-cell">{gasto ? fmtBRL(gasto) : "—"}</td>
                    </tr>
                  );
                })}
              </Table>
            </Panel>
          )}
        </>
      )}

      <ManutencaoModal alvo={alvo} pastos={pastos} onClose={() => setAlvo(null)} />
      <FeitaModal manutencao={feita} onClose={() => setFeita(null)} />
      <UsoPastoModal alvo={uso} onClose={() => setUso(null)} />
    </div>
  );
}

function IconeEvento({ tipo }: { tipo: TipoEvento }) {
  const cls = "h-3.5 w-3.5 shrink-0";
  const cor: Record<TipoEvento, string> = {
    manutencao: "text-[#3f6a1f]", produto: "text-[#8a6514]", entrada: "text-sky-700", saida: "text-stone-500", medicao: "text-emerald-700", tarefa: "text-stone-600",
  };
  const Icone = tipo === "manutencao" ? ClipboardCheck : tipo === "produto" ? Sprout : tipo === "tarefa" ? Check : tipo === "medicao" ? Sprout : MapIcon;
  return <Icone className={`${cls} ${cor[tipo]}`} aria-hidden />;
}

function LinhaPendente({
  p, hoje: H, podeMexer, podeApagar, onPasto, onFeita, onEditar, onCancelar, onApagar,
}: {
  p: Pendente; hoje: string; podeMexer: boolean; podeApagar: boolean;
  onPasto: () => void; onFeita: (m: Manutencao) => void; onEditar: (m: Manutencao) => void; onCancelar: (m: Manutencao) => void; onApagar: (m: Manutencao) => void;
}) {
  const m = p.manutencao;
  const atr = atraso(p, H);
  return (
    <tr className={atr && atr > 0 ? "bg-red-50/50" : undefined}>
      <td className="whitespace-nowrap">{quando(p.data, H)}{m && <QuemFez row={m} />}</td>
      <td><button className="text-left font-medium hover:underline" onClick={onPasto}>{p.pastoNome || "—"}</button></td>
      <td>
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {p.titulo}
          {p.prioridade === "alta" && <Badge tone="perigo">Alta</Badge>}
          {p.origem === "tarefa" && <Link to="/tarefas"><Badge>Tarefa</Badge></Link>}
          {m?.repetir_meses && <Badge>Repete a cada {m.repetir_meses === 1 ? "mês" : `${m.repetir_meses} meses`}</Badge>}
        </span>
        {m?.observacao && <span className="block text-xs text-stone-500">{m.observacao}</span>}
      </td>
      <td className="hidden text-stone-600 md:table-cell">{p.responsavel ?? "—"}</td>
      <td className="num hidden md:table-cell">{m?.custo ? fmtBRL(Number(m.custo)) : "—"}</td>
      <td className="whitespace-nowrap text-right">
        {m && podeMexer && (
          <>
            <button className="btn-secondary btn-sm" onClick={() => onFeita(m)}><Check className="h-3.5 w-3.5" /> Feita</button>
            <button className="btn-ghost btn-sm" title="Editar" aria-label="Editar" onClick={() => onEditar(m)}><Pencil className="h-3.5 w-3.5" /></button>
            <button className="btn-ghost btn-sm" title="Cancelar" aria-label="Cancelar" onClick={() => onCancelar(m)}><Ban className="h-3.5 w-3.5" /></button>
            {podeApagar && <button className="text-stone-400 hover:text-red-700" aria-label="Apagar" onClick={() => onApagar(m)}><Trash2 className="h-4 w-4" /></button>}
          </>
        )}
        {p.origem === "tarefa" && <Link className="btn-ghost btn-sm" to="/tarefas">Abrir</Link>}
      </td>
    </tr>
  );
}

function ListaPastos({
  pastos, situacao, pendPorPasto, ultimoCuidado, onEscolher,
}: {
  pastos: Paddock[]; situacao: Record<string, Situacao>; pendPorPasto: Map<string, Pendente[]>; ultimoCuidado: Map<string, string>; onEscolher: (id: string) => void;
}) {
  const H = hoje();
  const ordem = [...pastos].sort((a, b) =>
    ORDEM_SITUACAO.indexOf(situacao[a.id]) - ORDEM_SITUACAO.indexOf(situacao[b.id]) || a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }),
  );
  return (
    <Panel flush title={`Pastos (${pastos.length})`} className="flex max-h-[600px] flex-col lg:max-h-[572px]">
      <ul className="divide-y divide-stone-100 overflow-y-auto">
        {ordem.map((p) => {
          const s = situacao[p.id];
          const pend = ordenarPendentes(pendPorPasto.get(p.id) ?? []);
          const ult = ultimoCuidado.get(p.id);
          return (
            <li key={p.id}>
              <button className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-stone-50" onClick={() => onEscolher(p.id)}>
                <span className="mt-1.5"><Bolinha cor={SITUACAO[s].cor} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-medium">{p.nome}</span>
                    <span className="shrink-0 text-xs text-stone-500">{fmtNum(p.area_ha, 1)} ha</span>
                  </span>
                  <span className="block truncate text-xs text-stone-600">
                    {pend[0] ? <>{pend[0].titulo} · {quando(pend[0].data, H)}{pend.length > 1 ? ` · +${pend.length - 1}` : ""}</> : ult ? `Último cuidado ${tempoDesde(ult, H)}` : "Nenhum cuidado registrado"}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function FichaPasto({
  pasto, situacao, pendentes, eventos, lotes, ultimo, podeMexer, onFechar, onPlanejar, onRegistrar, onUsarProduto, onFeita, onEditar,
}: {
  pasto: Paddock; situacao: Situacao; pendentes: Pendente[]; eventos: Evento[];
  lotes: { nome: string; desde: string | null; cabecas: number | null }[]; ultimo: string | null; podeMexer: boolean;
  onFechar: () => void; onPlanejar: (t?: TipoManutencao) => void; onRegistrar: (t?: TipoManutencao) => void; onUsarProduto: () => void;
  onFeita: (m: Manutencao) => void; onEditar: (m: Manutencao) => void;
}) {
  const H = hoje();
  const ult = ultimaPorTipo(eventos, pasto.id);
  const recentes = eventos.filter((e) => e.paddockId === pasto.id).slice(0, 5);
  return (
    <section className="painel flex flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-stone-200/80 px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Bolinha cor={SITUACAO[situacao].cor} /> {pasto.nome}</h2>
          <p className="text-sm text-stone-600">
            {fmtNum(pasto.area_ha, 1)} ha{pasto.tipo_capim ? ` · ${pasto.tipo_capim}` : ""} · {STATUS_LABEL[pasto.status]}
          </p>
          <p className="mt-0.5 text-sm text-stone-600">
            {lotes.length
              ? lotes.map((l) => `Lote ${l.nome}${l.cabecas ? ` (${l.cabecas} cab.)` : ""}${l.desde ? ` desde ${fmtDataCurta(l.desde)}` : ""}`).join(" · ")
              : "Sem gado agora (em descanso)"}
          </p>
        </div>
        <button onClick={onFechar} className="-mr-1 rounded-md p-1.5 text-stone-500 hover:bg-stone-100" aria-label="Fechar o Pasto e ver todos"><X className="h-5 w-5" /></button>
      </div>

      {podeMexer && (
        <div className="flex flex-wrap gap-2 border-b border-stone-200/80 px-4 py-3">
          <button className="btn-primary btn-sm" onClick={() => onPlanejar()}><CalendarPlus className="h-3.5 w-3.5" /> Planejar</button>
          <button className="btn-secondary btn-sm" onClick={() => onRegistrar()}><ClipboardCheck className="h-3.5 w-3.5" /> Registrar feita</button>
          <button className="btn-secondary btn-sm" onClick={onUsarProduto}><Sprout className="h-3.5 w-3.5" /> Usar produto</button>
        </div>
      )}

      <div className="space-y-4 px-4 py-3">
        <div>
          <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold">
            {pendentes.some((p) => p.data && p.data < H) && <AlertTriangle className="h-4 w-4 text-red-700" aria-hidden />} O que falta fazer
          </h3>
          {pendentes.length ? (
            <ul className="space-y-1.5">
              {pendentes.slice(0, 6).map((p) => (
                <li key={p.key} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.titulo}{p.origem === "tarefa" && <span className="ml-1 text-xs font-normal text-stone-500">(tarefa)</span>}</span>
                    <span className="text-xs">{quando(p.data, H)}</span>
                  </span>
                  {p.manutencao && podeMexer && (
                    <span className="flex shrink-0 gap-1">
                      <button className="btn-secondary btn-sm" onClick={() => onFeita(p.manutencao!)}><Check className="h-3.5 w-3.5" /> Feita</button>
                      <button className="btn-ghost btn-sm" aria-label="Editar" title="Editar" onClick={() => onEditar(p.manutencao!)}><Pencil className="h-3.5 w-3.5" /></button>
                    </span>
                  )}
                </li>
              ))}
              {pendentes.length > 6 && <li className="text-xs text-stone-500">E mais {pendentes.length - 6} na lista abaixo.</li>}
            </ul>
          ) : (
            <p className="text-sm text-stone-500">Nada marcado para este Pasto.</p>
          )}
        </div>

        <div>
          <h3 className="mb-1.5 text-sm font-semibold">Última vez que foi feito</h3>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
            {ULTIMAS.map((t) => (
              <div key={t} className="min-w-0">
                <dt className="truncate text-xs text-stone-500">{TIPO_LABEL[t]}</dt>
                <dd className={ult[t] ? "" : "text-stone-400"}>
                  {ult[t] ? tempoDesde(ult[t]!, H) : podeMexer ? <button className="underline decoration-stone-300 underline-offset-2 hover:text-stone-700" onClick={() => onRegistrar(t)}>nunca · registrar</button> : "nunca"}
                </dd>
              </div>
            ))}
          </dl>
          {ultimo && <p className="mt-1.5 text-xs text-stone-500">Último cuidado: {fmtData(ultimo)}.</p>}
        </div>

        <div>
          <h3 className="mb-1.5 text-sm font-semibold">Últimos acontecimentos</h3>
          {recentes.length ? (
            <ol className="space-y-1.5 border-l-2 border-stone-200 pl-3 text-sm">
              {recentes.map((e) => (
                <li key={e.key}>
                  <span className="text-xs text-stone-500">{fmtData(e.data)}</span>
                  <span className="flex items-center gap-1.5"><IconeEvento tipo={e.tipo} />{e.titulo}{e.custo ? <span className="text-stone-500"> · {fmtBRL(e.custo)}</span> : null}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-stone-500">Nada registrado ainda. O histórico completo fica na aba Histórico, abaixo.</p>
          )}
        </div>
      </div>
    </section>
  );
}
