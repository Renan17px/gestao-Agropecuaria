import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRightLeft, CircleOff, HeartPulse, LogOut, MapPinned, Pencil, RotateCcw, Scale, Scissors, Syringe, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useFarmMutation, useFarmQuery, useLots, usePaddocks, usePartners, useSettings, DEFAULT_SETTINGS, type Animal, type HealthEvent, type Movement, type ReproEvent, type Weighing } from "@/lib/db";
import { fmtBRL, fmtData, fmtKg, fmtNum, idade, relativo } from "@/lib/format";
import {
  CATEGORIA_LABEL,
  MOV_LABEL,
  REPRO_LABEL,
  SANIDADE_LABEL,
  SEXO_LABEL,
  STATUS_ANIMAL_LABEL,
  arrobas,
  causaLabel,
  gmdPorPeriodo,
  gmdRecente,
  normalizarPesagens,
  projecaoAbate,
  ehEquino,
} from "@/lib/pecuaria";
import { Badge, EmptyState, ErrorNote, LineChart, Loading, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { AnimalEditModal, MoverAnimaisModal, MoverPastoModal, SaidaModal } from "@/forms/rebanho";
import { CastracaoModal, PesagemModal, ReproModal, SanidadeModal } from "@/forms/manejo";
import { BotaoOutraFazenda, TransferirAnimaisModal } from "@/forms/transferencia";
import { QuemFez } from "@/components/QuemFez";

interface Ficha {
  animal: Animal;
  pesagens: Weighing[];
  sanidade: HealthEvent[];
  repro: ReproEvent[];
  movs: Movement[];
  filhos: Array<Pick<Animal, "id" | "brinco" | "sexo" | "nascimento" | "status">>;
  mae: Pick<Animal, "id" | "brinco"> | null;
}

export function AnimalFicha() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { current } = useFarm();
  const pode = usePode();
  const gestor = canManageMembers(current?.role) && pode.editar("rebanho");
  const lots = useLots(false);
  const paddocks = usePaddocks();
  const partners = usePartners();
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const [aba, setAba] = useState<"peso" | "sanidade" | "repro" | "historico">("peso");
  const [modal, setModal] = useState<null | "editar" | "pesar" | "sanidade" | "repro" | "mover" | "modulo" | "saida" | "baixa" | "castrar" | "fazenda">(null);
  const [editSan, setEditSan] = useState<HealthEvent | null>(null);

  const q = useFarmQuery<Ficha | null>("animal", async (f) => {
    const { data: animal, error } = await supabase.from("animals").select("*").eq("farm_id", f).eq("id", id!).maybeSingle();
    if (error || !animal) return { data: null, error };
    const [p, s, r, m, fi, mae] = await Promise.all([
      supabase.from("weighings").select("*").eq("animal_id", id!).order("data"),
      supabase.from("health_events").select("*").eq("animal_id", id!).order("data", { ascending: false }),
      supabase.from("repro_events").select("*").eq("animal_id", id!).order("data", { ascending: false }),
      supabase.from("movements").select("*").eq("animal_id", id!).order("data", { ascending: false }).order("created_at", { ascending: false }),
      supabase.from("animals").select("id, brinco, sexo, nascimento, status").eq("mae_id", id!).order("nascimento", { ascending: false }),
      animal.mae_id ? supabase.from("animals").select("id, brinco").eq("id", animal.mae_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    ]);
    const err = p.error || s.error || r.error || m.error || fi.error || mae.error;
    if (err) return { data: null, error: err };
    return {
      data: {
        animal: animal as Animal,
        pesagens: (p.data ?? []) as Weighing[],
        sanidade: (s.data ?? []) as HealthEvent[],
        repro: (r.data ?? []) as ReproEvent[],
        movs: (m.data ?? []) as Movement[],
        filhos: (fi.data ?? []) as Ficha["filhos"],
        mae: (mae.data ?? null) as Ficha["mae"],
      },
      error: null,
    };
  }, [id]);

  const excluir = useFarmMutation(async () => {
    await run(supabase.from("animals").delete().eq("id", id!).select("id").single());
  }, () => nav("/animais"));

  const desfazerBaixa = useFarmMutation(async (movId: string) => {
    await run(supabase.rpc("undo_loss", { p_movement_id: movId }));
  });

  const apagarPesagem = useFarmMutation(async (wid: string) => {
    await run(supabase.from("weighings").delete().eq("id", wid).select("id").single());
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <EmptyState title="Animal não encontrado" action={<Link to="/animais" className="btn-secondary livre">Voltar para animais</Link>} />;

  const { animal: a, pesagens, sanidade, repro, movs, filhos, mae } = q.data;
  const lot = a.lot_id ? lots.data?.find((l) => l.id === a.lot_id) : null;
  const pontos = normalizarPesagens([
    ...(a.peso_entrada_kg ? [{ data: a.data_entrada, peso: Number(a.peso_entrada_kg) }] : []),
    ...pesagens.map((w) => ({ data: w.data, peso: Number(w.peso_kg) })),
  ]);
  const ultima = pontos.at(-1) ?? null;
  const gmd = gmdRecente(pontos, 3);
  const periodos = gmdPorPeriodo(pontos);
  const equino = ehEquino(a.categoria);
  const proj = equino ? null : projecaoAbate(ultima, gmd, lot?.peso_alvo_kg ?? null);
  const ativo = a.status === "ativo";
  const lotMap = byId(lots.data);
  const padMap = byId(paddocks.data);
  const parMap = byId(partners.data);
  const baixaAtual = a.status === "morto" || a.status === "perdido" ? movs.find((m) => m.tipo === (a.status === "morto" ? "morte" : "perda")) ?? null : null;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        back={<Link to="/animais" className="mb-2 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800"><ArrowLeft className="h-4 w-4" /> Animais</Link>}
        title={
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="numero">{a.brinco}</span>
            {a.nome && <span className="text-lg font-normal text-stone-500">{a.nome}</span>}
            {!ativo && <Badge tone={a.status === "morto" || a.status === "perdido" ? "perigo" : a.status === "transferido" ? "neutro" : "ouro"}>{STATUS_ANIMAL_LABEL[a.status]} em {fmtData(a.data_saida)}</Badge>}
            {a.castrado && <Badge>Castrado</Badge>}
          </span>
        }
        description={<>{[CATEGORIA_LABEL[a.categoria], SEXO_LABEL[a.sexo], a.raca, a.pelagem].filter(Boolean).join(", ")}<QuemFez row={a} prefixo="Cadastrado" /></>}
        actions={
          ativo ? (
            <>
              <button className="btn-primary" onClick={() => setModal("pesar")}><Scale className="h-4 w-4" /> Pesar</button>
              {pode.editar("manejo") && <button className="btn-secondary" onClick={() => setModal("sanidade")}><Syringe className="h-4 w-4" /> Sanidade</button>}
              {a.sexo === "F" && pode.editar("manejo") && <button className="btn-secondary" onClick={() => setModal("repro")}><HeartPulse className="h-4 w-4" /> Reprodução</button>}
              <button className="btn-secondary" onClick={() => setModal("mover")}><ArrowRightLeft className="h-4 w-4" /> Mudar de lote</button>
              <button className="btn-secondary" onClick={() => setModal("modulo")}><MapPinned className="h-4 w-4" /> Mudar de Pasto</button>
              {a.sexo === "M" && !a.castrado && pode.editar("manejo") && <button className="btn-secondary" onClick={() => setModal("castrar")}><Scissors className="h-4 w-4" /> Castrar</button>}
              <button className="btn-secondary" onClick={() => setModal("saida")}><LogOut className="h-4 w-4" /> Venda</button>
              <button className="btn-secondary" onClick={() => setModal("baixa")}><CircleOff className="h-4 w-4" /> Dar baixa</button>
              <BotaoOutraFazenda onClick={() => setModal("fazenda")} />
              <button className="btn-ghost px-2.5" onClick={() => setModal("editar")} title="Editar"><Pencil className="h-4 w-4" /></button>
            </>
          ) : (
            <>
              {gestor && baixaAtual && (
                <button
                  className="btn-secondary"
                  disabled={desfazerBaixa.isPending}
                  onClick={() => confirmar(a.status === "perdido" ? `O animal ${a.brinco} apareceu? Ele volta para o rebanho no lote e Pasto em que estava.` : `Desfazer a baixa por morte de ${a.brinco}? Use só se foi lançada por engano.`) && desfazerBaixa.mutate(baixaAtual.id)}
                >
                  <RotateCcw className="h-4 w-4" /> {a.status === "perdido" ? "Apareceu" : "Desfazer baixa"}
                </button>
              )}
              <button className="btn-ghost" onClick={() => setModal("editar")}><Pencil className="h-4 w-4" /> Editar</button>
            </>
          )
        }
      />

      <ErrorNote error={desfazerBaixa.error} />
      <Panel className="mb-5">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
          <Stat label="Último peso" value={fmtKg(ultima?.peso, 0)} sub={ultima ? (equino ? fmtData(ultima.data) : `${fmtData(ultima.data)} · ${fmtNum(arrobas(ultima.peso, cfg.rendimento_carcaca_pct), 1)} @`) : "sem pesagem"} />
          <Stat label="GMD recente" value={gmd !== null ? `${fmtNum(gmd, 3)} kg` : "—"} sub={gmd !== null ? "por dia, últimas pesagens" : "precisa de 2 pesagens"} tone={gmd !== null && gmd < 0 ? "perigo" : "pasto"} />
          <Stat label="Idade" value={idade(a.nascimento)} sub={a.nascimento ? `nasceu em ${fmtData(a.nascimento)}` : "nascimento não informado"} />
          <Stat
            label={lot ? `Lote ${lot.nome}` : "Lote"}
            value={proj ? fmtData(proj.data) : lot ? (equino ? lot.nome : lot.peso_alvo_kg ? "—" : "sem alvo") : "sem lote"}
            sub={proj ? (proj.dias === 0 ? "já atingiu o peso-alvo" : `abate previsto (alvo ${fmtKg(lot?.peso_alvo_kg, 0)})`) : undefined}
            tone={proj ? "ouro" : undefined}
          />
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 border-t border-stone-100 pt-4 text-sm sm:grid-cols-4">
          <div><dt className="text-stone-500">Entrada</dt><dd>{fmtData(a.data_entrada)} · {a.origem === "nascido" ? "nascimento" : a.origem === "comprado" ? "compra" : a.origem === "transferido" ? "veio de outra fazenda" : "outra"}</dd></div>
          <div>
            <dt className="text-stone-500">Valor de compra</dt>
            <dd>
              {fmtBRL(a.valor_compra)}
              {(() => {
                const arr = arrobas(a.peso_entrada_kg, cfg.rendimento_carcaca_pct);
                return a.valor_compra && arr && !equino ? <span className="text-stone-500"> · {fmtBRL(a.valor_compra / arr)}/@</span> : null;
              })()}
            </dd>
            {a.valor_compra && a.peso_entrada_kg && !equino ? <dd className="text-xs text-stone-500">{fmtNum(arrobas(a.peso_entrada_kg, cfg.rendimento_carcaca_pct), 1)} @ na entrada ({fmtKg(a.peso_entrada_kg, 0)})</dd> : null}
          </div>
          <div><dt className="text-stone-500">Pasto</dt><dd>{a.paddock_id ? padMap.get(a.paddock_id)?.nome ?? "—" : "fora de Pasto"}</dd></div>
          <div><dt className="text-stone-500">Mãe</dt><dd>{mae ? <Link className="underline decoration-stone-300 underline-offset-2 hover:decoration-stone-700" to={`/animais/${mae.id}`}>{mae.brinco}</Link> : "—"}</dd></div>
          <div><dt className="text-stone-500">Pai / sêmen</dt><dd>{a.pai ?? "—"}</dd></div>
        </dl>
        {a.observacao && <p className="mt-3 text-sm text-stone-600">{a.observacao}</p>}
      </Panel>

      <Tabs
        value={aba}
        onChange={setAba}
        tabs={[
          { id: "peso", label: "Peso e GMD", count: pesagens.length },
          { id: "sanidade", label: "Sanidade", count: sanidade.length },
          ...(a.sexo === "F" ? [{ id: "repro" as const, label: "Reprodução", count: repro.length }] : []),
          { id: "historico", label: "Histórico", count: movs.length },
        ]}
      />

      {aba === "peso" && (
        <div className="space-y-4">
          {pontos.length >= 2 && (
            <Panel title="Peso por data">
              <LineChart points={pontos.map((p) => ({ x: p.data, y: p.peso }))} target={lot?.peso_alvo_kg} />
            </Panel>
          )}
          <Panel flush>
            <Table
              head={<tr><th>Data</th><th className="num">Peso</th><th className="num">Ganho no período</th><th className="num">GMD</th><th className="w-10" /></tr>}
              empty={pesagens.length === 0 && <EmptyState title="Nenhuma pesagem" text="Pese o animal para acompanhar o ganho de peso." />}
            >
              {[...pesagens].reverse().map((w) => {
                const per = periodos.find((p) => p.ate.data === w.data);
                return (
                  <tr key={w.id}>
                    <td>{fmtData(w.data)}<QuemFez row={w} /></td>
                    <td className="num numero-sm">{fmtKg(Number(w.peso_kg))}</td>
                    <td className="num">{per ? `${per.ate.peso - per.de.peso >= 0 ? "+" : ""}${fmtKg(per.ate.peso - per.de.peso)} em ${per.dias} dias` : "—"}</td>
                    <td className={`num numero-sm ${per && per.gmd < 0 ? "text-red-700" : ""}`}>{per ? `${fmtNum(per.gmd, 3)} kg/dia` : "—"}</td>
                    <td>
                      {gestor && (
                        <button className="text-stone-400 hover:text-red-700" aria-label="Apagar pesagem" onClick={() => confirmar("Apagar esta pesagem?") && apagarPesagem.mutate(w.id)}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </Table>
          </Panel>
        </div>
      )}

      {aba === "sanidade" && (
        <Panel flush>
          <Table
            head={<tr><th>Data</th><th>Tipo</th><th>Produto</th><th className="hidden sm:table-cell">Dose</th><th>Próxima dose</th><th className="w-10" /></tr>}
            empty={sanidade.length === 0 && <EmptyState title="Nenhum registro de sanidade" text="Vacinas e tratamentos aplicados no lote inteiro aparecem na ficha do lote." />}
          >
            {sanidade.map((h) => (
              <tr key={h.id}>
                <td>{fmtData(h.data)}<QuemFez row={h} /></td>
                <td>{SANIDADE_LABEL[h.tipo]}</td>
                <td>{h.produto}</td>
                <td className="hidden text-stone-600 sm:table-cell">{h.dose ?? "—"}</td>
                <td>{h.proxima_dose ? <>{fmtData(h.proxima_dose)} <span className="text-xs text-stone-500">({relativo(h.proxima_dose)})</span></> : "—"}</td>
                <td className="w-10"><button className="text-stone-400 hover:text-stone-800" aria-label="Editar aplicação" onClick={() => setEditSan(h)}><Pencil className="h-4 w-4" /></button></td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}

      {aba === "repro" && (
        <div className="space-y-4">
          <Panel flush>
            <Table head={<tr><th>Data</th><th>Evento</th><th>Detalhe</th><th>Previsão de parto</th></tr>} empty={repro.length === 0 && <EmptyState title="Nenhum evento reprodutivo" />}>
              {repro.map((r) => (
                <tr key={r.id}>
                  <td>{fmtData(r.data)}<QuemFez row={r} /></td>
                  <td>{REPRO_LABEL[r.tipo]}</td>
                  <td>
                    {r.resultado ? <Badge tone={r.resultado === "prenhe" ? "pasto" : "neutro"}>{r.resultado === "prenhe" ? "Prenhe" : "Vazia"}</Badge> : r.touro ?? "—"}
                  </td>
                  <td>{fmtData(r.previsao_parto)}</td>
                </tr>
              ))}
            </Table>
          </Panel>
          {filhos.length > 0 && (
            <Panel title="Crias">
              <ul className="flex flex-wrap gap-2">
                {filhos.map((f) => (
                  <li key={f.id}>
                    <Link to={`/animais/${f.id}`} className="inline-flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-1.5 text-sm hover:border-stone-400">
                      <span className="numero-sm">{f.brinco}</span>
                      <span className="text-stone-500">{SEXO_LABEL[f.sexo]} · {fmtData(f.nascimento)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}

      {aba === "historico" && (
        <Panel flush>
          <Table head={<tr><th>Data</th><th>Movimentação</th><th>Detalhe</th><th className="num">Valor</th></tr>} empty={movs.length === 0 && <EmptyState title="Sem movimentações" />}>
            {movs.map((m) => (
              <tr key={m.id}>
                <td>{fmtData(m.data)}<QuemFez row={m} /></td>
                <td>{MOV_LABEL[m.tipo]}</td>
                <td className="text-stone-600">
                  {m.tipo === "troca_lote"
                    ? `${m.lot_origem_id ? lotMap.get(m.lot_origem_id)?.nome ?? "?" : "sem lote"} → ${m.lot_id ? lotMap.get(m.lot_id)?.nome ?? "?" : "sem lote"}`
                    : [m.lot_id && `lote ${lotMap.get(m.lot_id)?.nome ?? ""}`, m.partner_id && parMap.get(m.partner_id)?.nome, m.peso_total_kg && fmtKg(Number(m.peso_total_kg)), (m.tipo === "morte" || m.tipo === "perda") && causaLabel(m.tipo, m.causa), m.motivo].filter(Boolean).join(" · ") || "—"}
                </td>
                <td className="num">{fmtBRL(m.valor_total)}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}

      {gestor && (
        <div className="mt-8 border-t border-stone-300/60 pt-4">
          <button
            className="btn-danger px-2"
            onClick={() => confirmar(`Apagar o animal ${a.brinco} e todo o histórico dele? Para venda ou morte, use "Saída", que guarda o histórico.`) && excluir.mutate(undefined)}
          >
            <Trash2 className="h-4 w-4" /> Apagar cadastro
          </button>
          <ErrorNote error={excluir.error} />
        </div>
      )}

      <AnimalEditModal open={modal === "editar"} onClose={() => setModal(null)} animal={a} />
      <PesagemModal open={modal === "pesar"} onClose={() => setModal(null)} animalId={a.id} />
      <SanidadeModal open={modal === "sanidade"} onClose={() => setModal(null)} animalId={a.id} />
      <SanidadeModal open={!!editSan} onClose={() => setEditSan(null)} evento={editSan} />
      <ReproModal open={modal === "repro"} onClose={() => setModal(null)} animalId={a.id} />
      <MoverAnimaisModal open={modal === "mover"} onClose={() => setModal(null)} ids={[a.id]} />
      <MoverPastoModal open={modal === "modulo"} onClose={() => setModal(null)} ids={[a.id]} rotulo={a.brinco} />
      <SaidaModal open={modal === "saida"} onClose={() => setModal(null)} ids={[a.id]} rotulo={a.brinco} />
      <SaidaModal open={modal === "baixa"} onClose={() => setModal(null)} ids={[a.id]} rotulo={a.brinco} soBaixa tipoInicial="morte" />
      <CastracaoModal open={modal === "castrar"} onClose={() => setModal(null)} animalId={a.id} />
      <TransferirAnimaisModal open={modal === "fazenda"} onClose={() => setModal(null)} ids={[a.id]} rotulo={a.brinco} />
    </div>
  );
}
