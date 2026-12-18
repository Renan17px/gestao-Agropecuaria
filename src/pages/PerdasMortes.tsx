// Perdas e mortes: animais que saíram do rebanho por morte ou por sumiço/roubo.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CircleOff, Download, RotateCcw } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useFarmMutation, useFarmQuery, useLots, useSettings, DEFAULT_SETTINGS, type Animal, type Movement } from "@/lib/db";
import { addDays, diasEntre, fmtBRL, fmtData, fmtKg, hoje, idade } from "@/lib/format";
import { CATEGORIA_LABEL, SEXO_LABEL, arrobas, causaLabel, type TipoBaixa } from "@/lib/pecuaria";
import { baixarCsv } from "@/lib/csv";
import { Badge, Bars, EmptyState, ErrorNote, Loading, PageHeader, Panel, Stat, Table, confirmar } from "@/components/ui";
import { BaixaModal } from "@/forms/manejo";
import { buscarTudo } from "@/lib/buscarTudo";
import { QuemFez } from "@/components/QuemFez";

type AnimalBaixa = Pick<Animal, "brinco" | "sexo" | "categoria" | "nascimento" | "data_entrada" | "status">;
type Linha = Movement & { animals: AnimalBaixa | null };

const PERIODOS = [
  { dias: 90, label: "Últimos 90 dias" },
  { dias: 365, label: "Últimos 12 meses" },
  { dias: 730, label: "Últimos 2 anos" },
  { dias: 3650, label: "Tudo" },
];

