import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Plus, Trash2, Wheat } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useDietItems, useDiets, useFarmMutation, useFarmQuery, useHeadcounts, useLots, useStockBalance, useStockItems, type Diet, type Feeding } from "@/lib/db";
import { addDays, fmtBRL, fmtData, fmtKg, fmtNum, hoje, parseNum } from "@/lib/format";
import { DIETA_LABEL, custoKgDieta, type TipoDieta } from "@/lib/pecuaria";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, PageHeader, Panel, Table, Tabs, confirmar } from "@/components/ui";
import { LotSelect, NumInput, StockItemSelect } from "@/components/selects";
import { BotaoOutraFazenda, CopiarParaFazendaModal } from "@/forms/transferencia";
import { buscarTudo } from "@/lib/buscarTudo";
import { QuemFez } from "@/components/QuemFez";

export function Nutricao() {
  const [aba, setAba] = useState<"dietas" | "trato">("trato");
  const [modal, setModal] = useState<null | "dieta" | "trato">(null);
  const [editando, setEditando] = useState<Diet | null>(null);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Dietas e trato"
        description="Monte as dietas com os itens do estoque e registre o trato de cada lote. O estoque dos ingredientes baixa sozinho."
        actions={
          <>
            <button className="btn-secondary" onClick={() => { setEditando(null); setModal("dieta"); }}><Plus className="h-4 w-4" /> Nova dieta</button>
            <button className="btn-primary" onClick={() => setModal("trato")}><Wheat className="h-4 w-4" /> Registrar trato</button>
          </>
        }
      />
      <Tabs value={aba} onChange={setAba} tabs={[{ id: "trato", label: "Trato diário" }, { id: "dietas", label: "Dietas" }]} />
      {aba === "dietas" ? <ListaDietas onEdit={(d) => { setEditando(d); setModal("dieta"); }} onNova={() => { setEditando(null); setModal("dieta"); }} /> : <ListaTrato onNovo={() => setModal("trato")} />}
      <DietaModal open={modal === "dieta"} onClose={() => setModal(null)} diet={editando} />
      <TratoModal open={modal === "trato"} onClose={() => setModal(null)} />
    </div>
  );
}

function useCustoDietas() {
  const items = useDietItems();
  const bal = useStockBalance();
  return useMemo(() => {
    const custo = new Map((bal.data ?? []).map((b) => [b.item_id, b.custo_medio !== null ? Number(b.custo_medio) : null]));
    const por = new Map<string, Array<{ proporcao_pct: number; custo_kg: number | null }>>();
    for (const di of items.data ?? []) {
      const a = por.get(di.diet_id) ?? [];
      a.push({ proporcao_pct: Number(di.proporcao_pct), custo_kg: custo.get(di.item_id) ?? null });
      por.set(di.diet_id, a);
    }
    return new Map([...por.entries()].map(([k, v]) => [k, custoKgDieta(v)]));
  }, [items.data, bal.data]);
}

