import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRightLeft, CalendarClock, FlaskConical, HeartPulse, Pencil, Plus, Scale, Scissors, Syringe, Trash2, Wheat } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useActiveAnimals, useFarmMutation, useFarmQuery, useLots, useSemen, useSettings, DEFAULT_SETTINGS, type Castration, type HealthEvent, type Movement, type ReproEvent, type Semen, type SemenMove, type Weighing } from "@/lib/db";
import { addDays, diasEntre, fmtBRL, fmtData, fmtKg, hoje, relativo } from "@/lib/format";
import { METODO_CASTRACAO_LABEL, MOV_SEMEN_LABEL, REPRO_LABEL, SANIDADE_LABEL } from "@/lib/pecuaria";
import { Badge, EmptyState, ErrorNote, Loading, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { CastracaoModal, PesagemModal, ReproModal, SanidadeModal, SemenModal, SemenMovModal, TrocaLoteModal } from "@/forms/manejo";
import { ListaTrato, TratoModal } from "@/pages/Nutricao";
import { buscarTudo } from "@/lib/buscarTudo";
import { QuemFez } from "@/components/QuemFez";

const ABAS = ["agenda", "pesagens", "sanidade", "nutricional", "castracao", "reproducao", "troca-lote", "semen"] as const;
type Aba = (typeof ABAS)[number];
type ModalManejo = null | "pesagem" | "sanidade" | "repro" | "trato" | "castracao" | "troca" | "semen";
interface AnimalMin { id: string; brinco: string }

export function Manejo() {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const lots = useLots(false);
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const [params, setParams] = useSearchParams();
  const abaUrl = params.get("aba") as Aba | null;
  const aba: Aba = abaUrl && (ABAS as readonly string[]).includes(abaUrl) ? abaUrl : "agenda";
  const setAba = (a: Aba) => setParams(a === "agenda" ? {} : { aba: a }, { replace: true });
  const [modal, setModal] = useState<ModalManejo>(null);
  const [editando, setEditando] = useState<HealthEvent | null>(null);
  const [semenEdit, setSemenEdit] = useState<Semen | null>(null);
  const [semenMov, setSemenMov] = useState<(Semen & { saldo: number }) | null>(null);
  const ativos = useActiveAnimals();
  const semen = useSemen();

  const q = useFarmQuery<{ w: Weighing[]; h: HealthEvent[]; r: ReproEvent[]; animais: AnimalMin[]; c: Castration[]; t: Movement[]; sm: SemenMove[] }>("manejo", async (f) => {
    const desde = addDays(hoje(), -365);
    const [w, h, r, a, c, t, sm] = await Promise.all([
      buscarTudo("Pesagens", () => supabase.from("weighings").select("*").eq("farm_id", f).gte("data", desde).order("data", { ascending: false }).order("created_at", { ascending: false }), { teto: 2000 }),
      buscarTudo("Sanidade", () => supabase.from("health_events").select("*").eq("farm_id", f).or(`data.gte.${desde},proxima_dose.gte.${hoje()}`).order("data", { ascending: false }), { teto: 2000 }),
      buscarTudo("Reprodução", () => supabase.from("repro_events").select("*").eq("farm_id", f).gte("data", addDays(hoje(), -730)).order("data", { ascending: false }), { teto: 5000 }),
      buscarTudo("Animais", () => supabase.from("animals").select("id, brinco").eq("farm_id", f), { teto: 20_000 }),
      buscarTudo("Castrações", () => supabase.from("castrations").select("*").eq("farm_id", f).order("data", { ascending: false }), { teto: 5000 }),
      buscarTudo("Trocas de lote", () => supabase.from("movements").select("*").eq("farm_id", f).eq("tipo", "troca_lote").gte("data", desde).order("data", { ascending: false }).order("created_at", { ascending: false }), { teto: 5000 }),
      buscarTudo("Movimentações de sêmen", () => supabase.from("semen_moves").select("*").eq("farm_id", f).gte("data", desde).order("data", { ascending: false }).order("created_at", { ascending: false }), { teto: 2000 }),
    ]);
    const error = w.error || h.error || r.error || a.error || c.error || t.error || sm.error;
    if (error) return { data: null, error };
    return {
      data: { w: w.data as Weighing[], h: h.data as HealthEvent[], r: r.data as ReproEvent[], animais: a.data as AnimalMin[], c: c.data as Castration[], t: t.data as Movement[], sm: sm.data as SemenMove[] },
      error: null,
    };
  });

  type Tabela = "weighings" | "health_events" | "repro_events" | "castrations" | "semen" | "semen_moves";
  const apagar = useFarmMutation(async ({ tabela, id }: { tabela: Tabela; id: string }) => {
    await run(supabase.from(tabela).delete().eq("id", id).select("id").single());
  });

  const animal = byId(q.data?.animais);
  const lotMap = byId(lots.data);
  const alvo = (x: { animal_id: string | null; lot_id?: string | null }) =>
    x.animal_id ? (
      <Link className="numero-sm underline decoration-stone-300 underline-offset-2 hover:decoration-stone-700" to={`/animais/${x.animal_id}`}>{animal.get(x.animal_id)?.brinco ?? "animal"}</Link>
    ) : x.lot_id ? (
      <Link className="underline decoration-stone-300 underline-offset-2 hover:decoration-stone-700" to={`/lotes/${x.lot_id}`}>lote {lotMap.get(x.lot_id)?.nome ?? ""}</Link>
    ) : "—";

  // Agenda: doses que vencem e partos previstos.
  const agenda = useMemo(() => {
    if (!q.data) return { doses: [], partos: [] };
    const limite = addDays(hoje(), cfg.dias_alerta_sanidade);
    // Só a dose mais recente de cada produto por animal/lote conta (a anterior já foi "cumprida").
    const ultima = new Map<string, HealthEvent>();
    for (const h of q.data.h) {
      const k = `${h.animal_id ?? h.lot_id}|${h.produto.trim().toLowerCase()}`;
      const atual = ultima.get(k);
      if (!atual || h.data > atual.data) ultima.set(k, h);
    }
    const doses = [...ultima.values()]
      .filter((h) => h.proxima_dose && h.proxima_dose <= limite && h.proxima_dose >= addDays(hoje(), -60))
      .sort((a, b) => a.proxima_dose!.localeCompare(b.proxima_dose!));
    // Parto previsto: último evento da fêmea é diagnóstico prenhe ou cobertura com previsão.
    const ultimoRepro = new Map<string, ReproEvent>();
    for (const r of q.data.r) if (!ultimoRepro.has(r.animal_id)) ultimoRepro.set(r.animal_id, r);
    const partos = [...ultimoRepro.values()]
      .filter((r) => r.previsao_parto && (r.tipo !== "diagnostico" || r.resultado === "prenhe") && r.previsao_parto <= addDays(hoje(), 60))
      .sort((a, b) => a.previsao_parto!.localeCompare(b.previsao_parto!));
    return { doses, partos };
  }, [q.data, cfg.dias_alerta_sanidade]);

  // Indicadores de reprodução (últimos 12 meses)
  const repro = useMemo(() => {
    const r = (q.data?.r ?? []).filter((x) => x.data >= addDays(hoje(), -365));
    const diag = r.filter((x) => x.tipo === "diagnostico");
    const prenhes = diag.filter((x) => x.resultado === "prenhe").length;
    return {
      diagnosticos: diag.length,
      taxaPrenhez: diag.length ? (prenhes / diag.length) * 100 : null,
      partos: r.filter((x) => x.tipo === "parto").length,
      desmamas: r.filter((x) => x.tipo === "desmama").length,
    };
  }, [q.data]);

  const del = (tabela: Tabela, id: string, pergunta = "Apagar este registro?") =>
    gestor && (
      <button className="text-stone-400 hover:text-red-700" aria-label="Apagar registro" onClick={() => confirmar(pergunta) && apagar.mutate({ tabela, id })}>
        <Trash2 className="h-4 w-4" />
      </button>
    );

  const castr = useMemo(() => {
    const machos = (ativos.data ?? []).filter((a) => a.sexo === "M");
    return {
      inteiros: machos.filter((a) => !a.castrado).length,
      castrados: machos.filter((a) => a.castrado).length,
      ano: (q.data?.c ?? []).filter((c) => c.data >= addDays(hoje(), -365)).length,
    };
  }, [ativos.data, q.data]);
  const semenMap = byId(semen.data);
  const usoFemea = useMemo(() => new Map((q.data?.r ?? []).map((r) => [r.id, r.animal_id])), [q.data]);

  const botao = (m: Exclude<ModalManejo, null>, icone: React.ReactNode, texto: string, primario = false) => (
    <button key={m} className={primario ? "btn-primary" : "btn-secondary"} onClick={() => { if (m === "semen") setSemenEdit(null); setModal(m); }}>{icone} {texto}</button>
  );
  const acoes =
    aba === "nutricional" ? botao("trato", <Wheat className="h-4 w-4" />, "Registrar trato", true)
    : aba === "castracao" ? botao("castracao", <Scissors className="h-4 w-4" />, "Registrar castração", true)
    : aba === "troca-lote" ? botao("troca", <ArrowRightLeft className="h-4 w-4" />, "Trocar de lote", true)
    : aba === "semen" ? botao("semen", <Plus className="h-4 w-4" />, "Cadastrar sêmen", true)
    : aba === "pesagens" ? botao("pesagem", <Scale className="h-4 w-4" />, "Pesagem", true)
    : aba === "sanidade" ? botao("sanidade", <Syringe className="h-4 w-4" />, "Sanidade", true)
    : aba === "reproducao" ? botao("repro", <HeartPulse className="h-4 w-4" />, "Reprodução", true)
    : (
      <>
        {botao("pesagem", <Scale className="h-4 w-4" />, "Pesagem", true)}
        {botao("sanidade", <Syringe className="h-4 w-4" />, "Sanidade")}
        {botao("repro", <HeartPulse className="h-4 w-4" />, "Reprodução")}
      </>
    );

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Manejo"
        description="Pesagem, sanidade, trato, castração, reprodução, troca de lote e sêmen. Lance para um animal ou para vários de uma vez."
        actions={acoes}
      />
      <Tabs
        value={aba}
        onChange={setAba}
        tabs={[
          { id: "agenda", label: "Agenda", count: agenda.doses.length + agenda.partos.length },
          { id: "pesagens", label: "Pesagem" },
          { id: "sanidade", label: "Sanitário" },
          { id: "nutricional", label: "Nutricional" },
          { id: "castracao", label: "Castração" },
          { id: "reproducao", label: "Reprodutivo" },
          { id: "troca-lote", label: "Troca de lote" },
          { id: "semen", label: "Controle de sêmen" },
        ]}
      />
      <ErrorNote error={q.error || apagar.error} />
      {q.isLoading ? (
        <Loading />
      ) : aba === "agenda" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title={`Doses nos próximos ${cfg.dias_alerta_sanidade} dias`} flush>
            {agenda.doses.length === 0 ? (
              <EmptyState icon={<CalendarClock className="h-8 w-8" />} title="Nada vencendo" text="Quando você lançar uma vacina ou vermífugo com próxima dose, ela aparece aqui perto da data." />
            ) : (
              <ul className="divide-y divide-stone-100">
                {agenda.doses.map((h) => {
                  const d = diasEntre(hoje(), h.proxima_dose!);
                  return (
                    <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">{h.produto} <span className="font-normal text-stone-500">· {SANIDADE_LABEL[h.tipo]}</span></p>
                        <p className="text-stone-500">{alvo(h)} · última em {fmtData(h.data)}</p>
                      </div>
                      <Badge tone={d < 0 ? "perigo" : d <= 3 ? "alerta" : "neutro"}>{d < 0 ? `atrasada ${-d} dias` : relativo(h.proxima_dose!)}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <Panel title="Partos previstos (60 dias)" flush>
            {agenda.partos.length === 0 ? (
              <EmptyState icon={<HeartPulse className="h-8 w-8" />} title="Nenhum parto previsto" text="Coberturas, inseminações e diagnósticos de prenhez com previsão aparecem aqui." />
            ) : (
              <ul className="divide-y divide-stone-100">
                {agenda.partos.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <p>{alvo({ animal_id: r.animal_id })} <span className="text-stone-500">· {REPRO_LABEL[r.tipo].toLowerCase()} em {fmtData(r.data)}</span></p>
                    <Badge tone="ouro">{fmtData(r.previsao_parto)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      ) : aba === "pesagens" ? (
        <Panel flush>
          <Table head={<tr><th>Data</th><th>Animal ou lote</th><th className="num">Peso</th><th className="num">Animais</th><th className="w-10" /></tr>} empty={q.data!.w.length === 0 && <EmptyState title="Nenhuma pesagem nos últimos 12 meses" />}>
            {q.data!.w.map((w) => (
              <tr key={w.id}>
                <td>{fmtData(w.data)}<QuemFez row={w} /></td>
                <td>{alvo(w)}</td>
                <td className="num numero-sm">{fmtKg(Number(w.peso_kg))}{w.lot_id && <span className="text-xs text-stone-500"> média</span>}</td>
                <td className="num">{w.n_animais}</td>
                <td>{del("weighings", w.id)}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : aba === "sanidade" ? (
        <Panel flush>
          <Table head={<tr><th>Data</th><th>Tipo</th><th>Produto</th><th>Animal ou lote</th><th className="num">Animais</th><th className="hidden md:table-cell">Carência até</th><th className="w-16" /></tr>} empty={q.data!.h.length === 0 && <EmptyState title="Nenhum registro de sanidade" />}>
            {q.data!.h.map((h) => {
              const car = h.carencia_dias ? addDays(h.data, h.carencia_dias) : null;
              return (
                <tr key={h.id}>
                  <td>{fmtData(h.data)}<QuemFez row={h} /></td>
                  <td>{SANIDADE_LABEL[h.tipo]}</td>
                  <td>{h.produto}{h.dose && <span className="text-stone-500"> · {h.dose}</span>}</td>
                  <td>{alvo(h)}</td>
                  <td className="num">{h.n_animais}</td>
                  <td className="hidden md:table-cell">{car ? <span className={car >= hoje() ? "font-medium text-amber-800" : "text-stone-500"}>{fmtData(car)}</span> : "—"}</td>
                  <td>
                    <span className="flex items-center justify-end gap-2">
                      <button className="text-stone-400 hover:text-stone-800" aria-label="Editar aplicação" onClick={() => setEditando(h)}>
                        <Pencil className="h-4 w-4" />
                      </button>
                      {del("health_events", h.id)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </Table>
        </Panel>
      ) : aba === "nutricional" ? (
        <ListaTrato onNovo={() => setModal("trato")} />
      ) : aba === "castracao" ? (
        <div className="space-y-5">
          <Panel>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
              <Stat label="Machos inteiros" value={castr.inteiros} sub="no rebanho hoje" tone="ouro" />
              <Stat label="Machos castrados" value={castr.castrados} sub="no rebanho hoje" tone="pasto" />
              <Stat label="Castrações" value={castr.ano} sub="últimos 12 meses" />
            </div>
          </Panel>
          <Panel flush>
            <Table
              head={<tr><th>Data</th><th>Animal</th><th>Método</th><th className="hidden sm:table-cell">Responsável</th><th className="hidden md:table-cell">Observação</th><th className="w-10" /></tr>}
              empty={q.data!.c.length === 0 && <EmptyState icon={<Scissors className="h-8 w-8" />} title="Nenhuma castração registrada" action={<button className="btn-primary" onClick={() => setModal("castracao")}>Registrar castração</button>} />}
            >
              {q.data!.c.map((c) => (
                <tr key={c.id}>
                  <td>{fmtData(c.data)}<QuemFez row={c} /></td>
                  <td>{alvo({ animal_id: c.animal_id })}</td>
                  <td>{METODO_CASTRACAO_LABEL[c.metodo]}</td>
                  <td className="hidden sm:table-cell">{c.responsavel ?? "—"}</td>
                  <td className="hidden text-stone-600 md:table-cell">{c.observacao ?? ""}</td>
                  <td>{del("castrations", c.id, "Apagar esta castração? O animal volta a constar como inteiro (e touro, se era touro).")}</td>
                </tr>
              ))}
            </Table>
          </Panel>
        </div>
      ) : aba === "troca-lote" ? (
        <Panel flush>
          <Table
            head={<tr><th>Data</th><th>Animal</th><th>De</th><th>Para</th></tr>}
            empty={q.data!.t.length === 0 && <EmptyState icon={<ArrowRightLeft className="h-8 w-8" />} title="Nenhuma troca de lote nos últimos 12 meses" action={<button className="btn-primary" onClick={() => setModal("troca")}>Trocar animais de lote</button>} />}
          >
            {q.data!.t.map((m) => (
              <tr key={m.id}>
                <td>{fmtData(m.data)}<QuemFez row={m} /></td>
                <td>{m.animal_id ? alvo({ animal_id: m.animal_id }) : `${m.quantidade} cab.`}</td>
                <td className="text-stone-600">{m.lot_origem_id ? lotMap.get(m.lot_origem_id)?.nome ?? "?" : "sem lote"}</td>
                <td>{m.lot_id ? lotMap.get(m.lot_id)?.nome ?? "?" : "sem lote"}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      ) : aba === "semen" ? (
        <div className="space-y-5">
          <Panel>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
              <Stat label="Doses no botijão" value={(semen.data ?? []).reduce((s, x) => s + x.saldo, 0)} sub={`${(semen.data ?? []).filter((x) => x.saldo > 0).length} touros com doses`} tone="pasto" />
              <Stat label="Inseminações" value={q.data!.sm.filter((m) => m.tipo === "uso").length} sub="últimos 12 meses" />
              <Stat label="Descartes" value={q.data!.sm.filter((m) => m.tipo === "descarte").reduce((s, m) => s + m.doses, 0)} sub="doses em 12 meses" />
              <Stat label="Valor em estoque" value={fmtBRL((semen.data ?? []).reduce((s, x) => s + x.saldo * Number(x.valor_dose ?? 0), 0))} sub="pelo valor por dose" tone="ouro" />
            </div>
          </Panel>
          <ErrorNote error={semen.error} />
          <Panel flush title="Sêmen por touro">
            <Table
              head={<tr><th>Touro</th><th className="hidden sm:table-cell">Botijão / caneca</th><th className="num">Doses</th><th className="num hidden sm:table-cell">Usadas</th><th className="hidden md:table-cell">Último uso</th><th className="w-44" /></tr>}
              empty={!semen.data?.length && <EmptyState icon={<FlaskConical className="h-8 w-8" />} title="Nenhum sêmen cadastrado" text="Cadastre o touro e as doses que chegaram. Cada inseminação com ele gasta uma dose." action={<button className="btn-primary" onClick={() => { setSemenEdit(null); setModal("semen"); }}>Cadastrar sêmen</button>} />}
            >
              {semen.data?.map((x) => (
                <tr key={x.id}>
                  <td>
                    <span className="font-medium">{x.touro}</span>
                    <span className="block text-xs text-stone-500">{[x.raca, x.registro, x.partida && `partida ${x.partida}`].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td className="hidden sm:table-cell">{[x.botijao, x.caneca].filter(Boolean).join(" / ") || "—"}</td>
                  <td className="num"><Badge tone={x.saldo === 0 ? "perigo" : x.saldo <= 3 ? "alerta" : "pasto"}>{x.saldo}</Badge></td>
                  <td className="num hidden sm:table-cell">{x.usadas}</td>
                  <td className="hidden md:table-cell">{fmtData(x.ultimo_uso)}</td>
                  <td>
                    <span className="flex items-center justify-end gap-3">
                      <button className="btn-secondary btn-sm" onClick={() => setSemenMov(x)}>Doses</button>
                      <button className="text-stone-400 hover:text-stone-800" aria-label="Editar sêmen" onClick={() => { setSemenEdit(x); setModal("semen"); }}><Pencil className="h-4 w-4" /></button>
                      {del("semen", x.id, `Apagar o sêmen de ${x.touro} e o histórico de doses? As inseminações continuam, sem o vínculo.`)}
                    </span>
                  </td>
                </tr>
              ))}
            </Table>
          </Panel>
          {q.data!.sm.length > 0 && (
            <Panel flush title="Movimentação das doses (12 meses)">
              <Table head={<tr><th>Data</th><th>Touro</th><th>Movimento</th><th className="num">Doses</th><th className="hidden md:table-cell">Detalhe</th><th className="w-10" /></tr>}>
                {q.data!.sm.map((m) => (
                  <tr key={m.id}>
                    <td>{fmtData(m.data)}<QuemFez row={m} /></td>
                    <td>{semenMap.get(m.semen_id)?.touro ?? "—"}</td>
                    <td>{MOV_SEMEN_LABEL[m.tipo]}</td>
                    <td className="num">{m.tipo === "uso" || m.tipo === "descarte" ? `−${m.doses}` : `+${m.doses}`}</td>
                    <td className="hidden text-stone-600 md:table-cell">{m.tipo === "uso" ? (usoFemea.get(m.repro_event_id ?? "") ? alvo({ animal_id: usoFemea.get(m.repro_event_id!)! }) : "") : [m.valor_total != null && fmtBRL(Number(m.valor_total)), m.observacao].filter(Boolean).join(" · ")}</td>
                    <td>{m.tipo !== "uso" && del("semen_moves", m.id)}</td>
                  </tr>
                ))}
              </Table>
            </Panel>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <Panel>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
              <Stat label="Taxa de prenhez" value={repro.taxaPrenhez !== null ? `${Math.round(repro.taxaPrenhez)}%` : "—"} sub={`${repro.diagnosticos} diagnósticos em 12 meses`} tone="pasto" />
              <Stat label="Partos" value={repro.partos} sub="últimos 12 meses" />
              <Stat label="Desmamas" value={repro.desmamas} sub="últimos 12 meses" />
              <Stat label="Partos previstos" value={agenda.partos.length} sub="próximos 60 dias" tone="ouro" />
            </div>
          </Panel>
          <Panel flush>
            <Table head={<tr><th>Data</th><th>Fêmea</th><th>Evento</th><th>Detalhe</th><th>Previsão de parto</th><th className="w-10" /></tr>} empty={q.data!.r.length === 0 && <EmptyState title="Nenhum evento reprodutivo" />}>
              {q.data!.r.map((r) => (
                <tr key={r.id}>
                  <td>{fmtData(r.data)}<QuemFez row={r} /></td>
                  <td>{alvo({ animal_id: r.animal_id })}</td>
                  <td>{REPRO_LABEL[r.tipo]}</td>
                  <td>{r.resultado ? <Badge tone={r.resultado === "prenhe" ? "pasto" : "neutro"}>{r.resultado === "prenhe" ? "Prenhe" : "Vazia"}</Badge> : r.bezerro_id ? <>cria {alvo({ animal_id: r.bezerro_id })}</> : r.touro ?? "—"}</td>
                  <td>{fmtData(r.previsao_parto)}</td>
                  <td>{del("repro_events", r.id)}</td>
                </tr>
              ))}
            </Table>
          </Panel>
        </div>
      )}

      <PesagemModal open={modal === "pesagem"} onClose={() => setModal(null)} />
      <SanidadeModal open={modal === "sanidade"} onClose={() => setModal(null)} />
      <SanidadeModal open={!!editando} onClose={() => setEditando(null)} evento={editando} />
      <ReproModal open={modal === "repro"} onClose={() => setModal(null)} />
      <TratoModal open={modal === "trato"} onClose={() => setModal(null)} />
      <CastracaoModal open={modal === "castracao"} onClose={() => setModal(null)} />
      <TrocaLoteModal open={modal === "troca"} onClose={() => setModal(null)} />
      <SemenModal open={modal === "semen"} onClose={() => setModal(null)} semen={semenEdit} />
      <SemenMovModal open={!!semenMov} onClose={() => setSemenMov(null)} semen={semenMov ? (semen.data?.find((x) => x.id === semenMov.id) ?? semenMov) : null} />
    </div>
  );
}
