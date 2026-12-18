import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Fence, LogOut, Pencil, Plus, Scale, Syringe, Wheat } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useDiets, useFarmMutation, useFarmQuery, useLots, usePaddocks, useSettings, DEFAULT_SETTINGS, type Animal, type Feeding, type HealthEvent, type Weighing } from "@/lib/db";
import { useLotFinance, useLotStats } from "@/lib/lotes";
import { BotaoOutraFazenda, TransferirLoteModal } from "@/forms/transferencia";
import { diasEntre, fmtBRL, fmtData, fmtKg, fmtNum, hoje, relativo } from "@/lib/format";
import { CATEGORIA_LABEL, SANIDADE_LABEL, SISTEMA_LABEL, arrobas, lotacao, projecaoAbate, resultadoLote, unidadesAnimais } from "@/lib/pecuaria";
import { Badge, EmptyState, ErrorNote, LineChart, Loading, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { EntradaAnimaisModal, MoverLoteModal, SaidaModal } from "@/forms/rebanho";
import { PesagemModal, SanidadeModal } from "@/forms/manejo";
import { TratoModal } from "@/pages/Nutricao";
import { AlternarPeso, useModoPeso } from "@/components/PesoLote";
import { LoteModal } from "./Lotes";
import { buscarTudo } from "@/lib/buscarTudo";
import { QuemFez } from "@/components/QuemFez";

export function LoteFicha() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const lots = useLots(false);
  const paddocks = usePaddocks();
  const diets = useDiets();
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const { stats } = useLotStats();
  const { fin, gestor: verFinanceiro } = useLotFinance();
  const { current } = useFarm();
  const pode = usePode();
  const gestor = canManageMembers(current?.role) && pode.editar("rebanho");
  const [aba, setAba] = useState<"animais" | "pesagens" | "sanidade" | "trato">("animais");
  const [modal, setModal] = useState<null | "editar" | "pasto" | "entrada" | "pesagem" | "sanidade" | "trato" | "saida" | "fazenda">(null);
  const [editSan, setEditSan] = useState<HealthEvent | null>(null);

  const q = useFarmQuery<{ animais: Animal[]; pesagens: Weighing[]; sanidade: HealthEvent[]; trato: Feeding[] }>("lote", async (f) => {
    const [a, w, h, t] = await Promise.all([
      buscarTudo<Animal>("Animais do lote", () => supabase.from("animals").select("*").eq("farm_id", f).eq("lot_id", id!).eq("status", "ativo").order("brinco"), { teto: 20_000 }),
      buscarTudo<Weighing>("Pesagens do lote", () => supabase.from("weighings").select("*").eq("farm_id", f).eq("lot_id", id!).order("data", { ascending: false })),
      buscarTudo<HealthEvent>("Sanidade do lote", () => supabase.from("health_events").select("*").eq("farm_id", f).eq("lot_id", id!).order("data", { ascending: false })),
      supabase.from("feedings").select("*").eq("farm_id", f).eq("lot_id", id!).order("data", { ascending: false }).limit(200),
    ]);
    const error = a.error || w.error || h.error || t.error;
    if (error) return { data: null, error };
    return { data: { animais: a.data as Animal[], pesagens: w.data as Weighing[], sanidade: h.data as HealthEvent[], trato: t.data as Feeding[] }, error: null };
  }, [id]);

  const encerrar = useFarmMutation(async () => {
    await run(supabase.from("lots").update({ ativo: false }).eq("id", id!));
    if (lot?.paddock_id) await run(supabase.rpc("move_lot", { p_lot_id: id!, p_paddock_id: null, p_data: hoje() }));
  }, () => nav("/lotes"));

  const [modoPeso, setModoPeso] = useModoPeso();
  const lot = lots.data?.find((l) => l.id === id);
  if (lots.isLoading || q.isLoading) return <Loading />;
  if (!lot) return <EmptyState title="Lote não encontrado" action={<Link to="/lotes" className="btn-secondary livre">Voltar para lotes</Link>} />;

  const s = stats.get(lot.id);
  const pad = lot.paddock_id ? paddocks.data?.find((p) => p.id === lot.paddock_id) : null;
  const diet = lot.diet_id ? diets.data?.find((d) => d.id === lot.diet_id) : null;
  const ua = unidadesAnimais(s?.pesoTotal ?? null, cfg.peso_ua_kg);
  const lotAtual = lotacao(ua, pad?.area_ha ?? null);
  const ult = s?.serie.at(-1) ?? null;
  const proj = projecaoAbate(ult, s?.gmd ?? null, lot.peso_alvo_kg);
  const diasPiquete = lot.paddock_desde ? Math.max(0, diasEntre(lot.paddock_desde, hoje())) : null;
  const f = fin.get(lot.id) ?? { despesas: 0, receitas: 0, trato: 0, tratoKg: 0 };
  const custos = f.despesas + f.trato;
  const arrobasLote = arrobas(s?.pesoTotal ?? null, cfg.rendimento_carcaca_pct);
  const res = resultadoLote(f.receitas, custos, s?.cabecas ?? 0, arrobasLote);
  const dietMap = byId(diets.data);
  const { animais = [], pesagens = [], sanidade = [], trato = [] } = q.data ?? {};

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        back={<Link to="/lotes" className="mb-2 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-stone-800"><ArrowLeft className="h-4 w-4" /> Lotes</Link>}
        title={<span className="flex flex-wrap items-center gap-3">{lot.nome}{!lot.ativo && <Badge>encerrado</Badge>}</span>}
        description={<>{[lot.categoria, SISTEMA_LABEL[lot.sistema], `formado em ${fmtData(lot.data_inicio)}`].filter(Boolean).join(" · ")}<QuemFez row={lot} prefixo="Cadastrado" /></>}
        actions={
          lot.ativo && (
            <>
              <button className="btn-primary" onClick={() => setModal("pesagem")}><Scale className="h-4 w-4" /> Pesagem</button>
              {pode.editar("manejo") && <button className="btn-secondary" onClick={() => setModal("sanidade")}><Syringe className="h-4 w-4" /> Sanidade</button>}
              {pode.editar("nutricao") && <button className="btn-secondary" onClick={() => setModal("trato")}><Wheat className="h-4 w-4" /> Trato</button>}
              <button className="btn-secondary" onClick={() => setModal("pasto")}><Fence className="h-4 w-4" /> Mudar de Pasto</button>
              <BotaoOutraFazenda onClick={() => setModal("fazenda")} />
              <button className="btn-ghost px-2.5" onClick={() => setModal("editar")} title="Editar lote"><Pencil className="h-4 w-4" /></button>
            </>
          )
        }
      />

      <div className="mb-5 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Panel>
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
            <Stat label="Cabeças" value={(s?.cabecas ?? 0).toLocaleString("pt-BR")} sub={s?.semBrinco ? `${s.identificados} com brinco, ${s.semBrinco} sem` : undefined} />
            <Stat
              label={<span className="flex items-center justify-between gap-2">{modoPeso === "total" ? "Peso total" : "Peso médio"}<AlternarPeso value={modoPeso} onChange={setModoPeso} /></span>}
              value={fmtKg(modoPeso === "total" ? s?.pesoTotal : s?.pesoMedio, 0)}
              sub={[
                modoPeso === "total"
                  ? arrobasLote ? `${fmtNum(arrobasLote, 1)} @` : null
                  : s?.pesoMedio ? `${fmtNum(arrobas(s.pesoMedio, cfg.rendimento_carcaca_pct), 1)} @ por cabeça` : null,
                s?.ultimaPesagem ? `pesado ${relativo(s.ultimaPesagem)}` : "sem pesagem",
              ].filter(Boolean).join(" · ")}
            />
            <Stat label="GMD do lote" value={s?.gmd !== null && s?.gmd !== undefined ? `${fmtNum(s.gmd, 3)} kg` : "—"} sub="por dia, últimas pesagens" tone={(s?.gmd ?? 0) < 0 ? "perigo" : "pasto"} />
            <Stat label="Pasto" value={pad?.nome ?? "—"} sub={pad ? `${diasPiquete ?? "?"} dias de ocupação${pad.area_ha ? ` · ${fmtNum(pad.area_ha, 1)} ha` : ""}` : "sem Pasto"} />
            <Stat label="Lotação" value={lotAtual !== null ? `${fmtNum(lotAtual, 2)} UA/ha` : "—"} sub={ua !== null ? `${fmtNum(ua, 1)} UA (1 UA = ${cfg.peso_ua_kg} kg)` : pad && !pad.area_ha ? "Pasto sem área" : undefined} />
            <Stat
              label="Saída prevista"
              value={proj ? fmtData(proj.data) : "—"}
              sub={lot.peso_alvo_kg ? (proj ? (proj.dias === 0 ? "peso-alvo atingido" : `em ${proj.dias} dias, alvo ${fmtKg(lot.peso_alvo_kg, 0)}`) : "precisa de GMD positivo") : "informe o peso-alvo"}
              tone="ouro"
            />
          </div>
        </Panel>
        {verFinanceiro ? (
          <Panel title="Resultado do lote" actions={<Link to="/financeiro?aba=lotes" className="text-xs text-stone-500 hover:text-stone-800">ver financeiro</Link>}>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-stone-500">Despesas lançadas</dt><dd className="numero-sm">{fmtBRL(f.despesas)}</dd></div>
              <div className="flex justify-between"><dt className="text-stone-500">Trato ({fmtNum(f.tratoKg, 0)} kg, estimado)</dt><dd className="numero-sm">{fmtBRL(f.trato)}</dd></div>
              <div className="flex justify-between"><dt className="text-stone-500">Receitas</dt><dd className="numero-sm">{fmtBRL(f.receitas)}</dd></div>
              <div className="flex justify-between border-t border-stone-100 pt-2 font-medium"><dt>Resultado</dt><dd className={`numero-sm ${res.resultado < 0 ? "text-red-700" : "text-[#3f6a1f]"}`}>{fmtBRL(res.resultado)}</dd></div>
              <div className="flex justify-between text-stone-600"><dt>Custo por cabeça</dt><dd>{fmtBRL(res.custoPorCabeca)}</dd></div>
              <div className="flex justify-between text-stone-600"><dt>Peso do lote hoje</dt><dd>{fmtKg(s?.pesoTotal, 0)}</dd></div>
              <div className="flex justify-between text-stone-600"><dt>Arrobas no lote hoje</dt><dd>{fmtNum(arrobasLote, 1)} @</dd></div>
            </dl>
          </Panel>
        ) : (
          <Panel title="Dieta">
            <p className="text-sm">{diet ? diet.nome : "Sem dieta definida"}</p>
          </Panel>
        )}
      </div>

      {s && s.serie.length >= 2 && (
        <Panel title="Peso médio do lote" className="mb-5">
          <LineChart points={s.serie.map((p) => ({ x: p.data, y: Math.round(p.peso) }))} target={lot.peso_alvo_kg} />
        </Panel>
      )}

      <Tabs
        value={aba}
        onChange={setAba}
        tabs={[
          { id: "animais", label: "Animais", count: animais.length },
          { id: "pesagens", label: "Pesagens por amostra", count: pesagens.length },
          { id: "sanidade", label: "Sanidade", count: sanidade.length },
          { id: "trato", label: "Trato", count: trato.length },
        ]}
      />
      <ErrorNote error={q.error} />

      {aba === "animais" && (
        <Panel
          flush
          actions={
            lot.ativo && (
              <>
                {lot.cabecas_sem_brinco > 0 && <button className="btn-ghost btn-sm" onClick={() => setModal("saida")}><LogOut className="h-3.5 w-3.5" /> Saída sem brinco</button>}
                <button className="btn-secondary btn-sm" onClick={() => setModal("entrada")}><Plus className="h-3.5 w-3.5" /> Entrada</button>
              </>
            )
          }
          title={lot.cabecas_sem_brinco > 0 ? `${lot.cabecas_sem_brinco} cabeças sem brinco + ${animais.length} identificadas` : "Animais identificados"}
        >
          <Table head={<tr><th>Brinco</th><th>Categoria</th><th className="hidden sm:table-cell">Raça</th><th className="num">Peso de entrada</th></tr>} empty={animais.length === 0 && <EmptyState title="Nenhum animal com brinco neste lote" />}>
            {animais.map((a) => (
              <tr key={a.id} className="clicavel" onClick={() => nav(`/animais/${a.id}`)}>
                <td className="numero-sm">{a.brinco}</td>
                <td>{CATEGORIA_LABEL[a.categoria]}</td>
                <td className="hidden sm:table-cell">{a.raca ?? "—"}</td>
                <td className="num">{fmtKg(a.peso_entrada_kg, 0)}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}

      {aba === "pesagens" && (
        <Panel flush>
          <Table head={<tr><th>Data</th><th className="num">Peso médio</th><th className="num">Animais pesados</th></tr>} empty={pesagens.length === 0 && <EmptyState title="Nenhuma pesagem por amostra" text="Pesagens individuais dos animais do lote também entram no peso médio e no GMD." />}>
            {pesagens.map((w) => (
              <tr key={w.id}><td>{fmtData(w.data)}<QuemFez row={w} /></td><td className="num numero-sm">{fmtKg(Number(w.peso_kg))}</td><td className="num">{w.n_animais}</td></tr>
            ))}
          </Table>
        </Panel>
      )}

      {aba === "sanidade" && (
        <Panel flush>
          <Table head={<tr><th>Data</th><th>Tipo</th><th>Produto</th><th className="num">Animais</th><th>Próxima dose</th><th className="w-10" /></tr>} empty={sanidade.length === 0 && <EmptyState title="Nenhum manejo sanitário no lote" />}>
            {sanidade.map((h) => (
              <tr key={h.id}>
                <td>{fmtData(h.data)}<QuemFez row={h} /></td><td>{SANIDADE_LABEL[h.tipo]}</td><td>{h.produto}</td><td className="num">{h.n_animais}</td>
                <td>{h.proxima_dose ? `${fmtData(h.proxima_dose)} (${relativo(h.proxima_dose)})` : "—"}</td>
                <td className="w-10"><button className="text-stone-400 hover:text-stone-800" aria-label="Editar aplicação" onClick={() => setEditSan(h)}><Pencil className="h-4 w-4" /></button></td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}

      {aba === "trato" && (
        <Panel flush>
          <Table head={<tr><th>Data</th><th>Dieta</th><th className="num">Fornecido</th><th className="num">Por cabeça</th></tr>} empty={trato.length === 0 && <EmptyState title="Nenhum trato registrado" text="Registre o que foi fornecido ao lote. O estoque dos ingredientes baixa sozinho." />}>
            {trato.map((t) => (
              <tr key={t.id}>
                <td>{fmtData(t.data)}<QuemFez row={t} /></td><td>{dietMap.get(t.diet_id)?.nome ?? "—"}</td>
                <td className="num numero-sm">{fmtKg(Number(t.quantidade_kg), 0)}</td>
                <td className="num">{t.n_animais ? fmtKg(Number(t.quantidade_kg) / t.n_animais, 2) : "—"}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}

      {lot.ativo && gestor && (
        <div className="mt-8 border-t border-stone-300/60 pt-4">
          <button
            className="btn-ghost"
            onClick={() =>
              (s?.cabecas ?? 0) > 0
                ? alert("Para encerrar, tire os animais do lote antes (mudando de lote ou registrando a saída).")
                : confirmar(`Encerrar o lote ${lot.nome}? O histórico continua guardado.`) && encerrar.mutate(undefined)
            }
          >
            Encerrar lote
          </button>
          <ErrorNote error={encerrar.error} />
        </div>
      )}

      <LoteModal open={modal === "editar"} onClose={() => setModal(null)} lot={lot} />
      <TransferirLoteModal open={modal === "fazenda"} onClose={() => setModal(null)} lote={lot} cabecas={s?.cabecas ?? 0} />
      <MoverLoteModal open={modal === "pasto"} onClose={() => setModal(null)} lot={lot} />
      <EntradaAnimaisModal open={modal === "entrada"} onClose={() => setModal(null)} lotId={lot.id} />
      <PesagemModal open={modal === "pesagem"} onClose={() => setModal(null)} lotId={lot.id} />
      <SanidadeModal open={modal === "sanidade"} onClose={() => setModal(null)} lotId={lot.id} />
      <SanidadeModal open={!!editSan} onClose={() => setEditSan(null)} evento={editSan} />
      <TratoModal open={modal === "trato"} onClose={() => setModal(null)} lotId={lot.id} />
      <SaidaModal open={modal === "saida"} onClose={() => setModal(null)} lotSemBrinco={lot} />
    </div>
  );
}
