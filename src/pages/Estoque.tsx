import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Package, PawPrint, Pencil, Plus, Sprout, Trash2, Truck } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { TransferirEstoqueModal, useDestinos } from "@/forms/transferencia";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useFarmMutation, useFarmQuery, useLots, usePartners, useStockBalance, useStockItems, type StockItem, type StockMove } from "@/lib/db";
import { addDays, fmtBRL, fmtData, fmtNum, hoje, parseNum } from "@/lib/format";
import { CATEGORIAS_POR_DESTINO, DESTINO_LABEL, ESTOQUE_CAT_LABEL, UNIDADES, type CategoriaEstoque, type DestinoEstoque, type Unidade } from "@/lib/pecuaria";
import { UsoNosPastos, UsoPastoModal, type UsoAlvo } from "@/pages/EstoquePastos";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { LotSelect, NumInput, PartnerSelect, StockItemSelect } from "@/components/selects";
import { Segment } from "@/forms/rebanho";
import { buscarTudo } from "@/lib/buscarTudo";
import { QuemFez } from "@/components/QuemFez";

export function Estoque() {
  const bal = useStockBalance();
  // "Para animais" ou "Para Pastos" fica no endereço (?lado=pastos), para voltar no mesmo lugar.
  const [params, setParams] = useSearchParams();
  const lado: DestinoEstoque = params.get("lado") === "pastos" ? "pastos" : "animais";
  const abaUrl = params.get("aba");
  const aba: "itens" | "uso" | "movs" = abaUrl === "movs" ? "movs" : abaUrl === "uso" && lado === "pastos" ? "uso" : "itens";
  const ir = (l: DestinoEstoque, a: "itens" | "uso" | "movs") => {
    const p: Record<string, string> = {};
    if (l === "pastos") p.lado = "pastos";
    if (a !== "itens") p.aba = a;
    setParams(p, { replace: true });
  };
  const [cat, setCat] = useState<"" | CategoriaEstoque>("");
  useEffect(() => setCat(""), [lado]);
  const [itemModal, setItemModal] = useState<StockItem | "novo" | null>(null);
  const [mov, setMov] = useState<{ tipo: "entrada" | "saida" | "ajuste"; item?: string } | null>(null);
  const [levar, setLevar] = useState<StockItem | null>(null);
  const [usoPasto, setUsoPasto] = useState<UsoAlvo>(null);
  const destinos = useDestinos();
  const todos = useStockItems();
  const items = { ...todos, data: todos.data?.filter((i) => (i.destino ?? "animais") === lado) };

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
        description={lado === "animais"
          ? "Insumos dos animais: sal, ração, medicamentos, combustível. Trato e sanidade baixam sozinhos o que usam."
          : "Insumos dos Pastos: adubo, calcário, herbicida, sementes. O uso em cada Pasto baixa sozinho do estoque."}
        actions={
          <>
            <button className="btn-secondary" onClick={() => setItemModal("novo")}><Plus className="h-4 w-4" /> Novo item</button>
            {lado === "pastos" ? (
              <button className="btn-secondary" onClick={() => setUsoPasto({})}><Sprout className="h-4 w-4" /> Usar no Pasto</button>
            ) : (
              <button className="btn-secondary" onClick={() => setMov({ tipo: "saida" })}><ArrowUpFromLine className="h-4 w-4" /> Saída</button>
            )}
            <button className="btn-primary" onClick={() => setMov({ tipo: "entrada" })}><ArrowDownToLine className="h-4 w-4" /> Entrada (compra)</button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-2 sm:inline-grid sm:w-auto" role="radiogroup" aria-label="Produtos">
        {(["animais", "pastos"] as const).map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={lado === l}
            onClick={() => ir(l, "itens")}
            className={`livre flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition ${lado === l ? "bg-carvao text-cal shadow-sm" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:ring-stone-400"}`}
          >
            {l === "animais" ? <PawPrint className="h-4 w-4" /> : <Sprout className="h-4 w-4" />}
            {DESTINO_LABEL[l]}
          </button>
        ))}
      </div>

      <Panel className="mb-5">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
          <Stat label="Itens cadastrados" value={(items.data ?? []).filter((i) => i.ativo).length} />
          <Stat label="Valor em estoque" value={fmtBRL(valorTotal)} sub="pelo custo médio das compras" />
          <Stat label="Abaixo do mínimo" value={baixos.length} sub={baixos.length ? baixos.slice(0, 3).map((b) => b.nome).join(", ") : "tudo em ordem"} tone={baixos.length ? "perigo" : "pasto"} />
        </div>
      </Panel>

      <Tabs
        value={aba}
        onChange={(a) => ir(lado, a)}
        tabs={lado === "pastos"
          ? [{ id: "itens", label: "Itens e saldos" }, { id: "uso", label: "Uso nos Pastos" }, { id: "movs", label: "Movimentações" }]
          : [{ id: "itens", label: "Itens e saldos" }, { id: "movs", label: "Movimentações" }]}
      />

      {aba === "uso" ? (
        <UsoNosPastos onUsar={setUsoPasto} />
      ) : aba === "itens" ? (
        <>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(["", ...CATEGORIAS_POR_DESTINO[lado]] as const).map((c) => (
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
                empty={rows.length === 0 && <EmptyState icon={<Package className="h-8 w-8" />} title={lado === "pastos" ? "Nenhum produto para Pastos" : "Nenhum item"} text={lado === "pastos" ? "Cadastre o adubo, calcário, herbicida ou semente que você compra. Depois de lançar a entrada, use em cada Pasto." : "Cadastre os insumos que você compra. Para usar numa dieta, o item precisa estar em kg."} action={<button className="btn-primary" onClick={() => setItemModal("novo")}>Novo item</button>} />}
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
                        {lado === "pastos" && i.ativo && saldo > 0 && <button className="btn-ghost btn-sm" onClick={() => setUsoPasto({ item: i.id })} title="Usar no Pasto"><Sprout className="h-3.5 w-3.5" /></button>}
                        {destinos.length > 0 && saldo > 0 && <button className="btn-ghost btn-sm" onClick={() => setLevar(i)} title="Levar para outra fazenda"><Truck className="h-3.5 w-3.5" /></button>}
                        <button className="btn-ghost btn-sm" onClick={() => setItemModal(i)} title="Editar produto"><Pencil className="h-3.5 w-3.5" /> Editar</button>
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Panel>
        </>
      ) : (
        <Movimentos lado={lado} />
      )}

      <ItemModal open={itemModal !== null} onClose={() => setItemModal(null)} item={itemModal === "novo" ? null : itemModal} lado={lado} />
      <MovModal open={mov !== null} onClose={() => setMov(null)} tipo={mov?.tipo ?? "entrada"} itemId={mov?.item} lado={lado} />
      <UsoPastoModal alvo={usoPasto} onClose={() => setUsoPasto(null)} />
      {levar && (
        <TransferirEstoqueModal open onClose={() => setLevar(null)} item={levar}
          saldo={Math.max(0, Number(balMap.get(levar.id)?.saldo ?? 0))}
          custoMedio={balMap.get(levar.id)?.custo_medio != null ? Number(balMap.get(levar.id)?.custo_medio) : null} />
      )}
    </div>
  );
}

