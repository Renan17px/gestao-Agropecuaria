import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, HeartPulse, Pencil, Scale, Syringe, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useFarmMutation, useFarmQuery, useLots, useSettings, DEFAULT_SETTINGS, type HealthEvent, type ReproEvent, type Weighing } from "@/lib/db";
import { addDays, diasEntre, fmtData, fmtKg, hoje, relativo } from "@/lib/format";
import { REPRO_LABEL, SANIDADE_LABEL } from "@/lib/pecuaria";
import { Badge, EmptyState, ErrorNote, Loading, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { PesagemModal, ReproModal, SanidadeModal } from "@/forms/manejo";

type Aba = "agenda" | "pesagens" | "sanidade" | "reproducao";
interface AnimalMin { id: string; brinco: string }

export function Manejo() {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const lots = useLots(false);
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const [aba, setAba] = useState<Aba>("agenda");
  const [modal, setModal] = useState<null | "pesagem" | "sanidade" | "repro">(null);
  const [editando, setEditando] = useState<HealthEvent | null>(null);

  const q = useFarmQuery<{ w: Weighing[]; h: HealthEvent[]; r: ReproEvent[]; animais: AnimalMin[] }>("manejo", async (f) => {
    const desde = addDays(hoje(), -365);
    const [w, h, r, a] = await Promise.all([
      supabase.from("weighings").select("*").eq("farm_id", f).gte("data", desde).order("data", { ascending: false }).order("created_at", { ascending: false }).limit(2000),
      supabase.from("health_events").select("*").eq("farm_id", f).or(`data.gte.${desde},proxima_dose.gte.${hoje()}`).order("data", { ascending: false }).limit(2000),
      supabase.from("repro_events").select("*").eq("farm_id", f).gte("data", addDays(hoje(), -730)).order("data", { ascending: false }).limit(5000),
      supabase.from("animals").select("id, brinco").eq("farm_id", f).limit(20000),
    ]);
    const error = w.error || h.error || r.error || a.error;
    if (error) return { data: null, error };
    return { data: { w: w.data as Weighing[], h: h.data as HealthEvent[], r: r.data as ReproEvent[], animais: a.data as AnimalMin[] }, error: null };
  });

  const apagar = useFarmMutation(async ({ tabela, id }: { tabela: "weighings" | "health_events" | "repro_events"; id: string }) => {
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

  const del = (tabela: "weighings" | "health_events" | "repro_events", id: string) =>
    gestor && (
      <button className="text-stone-400 hover:text-red-700" aria-label="Apagar registro" onClick={() => confirmar("Apagar este registro?") && apagar.mutate({ tabela, id })}>
        <Trash2 className="h-4 w-4" />
      </button>
    );

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Manejo"
        description="Pesagens, vacinas, tratamentos e reprodução. Lance para um animal ou para o lote inteiro."
        actions={
          <>
            <button className="btn-primary" onClick={() => setModal("pesagem")}><Scale className="h-4 w-4" /> Pesagem</button>
            <button className="btn-secondary" onClick={() => setModal("sanidade")}><Syringe className="h-4 w-4" /> Sanidade</button>
            <button className="btn-secondary" onClick={() => setModal("repro")}><HeartPulse className="h-4 w-4" /> Reprodução</button>
          </>
        }
      />
      <Tabs
        value={aba}
        onChange={setAba}
        tabs={[
          { id: "agenda", label: "Agenda", count: agenda.doses.length + agenda.partos.length },
          { id: "pesagens", label: "Pesagens" },
          { id: "sanidade", label: "Sanidade" },
          { id: "reproducao", label: "Reprodução" },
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
                <td>{fmtData(w.data)}</td>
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
                  <td>{fmtData(h.data)}</td>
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
                  <td>{fmtData(r.data)}</td>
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
    </div>
  );
}