function ListaDietas({ onEdit, onNova }: { onEdit: (d: Diet) => void; onNova: () => void }) {
  const diets = useDiets();
  const items = useDietItems();
  const stock = useStockItems();
  const lots = useLots();
  const custo = useCustoDietas();
  const itemMap = byId(stock.data);
  const [levar, setLevar] = useState<Diet | null>(null);

  if (diets.isLoading) return <Loading />;
  if (!diets.data?.length)
    return (
      <div className="painel">
        <EmptyState
          icon={<Wheat className="h-9 w-9" />}
          title="Nenhuma dieta cadastrada"
          text="Cadastre primeiro os ingredientes no Estoque (em kg) e depois monte a dieta com a proporção de cada um."
          action={<button className="btn-primary" onClick={onNova}><Plus className="h-4 w-4" /> Nova dieta</button>}
        />
      </div>
    );

  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {diets.data.map((d) => {
        const ing = (items.data ?? []).filter((i) => i.diet_id === d.id);
        const total = ing.reduce((s, i) => s + Number(i.proporcao_pct), 0);
        const c = custo.get(d.id) ?? null;
        const usando = (lots.data ?? []).filter((l) => l.diet_id === d.id);
        return (
          <li key={d.id} className="painel p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{d.nome} {!d.ativo && <Badge>inativa</Badge>}</p>
                <p className="text-sm text-stone-500">{DIETA_LABEL[d.tipo]}{d.consumo_kg_cab_dia ? ` · ${fmtNum(d.consumo_kg_cab_dia, 2)} kg/cabeça/dia` : ""}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <BotaoOutraFazenda onClick={() => setLevar(d)} className="btn-ghost btn-sm [&>svg]:h-3.5 [&>svg]:w-3.5" />
                <button className="btn-ghost btn-sm" onClick={() => onEdit(d)}><Pencil className="h-3.5 w-3.5" /> Editar</button>
              </div>
            </div>
            {ing.length > 0 ? (
              <ul className="mt-4 space-y-1.5 text-sm">
                {ing.map((i) => (
                  <li key={i.id} className="flex items-center gap-3">
                    <span className="h-1.5 rounded-full bg-pasto" style={{ width: `${Math.max(4, (Number(i.proporcao_pct) / (total || 1)) * 100)}px` }} aria-hidden="true" />
                    <span className="flex-1 truncate">{itemMap.get(i.item_id)?.nome ?? "item"}</span>
                    <span className="numero-sm text-stone-600">{fmtNum((Number(i.proporcao_pct) / (total || 1)) * 100, 1)}%</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-stone-500">Sem ingredientes. Edite para montar a receita.</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-stone-100 pt-3 text-sm">
              <span><span className="text-stone-500">Custo </span><span className="numero-sm">{c !== null ? `${fmtBRL(c)}/kg` : "—"}</span></span>
              {c !== null && d.consumo_kg_cab_dia && <span><span className="text-stone-500">por cabeça/dia </span><span className="numero-sm">{fmtBRL(c * d.consumo_kg_cab_dia)}</span></span>}
              {usando.length > 0 && <span className="text-stone-500">Usada em {usando.map((l) => l.nome).join(", ")}</span>}
            </div>
          </li>
        );
      })}
      {levar && <CopiarParaFazendaModal open onClose={() => setLevar(null)} tipo="dieta" registro={levar} />}
    </ul>
  );
}

export function ListaTrato({ onNovo }: { onNovo: () => void }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const lots = useLots(false);
  const diets = useDiets();
  const custo = useCustoDietas();
  const q = useFarmQuery<Feeding[]>("feedings", (f) => buscarTudo("Tratos", () => supabase.from("feedings").select("*").eq("farm_id", f).gte("data", addDays(hoje(), -90)).order("data", { ascending: false }).order("created_at", { ascending: false }), { teto: 3000 }));
  const apagar = useFarmMutation(async (id: string) => { await run(supabase.from("feedings").delete().eq("id", id).select("id").single()); });
  const lotMap = byId(lots.data);
  const dietMap = byId(diets.data);

  // Resumo dos últimos 7 dias por lote
  const semana = useMemo(() => {
    const m = new Map<string, { kg: number; custo: number }>();
    for (const f of q.data ?? []) {
      if (f.data < addDays(hoje(), -6)) continue;
      const x = m.get(f.lot_id) ?? { kg: 0, custo: 0 };
      x.kg += Number(f.quantidade_kg);
      x.custo += Number(f.quantidade_kg) * (custo.get(f.diet_id) ?? 0);
      m.set(f.lot_id, x);
    }
    return [...m.entries()];
  }, [q.data, custo]);

  if (q.isLoading) return <Loading />;
  return (
    <div className="space-y-5">
      {semana.length > 0 && (
        <Panel title="Últimos 7 dias">
          <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {semana.map(([lot, x]) => (
              <li key={lot} className="flex items-baseline justify-between gap-3 text-sm">
                <Link to={`/lotes/${lot}`} className="truncate hover:underline">{lotMap.get(lot)?.nome ?? "lote"}</Link>
                <span className="whitespace-nowrap"><span className="numero-sm">{fmtKg(x.kg, 0)}</span> <span className="text-stone-500">· {fmtBRL(x.custo)}</span></span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <ErrorNote error={q.error || apagar.error} />
      <Panel flush>
        <Table
          head={<tr><th>Data</th><th>Lote</th><th>Dieta</th><th className="num">Fornecido</th><th className="num hidden sm:table-cell">Por cabeça</th><th className="num hidden sm:table-cell">Custo estimado</th><th className="w-10" /></tr>}
          empty={!q.data?.length && <EmptyState icon={<Wheat className="h-8 w-8" />} title="Nenhum trato nos últimos 90 dias" action={<button className="btn-primary" onClick={onNovo}>Registrar trato</button>} />}
        >
          {q.data?.map((f) => (
            <tr key={f.id}>
              <td>{fmtData(f.data)}<QuemFez row={f} /></td>
              <td><Link to={`/lotes/${f.lot_id}`} className="hover:underline">{lotMap.get(f.lot_id)?.nome ?? "—"}</Link></td>
              <td>{dietMap.get(f.diet_id)?.nome ?? "—"}</td>
              <td className="num numero-sm">{fmtKg(Number(f.quantidade_kg), 0)}</td>
              <td className="num hidden sm:table-cell">{f.n_animais ? fmtKg(Number(f.quantidade_kg) / f.n_animais, 2) : "—"}</td>
              <td className="num hidden sm:table-cell">{custo.get(f.diet_id) != null ? fmtBRL(Number(f.quantidade_kg) * custo.get(f.diet_id)!) : "—"}</td>
              <td>{gestor && <button className="text-stone-400 hover:text-red-700" aria-label="Apagar trato" onClick={() => confirmar("Apagar este trato? O estoque volta.") && apagar.mutate(f.id)}><Trash2 className="h-4 w-4" /></button>}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dieta: nome, tipo, consumo e ingredientes
// ---------------------------------------------------------------------------
function DietaModal({ open, onClose, diet }: { open: boolean; onClose: () => void; diet: Diet | null }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const items = useDietItems();
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<TipoDieta>("proteinado");
  const [consumo, setConsumo] = useState("");
  const [ativo, setAtivo] = useState(true);
  const [obs, setObs] = useState("");
  const [ing, setIng] = useState<Array<{ item_id: string; pct: string }>>([]);
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setNome(diet?.nome ?? "");
    setTipo(diet?.tipo ?? "proteinado");
    setConsumo(diet?.consumo_kg_cab_dia ? String(diet.consumo_kg_cab_dia).replace(".", ",") : "");
    setAtivo(diet?.ativo ?? true);
    setObs(diet?.observacao ?? "");
    setIng(diet ? (items.data ?? []).filter((i) => i.diet_id === diet.id).map((i) => ({ item_id: i.item_id, pct: String(i.proporcao_pct).replace(".", ",") })) : [{ item_id: "", pct: "100" }]);
  }, [open, diet, items.data]);

  const total = ing.reduce((s, i) => s + (parseNum(i.pct) ?? 0), 0);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!nome.trim()) throw new Error("Dê um nome à dieta.");
    const linhas = ing.filter((i) => i.item_id);
    if (new Set(linhas.map((l) => l.item_id)).size !== linhas.length) throw new Error("Há ingrediente repetido.");
    for (const l of linhas) if (!(parseNum(l.pct)! > 0)) throw new Error("Informe a proporção de cada ingrediente.");
    const campos = { nome: nome.trim(), tipo, consumo_kg_cab_dia: parseNum(consumo), ativo, observacao: obs.trim() || null };
    let id = diet?.id;
    if (id) await run(supabase.from("diets").update(campos).eq("id", id));
    else id = ((await run(supabase.from("diets").insert({ ...campos, farm_id: farmId }).select("id").single())) as { id: string }).id;
    // Regrava os ingredientes
    if (diet) await run(supabase.from("diet_items").delete().eq("diet_id", id));
    if (linhas.length) await run(supabase.from("diet_items").insert(linhas.map((l) => ({ farm_id: farmId, diet_id: id, item_id: l.item_id, proporcao_pct: parseNum(l.pct) }))));
  }, onClose);

  const excluir = useFarmMutation(async () => {
    const { error } = await supabase.from("diets").delete().eq("id", diet!.id).select("id").single();
    if (error) throw /feedings_diet_id/.test(error.message) ? new Error("Essa dieta já tem trato registrado. Marque como inativa em vez de apagar.") : error;
  }, onClose);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={diet ? `Editar ${diet.nome}` : "Nova dieta"}
      wide
      footer={
        <>
          {diet && gestor && <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar esta dieta?") && excluir.mutate(undefined, { onError: setErr })}>Apagar</button>}
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar dieta</button>
        </>
      }
    >
      <div className="space-y-4">
        <Grid cols={3}>
          <Field label="Nome"><input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Proteinado seca" /></Field>
          <Field label="Tipo">
            <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoDieta)}>
              {Object.entries(DIETA_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Consumo previsto"><NumInput value={consumo} onChange={setConsumo} suffix="kg/cab/dia" /></Field>
        </Grid>
        <div>
          <p className="label">Ingredientes (itens do estoque em kg)</p>
          <ul className="space-y-2">
            {ing.map((l, i) => (
              <li key={i} className="grid grid-cols-[1fr_7rem_auto] gap-2">
                <StockItemSelect value={l.item_id} onChange={(v) => setIng((x) => x.map((y, j) => (j === i ? { ...y, item_id: v } : y)))} filtro={(it) => it.unidade === "kg" && it.destino !== "pastos"} />
                <NumInput value={l.pct} onChange={(v) => setIng((x) => x.map((y, j) => (j === i ? { ...y, pct: v } : y)))} suffix="partes" aria-label="Proporção" />
                <button className="btn-ghost px-2" onClick={() => setIng((x) => x.filter((_, j) => j !== i))} aria-label="Remover ingrediente"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between">
            <button className="btn-ghost btn-sm" onClick={() => setIng((x) => [...x, { item_id: "", pct: "" }])}><Plus className="h-3.5 w-3.5" /> Ingrediente</button>
            <span className={`text-xs ${Math.abs(total - 100) < 0.01 || total === 0 ? "text-stone-500" : "text-amber-800"}`}>
              Soma: {fmtNum(total, 2)} {Math.abs(total - 100) >= 0.01 && total > 0 ? "(não precisa dar 100: a baixa é proporcional)" : ""}
            </span>
          </div>
          <p className="mt-1 text-xs text-stone-500">Não achou o ingrediente? Cadastre em <Link to="/estoque" className="underline">Estoque</Link> com unidade kg.</p>
        </div>
        <Field label="Observações"><textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        {diet && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" /> Dieta em uso
          </label>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Trato: quanto da dieta foi fornecido ao lote
// ---------------------------------------------------------------------------
export function TratoModal({ open, onClose, lotId: inicial }: { open: boolean; onClose: () => void; lotId?: string }) {
  const lots = useLots();
  const diets = useDiets();
  const heads = useHeadcounts();
  const [lotId, setLotId] = useState(inicial ?? "");
  const [dietId, setDietId] = useState("");
  const [data, setData] = useState(hoje());
  const [kg, setKg] = useState("");
  const [n, setN] = useState("");
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => { if (open) { setErr(null); setLotId(inicial ?? ""); setKg(""); } }, [open, inicial]);
  useEffect(() => {
    const l = lots.data?.find((x) => x.id === lotId);
    if (l?.diet_id) setDietId(l.diet_id);
    const h = heads.data?.find((x) => x.lot_id === lotId);
    setN(h?.cabecas ? String(h.cabecas) : "");
  }, [lotId, lots.data, heads.data]);

  const diet = diets.data?.find((d) => d.id === dietId);
  const sugestao = diet?.consumo_kg_cab_dia && parseNum(n) ? diet.consumo_kg_cab_dia * parseNum(n)! : null;

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!lotId) throw new Error("Escolha o lote.");
    if (!dietId) throw new Error("Escolha a dieta.");
    const q = parseNum(kg);
    if (!q || q <= 0) throw new Error("Informe quantos kg foram fornecidos.");
    await run(supabase.from("feedings").insert({ farm_id: farmId, lot_id: lotId, diet_id: dietId, data, quantidade_kg: q, n_animais: parseNum(n) ? Math.trunc(parseNum(n)!) : null, observacao: obs.trim() || null }));
  }, onClose);

  return (
    <Modal open={open} onClose={onClose} title="Registrar trato"
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Registrar trato</button></>}>
      <div className="space-y-3">
        <Grid>
          <Field label="Lote"><LotSelect value={lotId} onChange={setLotId} vazio="Escolha o lote" /></Field>
          <Field label="Dieta">
            <select className="input" value={dietId} onChange={(e) => setDietId(e.target.value)}>
              <option value="">Escolha a dieta</option>
              {diets.data?.filter((d) => d.ativo).map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
            </select>
          </Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>
          <Field label="Cabeças no cocho"><NumInput value={n} onChange={setN} /></Field>
        </Grid>
        <Field label="Quantidade fornecida" hint={sugestao ? <button type="button" className="underline" onClick={() => setKg(fmtNum(sugestao, 1))}>Usar o previsto pela dieta: {fmtKg(sugestao, 1)}</button> : undefined}>
          <NumInput value={kg} onChange={setKg} suffix="kg" />
        </Field>
        <Field label="Observações"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Sobra no cocho, chuva..." /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

