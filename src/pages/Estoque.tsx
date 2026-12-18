import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Package, Pencil, Plus, Trash2, Truck } from "lucide-react";
import { TransferirEstoqueModal, useDestinos } from "@/forms/transferencia";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useFarmMutation, useFarmQuery, useLots, usePartners, useStockBalance, useStockItems, type StockItem, type StockMove } from "@/lib/db";
import { addDays, fmtBRL, fmtData, fmtNum, hoje, parseNum } from "@/lib/format";
import { ESTOQUE_CAT_LABEL, UNIDADES, type CategoriaEstoque, type Unidade } from "@/lib/pecuaria";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { LotSelect, NumInput, PartnerSelect, StockItemSelect } from "@/components/selects";
import { Segment } from "@/forms/rebanho";
import { buscarTudo } from "@/lib/buscarTudo";
import { QuemFez } from "@/components/QuemFez";

export function Estoque() {
  const items = useStockItems();
  const bal = useStockBalance();
  const [aba, setAba] = useState<"itens" | "movs">("itens");
  const [cat, setCat] = useState<"" | CategoriaEstoque>("");
  const [itemModal, setItemModal] = useState<StockItem | "novo" | null>(null);
  const [mov, setMov] = useState<{ tipo: "entrada" | "saida" | "ajuste"; item?: string } | null>(null);
  const [levar, setLevar] = useState<StockItem | null>(null);
  const destinos = useDestinos();

  const balMap = new Map((bal.data ?? []).map((b) => [b.item_id, b]));
  const rows = (items.data ?? []).filter((i) => !cat || i.categoria === cat);
  const baixos = (items.data ?? []).filter((i) => i.ativo && i.estoque_minimo > 0 && Number(balMap.get(i.id)?.saldo ?? 0) <= Number(i.estoque_minimo));
  const valorTotal = (items.data ?? []).reduce((s, i) => {
    const b = balMap.get(i.id);
    return s + (b?.custo_medio ? Math.max(0, Number(b.saldo)) * Number(b.custo_medio) : 0);
  }, 0);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Estoque"
        description="Insumos da fazenda: sal, ração, medicamentos, combustível. Trato e sanidade baixam sozinhos o que usam."
        actions={
          <>
            <button className="btn-secondary" onClick={() => setItemModal("novo")}><Plus className="h-4 w-4" /> Novo item</button>
            <button className="btn-secondary" onClick={() => setMov({ tipo: "saida" })}><ArrowUpFromLine className="h-4 w-4" /> Saída</button>
            <button className="btn-primary" onClick={() => setMov({ tipo: "entrada" })}><ArrowDownToLine className="h-4 w-4" /> Entrada (compra)</button>
          </>
        }
      />

      <Panel className="mb-5">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
          <Stat label="Itens cadastrados" value={(items.data ?? []).filter((i) => i.ativo).length} />
          <Stat label="Valor em estoque" value={fmtBRL(valorTotal)} sub="pelo custo médio das compras" />
          <Stat label="Abaixo do mínimo" value={baixos.length} sub={baixos.length ? baixos.slice(0, 3).map((b) => b.nome).join(", ") : "tudo em ordem"} tone={baixos.length ? "perigo" : "pasto"} />
        </div>
      </Panel>

      <Tabs value={aba} onChange={setAba} tabs={[{ id: "itens", label: "Itens e saldos" }, { id: "movs", label: "Movimentações" }]} />

      {aba === "itens" ? (
        <>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(["", "nutricao", "sanidade", "combustivel", "manutencao", "outros"] as const).map((c) => (
              <button key={c} onClick={() => setCat(c)} className={`rounded-full px-3 py-1 text-sm ${cat === c ? "bg-carvao text-cal" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:ring-stone-400"}`}>
                {c ? ESTOQUE_CAT_LABEL[c] : "Todos"}
              </button>
            ))}
          </div>
          <Panel flush>
            {items.isLoading ? (
              <Loading />
            ) : (
              <Table
                head={<tr><th>Item</th><th className="hidden sm:table-cell">Categoria</th><th className="num">Saldo</th><th className="num hidden md:table-cell">Mínimo</th><th className="num hidden sm:table-cell">Custo médio</th><th className="hidden md:table-cell">Última mov.</th><th className="w-24" /></tr>}
                empty={rows.length === 0 && <EmptyState icon={<Package className="h-8 w-8" />} title="Nenhum item" text="Cadastre os insumos que você compra. Para usar numa dieta, o item precisa estar em kg." action={<button className="btn-primary" onClick={() => setItemModal("novo")}>Novo item</button>} />}
              >
                {rows.map((i) => {
                  const b = balMap.get(i.id);
                  const saldo = Number(b?.saldo ?? 0);
                  const baixo = i.estoque_minimo > 0 && saldo <= Number(i.estoque_minimo);
                  return (
                    <tr key={i.id} className={i.ativo ? "" : "opacity-60"}>
                      <td className="font-medium">{i.nome}{!i.ativo && <span className="ml-2"><Badge>inativo</Badge></span>}</td>
                      <td className="hidden text-stone-600 sm:table-cell">{ESTOQUE_CAT_LABEL[i.categoria]}</td>
                      <td className={`num numero-sm ${saldo < 0 ? "text-red-700" : baixo ? "text-amber-800" : ""}`}>{fmtNum(saldo, 2)} {i.unidade}{baixo && <span className="ml-1.5"><Badge tone="alerta">repor</Badge></span>}</td>
                      <td className="num hidden text-stone-500 md:table-cell">{i.estoque_minimo > 0 ? `${fmtNum(Number(i.estoque_minimo), 2)} ${i.unidade}` : "—"}</td>
                      <td className="num hidden sm:table-cell">{b?.custo_medio ? `${fmtBRL(Number(b.custo_medio))}/${i.unidade}` : "—"}</td>
                      <td className="hidden text-stone-500 md:table-cell">{fmtData(b?.ultima_movimentacao)}</td>
                      <td className="text-right whitespace-nowrap">
                        <button className="btn-ghost btn-sm" onClick={() => setMov({ tipo: "entrada", item: i.id })} title="Entrada"><ArrowDownToLine className="h-3.5 w-3.5" /></button>
                        {destinos.length > 0 && saldo > 0 && <button className="btn-ghost btn-sm" onClick={() => setLevar(i)} title="Levar para outra fazenda"><Truck className="h-3.5 w-3.5" /></button>}
                        <button className="btn-ghost btn-sm" onClick={() => setItemModal(i)} title="Editar"><Pencil className="h-3.5 w-3.5" /></button>
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Panel>
        </>
      ) : (
        <Movimentos />
      )}

      <ItemModal open={itemModal !== null} onClose={() => setItemModal(null)} item={itemModal === "novo" ? null : itemModal} />
      <MovModal open={mov !== null} onClose={() => setMov(null)} tipo={mov?.tipo ?? "entrada"} itemId={mov?.item} />
      {levar && (
        <TransferirEstoqueModal open onClose={() => setLevar(null)} item={levar}
          saldo={Math.max(0, Number(balMap.get(levar.id)?.saldo ?? 0))}
          custoMedio={balMap.get(levar.id)?.custo_medio != null ? Number(balMap.get(levar.id)?.custo_medio) : null} />
      )}
    </div>
  );
}

function Movimentos() {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const items = useStockItems();
  const lots = useLots(false);
  const partners = usePartners();
  const [dias, setDias] = useState(90);
  const q = useFarmQuery<StockMove[]>("stock_moves", (f) => buscarTudo("Movimentações de estoque", () => supabase.from("stock_moves").select("*").eq("farm_id", f).gte("data", addDays(hoje(), -dias)).order("data", { ascending: false }).order("created_at", { ascending: false }), { teto: 3000 }), [dias]);
  const apagar = useFarmMutation(async (id: string) => { await run(supabase.from("stock_moves").delete().eq("id", id).select("id").single()); });
  const itemMap = byId(items.data);
  const lotMap = byId(lots.data);
  const parMap = byId(partners.data);

  return (
    <>
      <div className="mb-3">
        <select className="input w-auto" value={dias} onChange={(e) => setDias(Number(e.target.value))} aria-label="Período">
          <option value={30}>Últimos 30 dias</option>
          <option value={90}>Últimos 90 dias</option>
          <option value={365}>Últimos 12 meses</option>
        </select>
      </div>
      <ErrorNote error={q.error || apagar.error} />
      <Panel flush>
        {q.isLoading ? <Loading /> : (
          <Table head={<tr><th>Data</th><th>Item</th><th>Tipo</th><th className="num">Quantidade</th><th className="num hidden sm:table-cell">Valor</th><th className="hidden md:table-cell">Origem</th><th className="w-10" /></tr>} empty={!q.data?.length && <EmptyState title="Nenhuma movimentação no período" />}>
            {q.data?.map((m) => {
              const it = itemMap.get(m.item_id);
              const auto = m.feeding_id || m.health_event_id || m.transfer_id;
              return (
                <tr key={m.id}>
                  <td>{fmtData(m.data)}<QuemFez row={m} /></td>
                  <td>{it?.nome ?? "—"}</td>
                  <td><Badge tone={m.tipo === "entrada" ? "pasto" : m.tipo === "saida" ? "neutro" : "alerta"}>{m.tipo === "entrada" ? "Entrada" : m.tipo === "saida" ? "Saída" : "Ajuste"}</Badge></td>
                  <td className="num numero-sm">{m.tipo === "saida" ? "−" : m.tipo === "entrada" ? "+" : ""}{fmtNum(Number(m.quantidade), 2)} {it?.unidade}</td>
                  <td className="num hidden sm:table-cell">{fmtBRL(m.valor_total)}</td>
                  <td className="hidden text-stone-600 md:table-cell">{[m.observacao, m.lot_id && `lote ${lotMap.get(m.lot_id)?.nome ?? ""}`, m.partner_id && parMap.get(m.partner_id)?.nome].filter(Boolean).join(" · ") || "—"}</td>
                  <td>{gestor && !auto && <button className="text-stone-400 hover:text-red-700" aria-label="Apagar" onClick={() => confirmar("Apagar esta movimentação de estoque?") && apagar.mutate(m.id)}><Trash2 className="h-4 w-4" /></button>}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
      <p className="mt-2 text-xs text-stone-500">Baixas feitas pelo trato ou pela sanidade só mudam editando ou apagando o trato ou o registro de sanidade.</p>
    </>
  );
}

function ItemModal({ open, onClose, item }: { open: boolean; onClose: () => void; item: StockItem | null }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState<CategoriaEstoque>("nutricao");
  const [unidade, setUnidade] = useState<Unidade>("kg");
  const [minimo, setMinimo] = useState("");
  const [ativo, setAtivo] = useState(true);
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    setNome(item?.nome ?? "");
    setCategoria(item?.categoria ?? "nutricao");
    setUnidade(item?.unidade ?? "kg");
    setMinimo(item?.estoque_minimo ? String(item.estoque_minimo).replace(".", ",") : "");
    setAtivo(item?.ativo ?? true);
    setObs(item?.observacao ?? "");
  }, [open, item]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!nome.trim()) throw new Error("Dê um nome ao item.");
    const campos = { nome: nome.trim(), categoria, unidade, estoque_minimo: parseNum(minimo) ?? 0, ativo, observacao: obs.trim() || null };
    const { error } = item ? await supabase.from("stock_items").update(campos).eq("id", item.id) : await supabase.from("stock_items").insert({ ...campos, farm_id: farmId });
    if (error) throw /stock_items_nome_unico/.test(error.message) ? new Error("Já existe um item com esse nome.") : /diet_items_check_unit|ingrediente/.test(error.message) ? new Error("Esse item está numa dieta e precisa continuar em kg.") : error;
  }, onClose);
  const excluir = useFarmMutation(async () => {
    const { error } = await supabase.from("stock_items").delete().eq("id", item!.id).select("id").single();
    if (error) throw /diet_items/.test(error.message) ? new Error("Esse item está numa dieta. Tire da dieta ou marque como inativo.") : error;
  }, onClose);

  return (
    <Modal open={open} onClose={onClose} title={item ? `Editar ${item.nome}` : "Novo item de estoque"}
      footer={<>
        {item && gestor && <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar o item e todas as movimentações dele?") && excluir.mutate(undefined, { onError: setErr })}>Apagar</button>}
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar item</button>
      </>}>
      <div className="space-y-3">
        <Field label="Nome"><input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Sal mineral 80" /></Field>
        <Grid cols={3}>
          <Field label="Categoria">
            <select className="input" value={categoria} onChange={(e) => setCategoria(e.target.value as CategoriaEstoque)}>
              {Object.entries(ESTOQUE_CAT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Unidade">
            <select className="input" value={unidade} onChange={(e) => setUnidade(e.target.value as Unidade)}>
              {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Estoque mínimo"><NumInput value={minimo} onChange={setMinimo} suffix={unidade} /></Field>
        </Grid>
        <Field label="Observações"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        {item && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" /> Item em uso</label>}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

function MovModal({ open, onClose, tipo: tipoInicial, itemId }: { open: boolean; onClose: () => void; tipo: "entrada" | "saida" | "ajuste"; itemId?: string }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const items = useStockItems();
  const saldos = useStockBalance();
  const [tipo, setTipo] = useState(tipoInicial);
  const [item, setItem] = useState(itemId ?? "");
  const [data, setData] = useState(hoje());
  const [qtd, setQtd] = useState("");
  const [valor, setValor] = useState("");
  const [lotId, setLotId] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [obs, setObs] = useState("");
  const [lancar, setLancar] = useState(gestor);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => { if (open) { setErr(null); setTipo(tipoInicial); setItem(itemId ?? ""); setQtd(""); setValor(""); setObs(""); } }, [open, tipoInicial, itemId]);
  const it = useMemo(() => items.data?.find((i) => i.id === item), [items.data, item]);
  const saldo = Number(saldos.data?.find((b) => b.item_id === item)?.saldo ?? 0);
  const tira = tipo === "saida" ? parseNum(qtd) ?? 0 : tipo === "ajuste" ? -(parseNum(qtd) ?? 0) : 0;
  const falta = !!item && tira > 0 && tira > Math.max(0, saldo) + 1e-9;

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!item) throw new Error("Escolha o item.");
    const q = parseNum(qtd);
    if (!q || (tipo !== "ajuste" && q <= 0)) throw new Error(tipo === "ajuste" ? "Informe a diferença (use negativo para tirar)." : "Informe a quantidade.");
    if (falta) throw new Error(`O estoque tem só ${fmtNum(Math.max(0, saldo), 2)} ${it?.unidade ?? ""}. O saldo não pode ficar negativo.`);
    const v = tipo === "entrada" ? parseNum(valor) : null;
    const m = (await run(
      supabase.from("stock_moves").insert({ farm_id: farmId, item_id: item, data, tipo, quantidade: q, valor_total: v, lot_id: tipo === "saida" ? lotId || null : null, partner_id: tipo === "entrada" ? partnerId || null : null, observacao: obs.trim() || null }).select("id").single(),
    )) as { id: string };
    if (tipo === "entrada" && lancar && gestor && v && v > 0) {
      const cat = it?.categoria === "sanidade" ? "sanidade" : it?.categoria === "nutricao" ? "nutricao" : it?.categoria === "combustivel" ? "combustiveis_lubrificantes" : "outros";
      await run(supabase.from("transactions").insert({ farm_id: farmId, tipo: "despesa", categoria: cat, descricao: `Compra: ${it?.nome ?? "item"} (${fmtNum(q, 2)} ${it?.unidade ?? ""})`, valor: v, data, partner_id: partnerId || null, stock_move_id: m.id }));
    }
  }, onClose);

  return (
    <Modal open={open} onClose={onClose} title="Movimentar estoque"
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar</button></>}>
      <div className="space-y-3">
        <Segment value={tipo} onChange={setTipo} options={[["entrada", "Entrada"], ["saida", "Saída"], ["ajuste", "Ajuste de inventário"]]} />
        <Field label="Item" hint={item ? `Em estoque: ${fmtNum(saldo, 2)} ${it?.unidade ?? ""}` : undefined}><StockItemSelect value={item} onChange={setItem} /></Field>
        <Grid>
          <Field label={tipo === "ajuste" ? "Diferença" : "Quantidade"} hint={tipo === "ajuste" ? "Positivo soma, negativo tira. Use depois de contar o estoque." : undefined}><NumInput value={qtd} onChange={setQtd} suffix={it?.unidade} aria-invalid={falta} /></Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        </Grid>
        {tipo === "entrada" && (
          <>
            <Grid>
              <Field label="Valor total pago" hint={parseNum(valor) && parseNum(qtd) ? `${fmtBRL(parseNum(valor)! / parseNum(qtd)!)} por ${it?.unidade ?? "unidade"}` : undefined}><NumInput value={valor} onChange={setValor} suffix="R$" /></Field>
              <Field label="Fornecedor"><PartnerSelect value={partnerId} onChange={setPartnerId} tipoNovo="fornecedor" /></Field>
            </Grid>
            {gestor && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lancar} onChange={(e) => setLancar(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" /> Lançar a compra como despesa no financeiro</label>}
          </>
        )}
        {falta && <p className="text-xs text-red-700">Passa do que tem no estoque ({fmtNum(Math.max(0, saldo), 2)} {it?.unidade}). O saldo não pode ficar negativo.</p>}
        {tipo === "saida" && <Field label="Usado no lote (opcional)"><LotSelect value={lotId} onChange={setLotId} vazio="Nenhum" /></Field>}
        <Field label="Observações"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
