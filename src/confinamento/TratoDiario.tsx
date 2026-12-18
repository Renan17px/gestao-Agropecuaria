import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, ListChecks, Save, Warehouse } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useFarmMutation, useStockItems } from "@/lib/db";
import { errorMessage } from "@/lib/errors";
import { fmtData, fmtDataCurta, fmtInt, fmtKg, fmtNum, fmtPct, hoje, parseNum } from "@/lib/format";
import { useQuemFez } from "@/components/QuemFez";
import { Badge, EmptyState, ErrorNote } from "@/components/ui";
import { NumInput } from "@/components/selects";
import { dividirTratos, necessidadeIngredientes, sugestaoTrato, type MotivoSugestao } from "./calculos";
import type { Confinamento } from "./contexto";
import type { Baia, TratoBaia } from "./dados";
import { TratoBaiaModal } from "./modais";

const MOTIVO: Record<MotivoSugestao, string> = {
  escore: "pelo escore de hoje",
  sem_escore: "sem escore: repete hoje",
  consumo_dieta: "cabeças x consumo da dieta",
  sem_base: "sem base: informe o ajuste",
};

const kgStr = (v: number | null) => (v === null ? "" : String(Math.round(v)));

export function TratoDiario({ c, setRef }: { c: Confinamento; setRef: (d: string) => void }) {
  const { current } = useFarm();
  const editar = usePode().editar("confinamento");
  const gestor = canManageMembers(current?.role) && editar;
  const stock = useStockItems();
  const nTratos = c.cfg.config.tratos_pct.length;
  const podeLancar = c.ref <= hoje() && editar;
  const quem = useQuemFez();
  const [modal, setModal] = useState<{ baia: Baia; num: number; kg: number | null; diet: string | null; existente: TratoBaia | null } | null>(null);
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  const [dietasAm, setDietasAm] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);

  // Linhas: uma por baia ocupada
  const linhas = useMemo(() => {
    return c.ocupadas.map((b) => {
      const cab = c.cabecas(b);
      const dOntem = c.diaDe(b.id, c.ontem);
      const dHoje = c.diaDe(b.id, c.ref);
      const dAm = c.diaDe(b.id, c.amanha);
      const tOntem = c.tratosDe(b.id, c.ontem);
      const tHoje = c.tratosDe(b.id, c.ref);
      const fornOntem = tOntem.reduce((s, t) => s + Number(t.quantidade_kg), 0);
      const fornHoje = tHoje.reduce((s, t) => s + Number(t.quantidade_kg), 0);
      const lotDiet = c.lotDiet(b);
      const dietHoje = dHoje?.diet_id ?? tHoje[0]?.diet_id ?? dOntem?.diet_id ?? lotDiet;
      const dietAm = dAm?.diet_id ?? dietHoje ?? null;
      const consumo = dietAm ? c.dietMap.get(dietAm)?.consumo_kg_cab_dia ?? null : null;
      const sug = sugestaoTrato({
        programadoHoje: dHoje?.kg_programado != null ? Number(dHoje.kg_programado) : null,
        fornecidoHoje: fornHoje || null,
        escore: dHoje?.escore != null ? Number(dHoje.escore) : null,
        escala: c.cfg.config.escala,
        cabecas: cab,
        consumoCabDia: consumo !== null ? Number(consumo) : null,
      });
      return { b, cab, dOntem, dHoje, dAm, tOntem, tHoje, fornOntem, fornHoje, dietHoje, dietAm, sug };
    });
  }, [c]);

  // Ao abrir um dia, o que estava salvo para amanhã vira o valor inicial do ajuste.
  // Só uma vez por dia de referência, para não apagar o que o gestor está digitando.
  const iniciado = useRef<string | null>(null);
  useEffect(() => {
    if (!c.dias.data || iniciado.current === c.ref) return;
    iniciado.current = c.ref;
    const a: Record<string, string> = {};
    const d: Record<string, string> = {};
    for (const l of linhas) {
      if (l.dAm?.origem === "gestor" && l.dAm.kg_programado != null) a[l.b.id] = kgStr(Number(l.dAm.kg_programado));
      if (l.dietAm) d[l.b.id] = l.dietAm;
    }
    setAjustes(a);
    setDietasAm(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.ref, c.dias.data]);

  const planoAm = (l: (typeof linhas)[number]) => {
    const aj = parseNum(ajustes[l.b.id] ?? "");
    return aj && aj > 0 ? { kg: aj, origem: "gestor" as const } : l.sug.kg ? { kg: l.sug.kg, origem: "regra" as const } : null;
  };

  // Resumos dos três cartões
  const resumo = useMemo(() => {
    const ontem = { forn: 0, baias: 0, feitos: 0, prog: 0 };
    const hj = { prog: 0, real: 0, feitos: 0, lidos: 0 };
    const am = { total: 0, regra: 0, gestor: 0, sem: 0 };
    for (const l of linhas) {
      ontem.forn += l.fornOntem;
      if (l.fornOntem > 0) ontem.baias++;
      ontem.feitos += new Set(l.tOntem.map((t) => t.trato_num)).size;
      ontem.prog += Number(l.dOntem?.kg_programado ?? 0);
      hj.prog += Number(l.dHoje?.kg_programado ?? 0);
      hj.real += l.fornHoje;
      hj.feitos += new Set(l.tHoje.map((t) => t.trato_num)).size;
      if (l.dHoje?.escore != null) hj.lidos++;
      const p = planoAm(l);
      if (!p) am.sem++;
      else {
        am.total += p.kg;
        am[p.origem]++;
      }
    }
    return { ontem, hj, am };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linhas, ajustes]);
  const totalTratos = linhas.length * nTratos;

  const lerEscore = useFarmMutation(async ({ pen, escore }: { pen: string; escore: number | null }, farmId) => {
    await run(supabase.from("feedlot_days").upsert({ farm_id: farmId, pen_id: pen, data: c.ref, escore }, { onConflict: "pen_id,data" }));
  });

  const salvarPlano = useFarmMutation(async (gerar: boolean, farmId) => {
    const rows = [];
    for (const l of linhas) {
      const p = planoAm(l);
      if (!p) continue;
      rows.push({
        farm_id: farmId,
        pen_id: l.b.id,
        data: c.amanha,
        diet_id: dietasAm[l.b.id] || null,
        kg_programado: p.kg,
        kg_sugerido: l.sug.kg,
        n_animais: l.cab > 0 ? l.cab : null,
        origem: p.origem,
      });
    }
    if (!rows.length) throw new Error("Nenhuma baia com trato para programar.");
    const semDieta = rows.filter((r) => !r.diet_id).length;
    await run(supabase.from("feedlot_days").upsert(rows, { onConflict: "pen_id,data" }));
    let n: number | null = null;
    if (gerar) n = await run<number>(supabase.rpc("feedlot_generate_tasks", { p_farm_id: farmId, p_data: c.amanha }));
    return { baias: rows.length, tarefas: n, semDieta };
  }, (r) => {
    const { baias, tarefas, semDieta } = r as { baias: number; tarefas: number | null; semDieta: number };
    setAviso(
      `Programação de ${fmtDataCurta(c.amanha)} salva para ${baias} ${baias === 1 ? "baia" : "baias"}` +
        (tarefas !== null ? ` e ${tarefas} ${tarefas === 1 ? "tarefa gerada" : "tarefas geradas"} (veja em Tarefas).` : ".") +
        (semDieta ? ` ${semDieta} sem dieta: escolha a dieta para a ordem de fabricação.` : ""),
    );
  });

  // Lançar o mesmo trato em todas as baias, como programado
  const [lote, setLote] = useState<{ ok: number; erros: string[] } | null>(null);
  const lancarTodos = useFarmMutation(async (num: number, farmId) => {
    let ok = 0;
    const erros: string[] = [];
    for (const l of linhas) {
      if (l.tHoje.some((t) => t.trato_num === num)) continue;
      const prog = l.dHoje?.kg_programado != null ? dividirTratos(Number(l.dHoje.kg_programado), c.cfg.config.tratos_pct)[num - 1] : null;
      const dieta = l.dHoje?.diet_id ?? l.dietHoje;
      if (!prog || !dieta) { erros.push(`${l.b.nome}: sem programação para hoje`); continue; }
      const { error } = await supabase.from("feedings").insert({
        farm_id: farmId, lot_id: l.b.lot_id, diet_id: dieta, data: c.ref, quantidade_kg: prog,
        n_animais: l.cab > 0 ? l.cab : null, pen_id: l.b.id, trato_num: num,
      });
      if (error) erros.push(`${l.b.nome}: ${errorMessage(error)}`);
      else ok++;
    }
    return { ok, erros };
  }, (r) => setLote(r as { ok: number; erros: string[] }));

  // Fábrica e estoque para o trato de amanhã
  const necessidade = useMemo(() => {
    const planos = linhas.map((l) => ({ diet_id: dietasAm[l.b.id] ?? "", kg: planoAm(l)?.kg ?? 0 })).filter((p) => p.diet_id);
    const porDieta = new Map<string, number>();
    for (const p of planos) porDieta.set(p.diet_id, (porDieta.get(p.diet_id) ?? 0) + p.kg);
    const saldo = new Map((c.saldo.data ?? []).map((s) => [s.item_id, Number(s.saldo)]));
    const ing = (c.dietItems.data ?? []).map((i) => ({ diet_id: i.diet_id, item_id: i.item_id, proporcao_pct: Number(i.proporcao_pct) }));
    return { porDieta: [...porDieta.entries()], itens: necessidadeIngredientes(planos, ing, saldo) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linhas, ajustes, dietasAm, c.saldo.data, c.dietItems.data]);
  const itemMap = byId(stock.data);
  const faltando = necessidade.itens.filter((i) => i.falta > 0).length;

  const escala = c.cfg.config.escala;

  return (
    <div className="space-y-5">
      {/* Dia de referência */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button className="btn-ghost btn-sm px-2" onClick={() => setRef(c.ontem)} aria-label="Dia anterior"><ChevronLeft className="h-4 w-4" /></button>
          <input type="date" className="input w-auto py-1.5" value={c.ref} onChange={(e) => e.target.value && setRef(e.target.value)} aria-label="Dia de referência" />
          <button className="btn-ghost btn-sm px-2" onClick={() => setRef(c.amanha)} aria-label="Dia seguinte"><ChevronRight className="h-4 w-4" /></button>
          {c.ref !== hoje() && <button className="btn-ghost btn-sm" onClick={() => setRef(hoje())}>Voltar para hoje</button>}
        </div>
        <p className="text-sm text-stone-500">
          Escala de escore: notas {fmtNum(escala[0]?.nota, 1)} a {fmtNum(escala[escala.length - 1]?.nota, 1)} · <Link to="?aba=config" className="underline">mudar</Link>
        </p>
      </div>

      <p className="text-sm text-stone-600">Veja o que foi feito ontem, acompanhe hoje e programe amanhã. O escore lido de manhã avalia a sobra do trato de ontem e ajusta a sugestão de amanhã.</p>

      {/* Cartões */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Cartao titulo="Feito" dia={`Ontem · ${fmtDataCurta(c.ontem)}`} tom="neutro" etiqueta="Concluído">
          <Grande valor={fmtKg(resumo.ontem.forn, 0)} sub={`fornecido em ${resumo.ontem.baias} ${resumo.ontem.baias === 1 ? "baia" : "baias"}`} />
          <Linha k="Tratos concluídos" v={`${resumo.ontem.feitos}/${totalTratos}`} />
          <Linha k="Entregue x programado" v={resumo.ontem.prog > 0 ? fmtPct((resumo.ontem.forn / resumo.ontem.prog) * 100) : "—"} />
        </Cartao>
        <Cartao titulo="Hoje" dia={fmtDataCurta(c.ref)} tom="ouro" etiqueta={resumo.hj.feitos >= totalTratos && totalTratos > 0 ? "Concluído" : "Em andamento"}>
          <Grande valor={fmtKg(resumo.hj.real, 0)} sub={resumo.hj.prog > 0 ? `de ${fmtKg(resumo.hj.prog, 0)} programados (${fmtPct((resumo.hj.real / resumo.hj.prog) * 100)})` : "realizado até agora"} />
          <Linha k="Tratos concluídos" v={`${resumo.hj.feitos}/${totalTratos}`} />
          <Linha k="Tratos que faltam" v={fmtInt(Math.max(0, totalTratos - resumo.hj.feitos))} />
          <Linha k="Escores lidos" v={`${resumo.hj.lidos}/${linhas.length}`} />
        </Cartao>
        <Cartao titulo="Amanhã" dia={`${fmtDataCurta(c.amanha)} · programar`} tom="pasto" etiqueta={linhas.some((l) => l.dAm?.kg_programado) ? "Salvo" : "Rascunho"}>
          <Grande valor={fmtKg(resumo.am.total, 0)} sub={resumo.hj.prog > 0 ? `${variacao(resumo.am.total, resumo.hj.prog)} em relação ao programado hoje` : resumo.hj.real > 0 ? `${variacao(resumo.am.total, resumo.hj.real)} em relação ao fornecido hoje` : "programado"} />
          <Linha k="Pela regra" v={fmtInt(resumo.am.regra)} />
          <Linha k="Com ajuste do gestor" v={fmtInt(resumo.am.gestor)} />
          <Linha k="Sem plano" v={fmtInt(resumo.am.sem)} />
        </Cartao>
      </div>

      <ErrorNote error={c.erro || lerEscore.error || salvarPlano.error || lancarTodos.error} />
      {aviso && <p className="rounded-lg bg-pasto/10 px-3 py-2 text-sm text-[#3f6a1f]">{aviso}</p>}

      {linhas.length === 0 ? (
        <div className="painel">
          <EmptyState icon={<Warehouse className="h-9 w-9" />} title="Nenhuma baia com lote" text="Coloque um lote numa baia (aba Baias) para programar e lançar o trato." />
        </div>
      ) : (
        <section className="painel overflow-x-auto">
          <table className="tabela text-sm [&_td]:px-3 [&_th]:px-3">
            <thead>
              <tr className="text-xs">
                <th colSpan={2} />
                <th className="bg-stone-50 text-center">Ontem · {fmtDataCurta(c.ontem)}</th>
                <th colSpan={3} className="bg-ouro/10 text-center">Hoje · {fmtDataCurta(c.ref)}</th>
                <th colSpan={2} className="bg-pasto/10 text-center">Amanhã · {fmtDataCurta(c.amanha)} · programar</th>
              </tr>
              <tr>
                <th>Baia · lote</th>
                <th className="num">Cab</th>
                <th className="num bg-stone-50">Fornecido</th>
                <th className="bg-ouro/10">Escore</th>
                <th className="num bg-ouro/10">Programado / feito</th>
                <th className="bg-ouro/10">Tratos</th>
                <th className="bg-pasto/10">Dieta</th>
                <th className="bg-pasto/10">Plano (vazio = regra)</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => {
                const prog = l.dHoje?.kg_programado != null ? Number(l.dHoje.kg_programado) : null;
                const partes = prog ? dividirTratos(prog, c.cfg.config.tratos_pct) : null;
                const p = planoAm(l);
                return (
                  <tr key={l.b.id}>
                    <td className="min-w-[10rem]">
                      <span className="font-medium">{l.b.nome}</span>{" "}
                      <Link to={`/lotes/${l.b.lot_id}`} className="text-stone-600 hover:underline">{c.lotMap.get(l.b.lot_id!)?.nome ?? "Lote"}</Link>
                      <div className="whitespace-nowrap text-xs text-stone-500">dia {c.dia(l.b) ?? "—"}{c.fase(l.b) ? ` · ${c.fase(l.b)!.fase.nome}` : ""}</div>
                    </td>
                    <td className="num numero-sm">{fmtInt(l.cab)}</td>
                    <td className="num bg-stone-50/60">{l.fornOntem ? fmtKg(l.fornOntem, 0) : "—"}</td>
                    <td className="bg-ouro/5">
                      <select
                        className="input w-[4.75rem] py-1 text-sm"
                        value={l.dHoje?.escore != null ? String(Number(l.dHoje.escore)) : ""}
                        disabled={!podeLancar || lerEscore.isPending}
                        onChange={(e) => lerEscore.mutate({ pen: l.b.id, escore: e.target.value === "" ? null : Number(e.target.value) })}
                        aria-label={`Escore de cocho da ${l.b.nome}`}
                        title={(l.dHoje?.escore != null && quem.nome(l.dHoje.escore_por) ? `Lido por ${quem.nome(l.dHoje.escore_por)}\n\n` : "") + escala.map((n) => `${fmtNum(n.nota, 1)}: ${n.descricao} (${n.ajuste_pct > 0 ? "+" : ""}${fmtNum(n.ajuste_pct, 1)}%)`).join("\n")}
                      >
                        <option value="">—</option>
                        {escala.map((n) => <option key={n.nota} value={String(n.nota)}>{fmtNum(n.nota, 1)}</option>)}
                      </select>
                    </td>
                    <td className="num bg-ouro/5 whitespace-nowrap">
                      <span className="text-stone-500">{prog ? fmtKg(prog, 0) : "—"}</span> / <span className="numero-sm">{l.fornHoje ? fmtKg(l.fornHoje, 0) : "0"}</span>
                    </td>
                    <td className="bg-ouro/5">
                      <div className="flex gap-1">
                        {Array.from({ length: nTratos }, (_, i) => {
                          const num = i + 1;
                          const feito = l.tHoje.find((t) => t.trato_num === num) ?? null;
                          const kgParte = partes ? partes[i] : null;
                          return (
                            <button
                              key={num}
                              disabled={!podeLancar}
                              onClick={() => setModal({ baia: l.b, num, kg: kgParte, diet: l.dHoje?.diet_id ?? l.dietHoje, existente: feito })}
                              className={`whitespace-nowrap rounded-md px-2 py-1 text-xs ring-1 transition disabled:opacity-40 ${feito ? "bg-pasto/15 text-[#3f6a1f] ring-pasto/30" : "bg-white text-stone-600 ring-stone-300 hover:ring-stone-500"}`}
                              title={feito ? `${num}º trato lançado: ${fmtKg(Number(feito.quantidade_kg), 0)}${quem.nome(feito.created_by) ? ` por ${quem.nome(feito.created_by)}` : ""}` : `Lançar ${num}º trato`}
                            >
                              {feito ? <Check className="mr-0.5 inline h-3 w-3" /> : `${num}º `}
                              {feito ? fmtNum(Number(feito.quantidade_kg), 0) : kgParte ? fmtNum(kgParte, 0) : ""}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                    <td className="bg-pasto/5">
                      <select
                        className="input w-[8.5rem] py-1 text-sm"
                        value={dietasAm[l.b.id] ?? ""}
                        disabled={!gestor}
                        onChange={(e) => setDietasAm((x) => ({ ...x, [l.b.id]: e.target.value }))}
                        aria-label={`Dieta de amanhã da ${l.b.nome}`}
                      >
                        <option value="">Sem dieta</option>
                        {c.diets.data?.filter((d) => d.ativo || d.id === dietasAm[l.b.id]).map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
                      </select>
                    </td>
                    <td className="bg-pasto/5">
                      <div className="w-28">
                        <NumInput
                          value={ajustes[l.b.id] ?? ""}
                          onChange={(v) => setAjustes((x) => ({ ...x, [l.b.id]: v }))}
                          suffix="kg"
                          placeholder={l.sug.kg ? kgStr(l.sug.kg) : ""}
                          disabled={!gestor}
                          aria-label={`Plano de amanhã da ${l.b.nome}`}
                        />
                      </div>
                      <div className="mt-1 max-w-[11rem] text-xs leading-snug text-stone-500">
                        {p?.origem === "gestor"
                          ? `ajuste do gestor · regra: ${l.sug.kg ? fmtKg(l.sug.kg, 0) : "—"}`
                          : `${l.sug.ajuste_pct ? `${l.sug.ajuste_pct > 0 ? "+" : ""}${fmtNum(l.sug.ajuste_pct, 1)}% · ` : ""}${MOTIVO[l.sug.motivo]}`}
                        {p && l.cab > 0 ? ` · ${fmtNum(p.kg / l.cab, 1)} kg/cab` : ""}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-stone-100 px-4 py-2.5 text-xs text-stone-500">
            Escore de cocho: {escala.map((n) => `${fmtNum(n.nota, 1)} ${n.descricao.toLowerCase()} (${n.ajuste_pct > 0 ? "+" : ""}${fmtNum(n.ajuste_pct, 1)}%)`).join(" · ")}
          </p>
        </section>
      )}

      {linhas.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {podeLancar && Array.from({ length: nTratos }, (_, i) => (
              <button key={i} className="btn-secondary btn-sm" disabled={lancarTodos.isPending} onClick={() => confirmarLancar(i + 1) && lancarTodos.mutate(i + 1)}>
                Lançar {i + 1}º trato em todas
              </button>
            ))}
          </div>
          {gestor ? (
            <div className="flex flex-wrap gap-2">
              <button className="btn-secondary" disabled={salvarPlano.isPending} onClick={() => { setAviso(null); salvarPlano.mutate(false); }}><Save className="h-4 w-4" /> Salvar programação</button>
              <button className="btn-primary" disabled={salvarPlano.isPending} onClick={() => { setAviso(null); salvarPlano.mutate(true); }}><ListChecks className="h-4 w-4" /> Salvar e gerar tarefas de amanhã</button>
            </div>
          ) : (
            <p className="text-sm text-stone-500">Só o dono ou o gerente programam o trato de amanhã.</p>
          )}
        </div>
      )}
      {lote && (
        <div className="rounded-lg bg-stone-100 px-3 py-2 text-sm">
          <p>{lote.ok} {lote.ok === 1 ? "trato lançado" : "tratos lançados"}.</p>
          {lote.erros.length > 0 && <ul className="mt-1 list-inside list-disc text-red-800">{lote.erros.map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      )}

      {/* Fábrica e estoque */}
      {linhas.length > 0 && (
        <section className="painel p-4">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">Fábrica e estoque · trato de {fmtData(c.amanha)}</h2>
            {faltando > 0 ? <Badge tone="perigo">Falta {faltando} {faltando === 1 ? "ingrediente" : "ingredientes"}</Badge> : necessidade.itens.length > 0 ? <Badge tone="pasto">Estoque cobre o trato</Badge> : null}
          </div>
          {necessidade.porDieta.length === 0 ? (
            <p className="text-sm text-stone-500">Nenhuma dieta programada para amanhã. Escolha a dieta de cada baia na tabela.</p>
          ) : (
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <p className="label">Fabricar</p>
                <ul className="space-y-1 text-sm">
                  {necessidade.porDieta.map(([d, kg]) => (
                    <li key={d} className="flex justify-between gap-3"><span>{c.dietMap.get(d)?.nome ?? "Dieta"}</span><span className="numero-sm">{fmtKg(kg, 0)}</span></li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-stone-500">
                  A ordem de fabricação vai para {c.cfg.config.fabricacao_responsavel_id ? c.nomes.get(c.cfg.config.fabricacao_responsavel_id) ?? "o responsável" : "ninguém (defina em Configurações)"} quando você gera as tarefas.
                </p>
              </div>
              <div>
                <p className="label">Ingredientes</p>
                {necessidade.itens.length === 0 ? (
                  <p className="text-sm text-stone-500">As dietas escolhidas não têm ingredientes. Monte a receita em <Link to="/nutricao" className="underline">Dietas e trato</Link>.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-stone-500"><th className="font-normal">Item</th><th className="text-right font-normal">Precisa</th><th className="text-right font-normal">Em estoque</th><th className="text-right font-normal">Falta</th></tr></thead>
                    <tbody>
                      {necessidade.itens.map((i) => (
                        <tr key={i.item_id} className="border-t border-stone-100">
                          <td className="py-1">{itemMap.get(i.item_id)?.nome ?? "Item"}</td>
                          <td className="numero-sm py-1 text-right">{fmtKg(i.kg, 0)}</td>
                          <td className="py-1 text-right text-stone-600">{fmtKg(i.saldo, 0)}</td>
                          <td className={`py-1 text-right ${i.falta > 0 ? "font-semibold text-red-700" : "text-stone-400"}`}>{i.falta > 0 ? fmtKg(i.falta, 0) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {modal && (
        <TratoBaiaModal
          open
          onClose={() => setModal(null)}
          baia={modal.baia}
          loteNome={c.lotMap.get(modal.baia.lot_id!)?.nome ?? "Lote"}
          data={c.ref}
          tratoNum={modal.num}
          kgSugerido={modal.kg}
          dietId={modal.diet}
          cabecas={c.cabecas(modal.baia)}
          existente={modal.existente}
        />
      )}
    </div>
  );
}

function variacao(novo: number, base: number) {
  const v = ((novo - base) / base) * 100;
  return `${v > 0 ? "+" : ""}${fmtNum(v, 1)}%`;
}

function confirmarLancar(num: number) {
  return window.confirm(`Lançar o ${num}º trato de hoje em todas as baias, com a quantidade programada? Baias sem programação ficam de fora.`);
}

function Cartao({ titulo, dia, tom, etiqueta, children }: { titulo: string; dia: string; tom: "neutro" | "ouro" | "pasto"; etiqueta: string; children: React.ReactNode }) {
  const borda = tom === "ouro" ? "border-t-ouro" : tom === "pasto" ? "border-t-pasto" : "border-t-stone-400";
  return (
    <section className={`painel border-t-4 ${borda} p-4`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs uppercase tracking-wide text-stone-500"><span className="font-semibold text-stone-800">{titulo}</span> {dia}</p>
        <Badge tone={tom === "ouro" ? "ouro" : tom === "pasto" ? "pasto" : "neutro"}>{etiqueta}</Badge>
      </div>
      <div className="mt-3 space-y-1.5">{children}</div>
    </section>
  );
}

function Grande({ valor, sub }: { valor: string; sub: string }) {
  return (
    <div className="pb-1">
      <p className="numero text-2xl">{valor}</p>
      <p className="text-sm text-stone-600">{sub}</p>
    </div>
  );
}

function Linha({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between border-t border-stone-100 pt-1.5 text-sm">
      <span className="text-stone-500">{k}</span>
      <span className="numero-sm">{v}</span>
    </div>
  );
}