function Movimentos({ lado }: { lado: DestinoEstoque }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const items = useStockItems();
  const lots = useLots(false);
  const partners = usePartners();
  const [dias, setDias] = useState(90);
  const [editar, setEditar] = useState<StockMove | null>(null);
  const q = useFarmQuery<StockMove[]>("stock_moves", (f) => buscarTudo("Movimentações de estoque", () => supabase.from("stock_moves").select("*").eq("farm_id", f).gte("data", addDays(hoje(), -dias)).order("data", { ascending: false }).order("created_at", { ascending: false }), { teto: 3000 }), [dias]);
  const apagar = useFarmMutation(async (id: string) => { await run(supabase.from("stock_moves").delete().eq("id", id).select("id").single()); });
  const itemMap = byId(items.data);
  const lotMap = byId(lots.data);
  const linhas = (q.data ?? []).filter((m) => (itemMap.get(m.item_id)?.destino ?? "animais") === lado);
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
          <Table head={<tr><th>Data</th><th>Item</th><th>Tipo</th><th className="num">Quantidade</th><th className="num hidden sm:table-cell">Valor</th><th className="hidden md:table-cell">Origem</th><th className="w-20" /></tr>} empty={!linhas.length && <EmptyState title="Nenhuma movimentação no período" />}>
            {linhas.map((m) => {
              const it = itemMap.get(m.item_id);
              const auto = m.feeding_id || m.health_event_id || m.paddock_application_id || m.transfer_id;
              return (
                <tr key={m.id}>
                  <td>{fmtData(m.data)}<QuemFez row={m} /></td>
                  <td>{it?.nome ?? "—"}</td>
                  <td><Badge tone={m.tipo === "entrada" ? "pasto" : m.tipo === "saida" ? "neutro" : "alerta"}>{m.tipo === "entrada" ? "Entrada" : m.tipo === "saida" ? "Saída" : "Ajuste"}</Badge></td>
                  <td className="num numero-sm">{m.tipo === "saida" ? "−" : m.tipo === "entrada" ? "+" : ""}{fmtNum(Number(m.quantidade), 2)} {it?.unidade}</td>
                  <td className="num hidden sm:table-cell">{fmtBRL(m.valor_total)}</td>
                  <td className="hidden text-stone-600 md:table-cell">{[m.observacao, m.lot_id && `lote ${lotMap.get(m.lot_id)?.nome ?? ""}`, m.partner_id && parMap.get(m.partner_id)?.nome].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="whitespace-nowrap text-right">
                    {!auto && <button className="btn-ghost btn-sm" title="Editar" aria-label="Editar" onClick={() => setEditar(m)}><Pencil className="h-3.5 w-3.5" /></button>}
                    {gestor && !auto && <button className="text-stone-400 hover:text-red-700" aria-label="Apagar" onClick={() => confirmar("Apagar esta movimentação de estoque?") && apagar.mutate(m.id)}><Trash2 className="h-4 w-4" /></button>}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
      <MovModal open={editar !== null} onClose={() => setEditar(null)} tipo={editar?.tipo ?? "entrada"} itemId={editar?.item_id} lado={lado} mov={editar} />
      <p className="mt-2 text-xs text-stone-500">{lado === "pastos"
        ? "Baixas feitas pelo uso nos Pastos só mudam editando ou apagando o uso, na aba Uso nos Pastos."
        : "Baixas feitas pelo trato ou pela sanidade só mudam editando ou apagando o trato ou o registro de sanidade."}</p>
    </>
  );
}

function ItemModal({ open, onClose, item, lado }: { open: boolean; onClose: () => void; item: StockItem | null; lado: DestinoEstoque }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const [nome, setNome] = useState("");
  const [destino, setDestino] = useState<DestinoEstoque>(lado);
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
    const d = item?.destino ?? lado;
    setDestino(d);
    setCategoria(item?.categoria ?? CATEGORIAS_POR_DESTINO[d][0]);
    setUnidade(item?.unidade ?? "kg");
    setMinimo(item?.estoque_minimo ? String(item.estoque_minimo).replace(".", ",") : "");
    setAtivo(item?.ativo ?? true);
    setObs(item?.observacao ?? "");
  }, [open, item, lado]);
  const mudarDestino = (d: DestinoEstoque) => {
    setDestino(d);
    if (!CATEGORIAS_POR_DESTINO[d].includes(categoria)) setCategoria(CATEGORIAS_POR_DESTINO[d][0]);
  };

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!nome.trim()) throw new Error("Dê um nome ao item.");
    const campos = { nome: nome.trim(), categoria, destino, unidade, estoque_minimo: parseNum(minimo) ?? 0, ativo, observacao: obs.trim() || null };
    const { error } = item ? await supabase.from("stock_items").update(campos).eq("id", item.id) : await supabase.from("stock_items").insert({ ...campos, farm_id: farmId });
    if (error) throw /stock_items_nome_unico/.test(error.message) ? new Error("Já existe um item com esse nome.") : /diet_items_check_unit|ingrediente/.test(error.message) ? new Error("Esse item está numa dieta e precisa continuar em kg.") : error;
  }, onClose);
  const excluir = useFarmMutation(async () => {
    const { error } = await supabase.from("stock_items").delete().eq("id", item!.id).select("id").single();
    if (error) throw /diet_items/.test(error.message) ? new Error("Esse item está numa dieta. Tire da dieta ou marque como inativo.") : /paddock_applications/.test(error.message) ? new Error("Esse produto já foi usado nos Pastos. Marque como inativo em vez de apagar.") : error;
  }, onClose);

  return (
    <Modal open={open} onClose={onClose} title={item ? `Editar ${item.nome}` : destino === "pastos" ? "Novo produto para Pastos" : "Novo item de estoque"}
      footer={<>
        {item && gestor && <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar o item e todas as movimentações dele?") && excluir.mutate(undefined, { onError: setErr })}>Apagar</button>}
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar item</button>
      </>}>
      <div className="space-y-3">
        <Field label="Usado em"><Segment value={destino} onChange={mudarDestino} options={[["animais", DESTINO_LABEL.animais], ["pastos", DESTINO_LABEL.pastos]]} /></Field>
        <Field label="Nome"><input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder={destino === "pastos" ? "Ureia 45%" : "Sal mineral 80"} /></Field>
        <Grid cols={3}>
          <Field label="Categoria">
            <select className="input" value={categoria} onChange={(e) => setCategoria(e.target.value as CategoriaEstoque)}>
              {CATEGORIAS_POR_DESTINO[destino].map((k) => <option key={k} value={k}>{ESTOQUE_CAT_LABEL[k]}</option>)}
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

function MovModal({ open, onClose, tipo: tipoInicial, itemId, lado, mov }: { open: boolean; onClose: () => void; tipo: "entrada" | "saida" | "ajuste"; itemId?: string; lado: DestinoEstoque; /** Preenchido: edita esta movimentação. */ mov?: StockMove | null }) {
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
  const editando = !!mov;
  // Na edição, já existe uma despesa ligada a esta compra no financeiro?
  const [despesa, setDespesa] = useState<{ id: string; pago: boolean; vencimento: string | null } | null>(null);
  // A compra entra no financeiro como "a pagar"; só conta como paga quando for marcada como paga lá.
  const [vencimento, setVencimento] = useState(hoje());
  const br = (n: number | null | undefined) => (n == null ? "" : String(Number(n)).replace(".", ","));
  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (mov) {
      setTipo(mov.tipo); setItem(mov.item_id); setData(mov.data); setVencimento(mov.data); setQtd(br(mov.quantidade)); setValor(br(mov.valor_total));
      setLotId(mov.lot_id ?? ""); setPartnerId(mov.partner_id ?? ""); setObs(mov.observacao ?? "");
    } else {
      setTipo(tipoInicial); setItem(itemId ?? ""); setData(hoje()); setQtd(""); setValor(""); setLotId(""); setPartnerId(""); setObs(""); setLancar(gestor); setVencimento(hoje());
    }
  }, [open, tipoInicial, itemId, mov, gestor]);
  useEffect(() => {
    setDespesa(null);
    if (!open || !mov || mov.tipo !== "entrada" || !gestor) return;
    let vivo = true;
    supabase.from("transactions").select("id, pago, vencimento").eq("stock_move_id", mov.id).maybeSingle().then(({ data: d }) => {
      if (!vivo) return;
      const t = d as { id: string; pago: boolean; vencimento: string | null } | null;
      setDespesa(t); setLancar(!!t);
      if (t?.vencimento) setVencimento(t.vencimento);
    });
    return () => { vivo = false; };
  }, [open, mov, gestor]);
  const it = useMemo(() => items.data?.find((i) => i.id === item), [items.data, item]);
  // Na edição, o que esta movimentação já tirou ou somou volta para o saldo antes da conta.
  const efeitoAntigo = mov && mov.item_id === item ? (mov.tipo === "saida" ? -Number(mov.quantidade) : Number(mov.quantidade)) : 0;
  const saldo = Number(saldos.data?.find((b) => b.item_id === item)?.saldo ?? 0) - efeitoAntigo;
  const tira = tipo === "saida" ? parseNum(qtd) ?? 0 : tipo === "ajuste" ? -(parseNum(qtd) ?? 0) : 0;
  const falta = !!item && tira > 0 && tira > Math.max(0, saldo) + 1e-9;

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!item) throw new Error("Escolha o item.");
    const q = parseNum(qtd);
    if (!q || (tipo !== "ajuste" && q <= 0)) throw new Error(tipo === "ajuste" ? "Informe a diferença (use negativo para tirar)." : "Informe a quantidade.");
    if (falta) throw new Error(`O estoque tem só ${fmtNum(Math.max(0, saldo), 2)} ${it?.unidade ?? ""}. O saldo não pode ficar negativo.`);
    const v = tipo === "entrada" ? parseNum(valor) : null;
    if (mov) {
      // Entrada que diminui deixaria o saldo negativo? O banco também barra.
      if (tipo === "entrada" && saldo + q < -1e-9) throw new Error(`Parte desta entrada já foi usada. O mínimo agora é ${fmtNum(-saldo, 2)} ${it?.unidade ?? ""}.`);
      await run(supabase.from("stock_moves").update({ data, quantidade: q, valor_total: v, lot_id: tipo === "saida" && lado === "animais" ? lotId || null : null, partner_id: tipo === "entrada" ? partnerId || null : null, observacao: obs.trim() || null }).eq("id", mov.id).select("id").single());
      if (tipo === "entrada" && gestor) {
        const descricao = `Compra: ${it?.nome ?? "item"} (${fmtNum(q, 2)} ${it?.unidade ?? ""})`;
        if (despesa && lancar && v && v > 0) {
          await run(supabase.from("transactions").update({ valor: v, data, descricao, partner_id: partnerId || null, ...(despesa.pago ? {} : { vencimento: vencimento || data }) }).eq("id", despesa.id).select("id").single());
        } else if (despesa && (!lancar || !v)) {
          await run(supabase.from("transactions").delete().eq("id", despesa.id).select("id").single());
        } else if (!despesa && lancar && v && v > 0) {
          await run(supabase.from("transactions").insert({ farm_id: farmId, tipo: "despesa", categoria: categoriaDaCompra(it), descricao, valor: v, data, partner_id: partnerId || null, stock_move_id: mov.id, pago: false, vencimento: vencimento || data }));
        }
      }
      return;
    }
    const m = (await run(
      supabase.from("stock_moves").insert({ farm_id: farmId, item_id: item, data, tipo, quantidade: q, valor_total: v, lot_id: tipo === "saida" && lado === "animais" ? lotId || null : null, partner_id: tipo === "entrada" ? partnerId || null : null, observacao: obs.trim() || null }).select("id").single(),
    )) as { id: string };
    if (tipo === "entrada" && lancar && gestor && v && v > 0) {
      await run(supabase.from("transactions").insert({ farm_id: farmId, tipo: "despesa", categoria: categoriaDaCompra(it), descricao: `Compra: ${it?.nome ?? "item"} (${fmtNum(q, 2)} ${it?.unidade ?? ""})`, valor: v, data, partner_id: partnerId || null, stock_move_id: m.id, pago: false, vencimento: vencimento || data }));
    }
  }, onClose);

  return (
    <Modal open={open} onClose={onClose} title={editando ? `Editar ${mov!.tipo === "entrada" ? "entrada" : mov!.tipo === "saida" ? "saída" : "ajuste"}` : "Movimentar estoque"}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar</button></>}>
      <div className="space-y-3">
        {!editando && <Segment value={tipo} onChange={setTipo} options={[["entrada", "Entrada"], ["saida", "Saída"], ["ajuste", "Ajuste de inventário"]]} />}
        <Field label="Item" hint={item ? `Em estoque agora: ${fmtNum(saldo + efeitoAntigo, 2)} ${it?.unidade ?? ""}` : undefined}>
          {editando ? <input className="input" value={it ? `${it.nome} (${it.unidade})` : ""} disabled /> : <StockItemSelect value={item} onChange={setItem} filtro={(i) => (i.destino ?? "animais") === lado} />}
        </Field>
        <Grid>
          <Field label={tipo === "ajuste" ? "Diferença" : "Quantidade"} hint={tipo === "ajuste" ? "Positivo soma, negativo tira. Use depois de contar o estoque." : undefined}><NumInput value={qtd} onChange={setQtd} suffix={it?.unidade} aria-invalid={falta} /></Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        </Grid>
        {tipo === "entrada" && (
          <>
            <Grid>
              <Field label="Valor total da compra" hint={parseNum(valor) && parseNum(qtd) ? `${fmtBRL(parseNum(valor)! / parseNum(qtd)!)} por ${it?.unidade ?? "unidade"}` : undefined}><NumInput value={valor} onChange={setValor} suffix="R$" /></Field>
              <Field label="Fornecedor"><PartnerSelect value={partnerId} onChange={setPartnerId} tipoNovo="fornecedor" /></Field>
            </Grid>
            {gestor && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lancar} onChange={(e) => setLancar(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" /> {editando && despesa ? "Manter a despesa no financeiro (desmarcar apaga a despesa)" : "Lançar a compra no financeiro como conta a pagar"}</label>}
            {gestor && lancar && (!despesa || !despesa.pago) && (
              <Field label="Vencimento" hint="Entra em Financeiro como A PAGAR. Só conta como paga depois de marcar como paga lá.">
                <input type="date" className="input" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
              </Field>
            )}
            {gestor && despesa?.pago && <p className="text-xs text-stone-500">Esta compra já está marcada como paga no Financeiro.</p>}
          </>
        )}
        {falta && <p className="text-xs text-red-700">Passa do que tem no estoque ({fmtNum(Math.max(0, saldo), 2)} {it?.unidade}). O saldo não pode ficar negativo.</p>}
        {tipo === "saida" && lado === "animais" && <Field label="Usado no lote (opcional)"><LotSelect value={lotId} onChange={setLotId} vazio="Nenhum" /></Field>}
        <Field label="Observações"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

/** Categoria da despesa no financeiro pela categoria do item comprado. */
function categoriaDaCompra(it: StockItem | undefined): string {
  if (!it) return "outros";
  if (it.destino === "pastos") return "pastagem";
  return it.categoria === "sanidade" ? "sanidade" : it.categoria === "nutricao" ? "nutricao" : it.categoria === "combustivel" ? "combustiveis_lubrificantes" : "outros";
}