export function PerdasMortes() {
  const { current } = useFarm();
  const pode = usePode();
  const gestor = canManageMembers(current?.role) && pode.editar("rebanho");
  const lots = useLots(false);
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const [dias, setDias] = useState(365);
  const [tipo, setTipo] = useState<"" | TipoBaixa>("");
  const [lote, setLote] = useState("");
  const [busca, setBusca] = useState("");
  const [modal, setModal] = useState(false);

  const q = useFarmQuery<Linha[]>("perdas-mortes", (f) =>
    buscarTudo("Perdas e mortes", () => supabase
      .from("movements")
      .select("*, animals(brinco, sexo, categoria, nascimento, data_entrada, status)")
      .eq("farm_id", f)
      .in("tipo", ["morte", "perda"])
      .gte("data", addDays(hoje(), -dias))
      .order("data", { ascending: false })
      .order("created_at", { ascending: false }), { teto: 5000 }),
  [dias]);

  const desfazer = useFarmMutation(async (id: string) => {
    await run(supabase.rpc("undo_loss", { p_movement_id: id }));
  });

  const lotMap = byId(lots.data);
  const loteDe = (m: Movement) => m.lot_origem_id ?? m.lot_id;

  const rows = useMemo(() => {
    const b = busca.trim().toUpperCase();
    return (q.data ?? []).filter(
      (m) => (!tipo || m.tipo === tipo) && (!lote || loteDe(m) === lote) && (!b || (m.animals?.brinco ?? "").toUpperCase().includes(b)),
    );
  }, [q.data, tipo, lote, busca]);

  const resumo = useMemo(() => {
    const soma = (t: TipoBaixa) => rows.filter((m) => m.tipo === t).reduce((s, m) => s + m.quantidade, 0);
    const porCausa = new Map<string, number>();
    for (const m of rows) {
      const k = causaLabel(m.tipo, m.causa);
      porCausa.set(k, (porCausa.get(k) ?? 0) + m.quantidade);
    }
    const kg = rows.reduce((s, m) => s + Number(m.peso_total_kg ?? 0), 0);
    return {
      mortes: soma("morte"),
      perdas: soma("perda"),
      kg,
      causas: [...porCausa.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
    };
  }, [rows]);
  const prejuizo = resumo.kg > 0 && cfg.preco_arroba ? (arrobas(resumo.kg, cfg.rendimento_carcaca_pct) ?? 0) * Number(cfg.preco_arroba) : null;

  const lotesComBaixa = useMemo(() => {
    const ids = new Set((q.data ?? []).map(loteDe).filter((x): x is string => !!x));
    return (lots.data ?? []).filter((l) => ids.has(l.id));
  }, [q.data, lots.data]);

  function exportar() {
    baixarCsv(
      "perdas-e-mortes",
      ["Data", "Tipo", "Brinco", "Cabeças", "Lote", "Sexo", "Categoria", "Peso (kg)", "Dias na fazenda", "Causa", "Detalhes"],
      rows.map((m) => [
        fmtData(m.data),
        m.tipo === "morte" ? "Morte" : "Perda",
        m.animals?.brinco ?? "sem brinco",
        m.quantidade,
        loteDe(m) ? lotMap.get(loteDe(m)!)?.nome ?? "" : "",
        m.animals ? SEXO_LABEL[m.animals.sexo] : "",
        m.animals ? CATEGORIA_LABEL[m.animals.categoria] : "",
        m.peso_total_kg,
        m.animals ? diasEntre(m.animals.data_entrada, m.data) : "",
        causaLabel(m.tipo, m.causa),
        m.motivo ?? "",
      ]),
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Perdas e mortes"
        description="Animais que saíram do rebanho por morte, sumiço ou roubo, com a causa e a data."
        actions={
          <>
            <button className="btn-secondary livre" onClick={exportar} disabled={!rows.length}><Download className="h-4 w-4" /> Exportar</button>
            <button className="btn-danger" onClick={() => setModal(true)}><CircleOff className="h-4 w-4" /> Dar baixa</button>
          </>
        }
      />

      <div className="mb-5 grid gap-5 lg:grid-cols-[1fr_1fr]">
        <Panel>
          <div className="grid grid-cols-2 gap-5">
            <Stat label="Mortes" value={resumo.mortes.toLocaleString("pt-BR")} sub="cabeças no período" tone={resumo.mortes ? "perigo" : undefined} />
            <Stat label="Perdas" value={resumo.perdas.toLocaleString("pt-BR")} sub="sumiço, roubo ou fuga" tone={resumo.perdas ? "perigo" : undefined} />
            <Stat label="Peso perdido" value={resumo.kg ? fmtKg(resumo.kg, 0) : "—"} sub={resumo.kg ? `${(arrobas(resumo.kg, cfg.rendimento_carcaca_pct) ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} @ estimadas` : "informe o peso na baixa"} />
            <Stat label="Prejuízo estimado" value={prejuizo !== null ? fmtBRL(prejuizo) : "—"} sub={cfg.preco_arroba ? "pelo preço da @ em Configurações" : "defina o preço da @ em Configurações"} tone="ouro" />
          </div>
        </Panel>
        <Panel title="Principais causas">
          {resumo.causas.length ? (
            <Bars rows={resumo.causas.map(([label, value]) => ({ label, value, tone: "carvao" as const }))} format={(n) => `${n} cab.`} />
          ) : (
            <p className="text-sm text-stone-500">Nenhuma baixa no período.</p>
          )}
        </Panel>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input w-full sm:w-56" placeholder="Buscar pelo brinco" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar pelo brinco" />
        <select className="input w-auto" value={dias} onChange={(e) => setDias(Number(e.target.value))} aria-label="Período">
          {PERIODOS.map((p) => <option key={p.dias} value={p.dias}>{p.label}</option>)}
        </select>
        <select className="input w-auto" value={tipo} onChange={(e) => setTipo(e.target.value as TipoBaixa | "")} aria-label="Tipo">
          <option value="">Mortes e perdas</option>
          <option value="morte">Só mortes</option>
          <option value="perda">Só perdas</option>
        </select>
        <select className="input w-auto" value={lote} onChange={(e) => setLote(e.target.value)} aria-label="Lote">
          <option value="">Todos os lotes</option>
          {lotesComBaixa.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select>
      </div>

      <ErrorNote error={q.error || desfazer.error} />
      <Panel flush>
        {q.isLoading ? (
          <Loading />
        ) : (
          <Table
            head={
              <tr>
                <th>Data</th>
                <th>Animal</th>
                <th className="hidden sm:table-cell">Lote</th>
                <th className="hidden md:table-cell">Sexo e idade</th>
                <th className="num hidden sm:table-cell">Peso</th>
                <th className="num hidden lg:table-cell">Dias na fazenda</th>
                <th>Causa</th>
                <th className="w-10" />
              </tr>
            }
            empty={rows.length === 0 && <EmptyState icon={<CircleOff className="h-8 w-8" />} title="Nenhuma perda ou morte no período" text="Quando um animal morrer ou sumir, dê baixa aqui ou na ficha dele. Ele sai do rebanho ativo e o histórico fica guardado." />}
          >
            {rows.map((m) => {
              const a = m.animals;
              const lid = loteDe(m);
              return (
                <tr key={m.id}>
                  <td className="whitespace-nowrap">{fmtData(m.data)}<QuemFez row={m} /></td>
                  <td>
                    <span className="flex items-center gap-2">
                      {m.animal_id ? (
                        <Link to={`/animais/${m.animal_id}`} className="numero-sm underline decoration-stone-300 underline-offset-2 hover:decoration-stone-700">{a?.brinco ?? "animal"}</Link>
                      ) : (
                        <span>{m.quantidade} {m.quantidade === 1 ? "cabeça" : "cabeças"} sem brinco</span>
                      )}
                      <Badge tone={m.tipo === "morte" ? "perigo" : "alerta"}>{m.tipo === "morte" ? "Morte" : "Perda"}</Badge>
                    </span>
                  </td>
                  <td className="hidden sm:table-cell">{lid ? <Link to={`/lotes/${lid}`} className="hover:underline">{lotMap.get(lid)?.nome ?? "—"}</Link> : "—"}</td>
                  <td className="hidden text-stone-600 md:table-cell">{a ? `${CATEGORIA_LABEL[a.categoria]}${a.nascimento ? `, ${idade(a.nascimento, m.data)}` : ""}` : "—"}</td>
                  <td className="num hidden sm:table-cell">{fmtKg(m.peso_total_kg, 0)}</td>
                  <td className="num hidden lg:table-cell">{a ? diasEntre(a.data_entrada, m.data).toLocaleString("pt-BR") : "—"}</td>
                  <td>
                    {causaLabel(m.tipo, m.causa)}
                    {m.motivo && <span className="block text-xs text-stone-500">{m.motivo}</span>}
                  </td>
                  <td>
                    {gestor && (
                      <button
                        className="text-stone-400 hover:text-stone-800"
                        title={m.tipo === "perda" ? "O animal apareceu: volta ao rebanho" : "Desfazer a baixa lançada por engano"}
                        aria-label="Desfazer baixa"
                        disabled={desfazer.isPending}
                        onClick={() =>
                          confirmar(
                            m.tipo === "perda"
                              ? `${a ? `O animal ${a.brinco}` : "As cabeças"} apareceu? Volta para o rebanho no lote${a ? " e Pasto" : ""} em que estava.`
                              : `Desfazer esta baixa por morte? Use só se foi lançada por engano. ${a ? `O animal ${a.brinco}` : "As cabeças"} volta para o rebanho.`,
                          ) && desfazer.mutate(m.id)
                        }
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
      {!gestor && <p className="mt-3 text-xs text-stone-500">Só o dono ou o gerente desfaz uma baixa.</p>}

      <BaixaModal open={modal} onClose={() => setModal(false)} />
    </div>
  );
}
