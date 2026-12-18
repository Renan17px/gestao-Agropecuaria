import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, Lock, Plus, Wallet } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useBankAccounts, useFarmMutation, useFarmQuery, useLots, usePartners, useSettings, DEFAULT_SETTINGS, type Transaction } from "@/lib/db";
import { useLotFinance, useLotStats } from "@/lib/lotes";
import { addDays, fmtBRL, fmtData, fmtMes, fmtNum, hoje, isoDate, parseDate, parseNum } from "@/lib/format";
import { CATS_DESPESA, CATS_RECEITA, LANC_CAT_DICA, LANC_CAT_LABEL, arrobas, resultadoLote, type CategoriaLanc, type TipoLanc } from "@/lib/pecuaria";
import { baixarCsv } from "@/lib/csv";
import { Badge, Bars, EmptyState, ErrorNote, Field, Grid, Loading, Modal, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { LotSelect, NumInput, PartnerSelect } from "@/components/selects";
import { Segment } from "@/forms/rebanho";
import { BaixaModal, ContaSelect, Contas, useContaPadrao } from "@/pages/financeiro/contas";

type Aba = "lancamentos" | "contas" | "resumo" | "lotes";

function inicioMes(s: string) {
  return s.slice(0, 7) + "-01";
}
function somaMeses(s: string, n: number) {
  const d = parseDate(s);
  return isoDate(new Date(d.getFullYear(), d.getMonth() + n, 1));
}

export function Financeiro() {
  const { current } = useFarm();
  const [params, setParams] = useSearchParams();
  const aba = (params.get("aba") as Aba) || "lancamentos";
  const [modal, setModal] = useState<Transaction | "novo" | null>(null);

  if (!canManageMembers(current?.role))
    return (
      <div className="mx-auto max-w-xl">
        <EmptyState icon={<Lock className="h-9 w-9" />} title="O financeiro é só para dono e gerente" text="Peça ao dono da fazenda para mudar seu papel em Configurações, se precisar ver os números." />
      </div>
    );

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Financeiro"
        description="Receitas e despesas da fazenda, contas bancárias, o que falta pagar e receber e o resultado de cada lote."
        actions={<button className="btn-primary" onClick={() => setModal("novo")}><Plus className="h-4 w-4" /> Novo lançamento</button>}
      />
      <Tabs value={aba} onChange={(v) => setParams({ aba: v }, { replace: true })} tabs={[{ id: "lancamentos", label: "Lançamentos" }, { id: "contas", label: "Contas bancárias" }, { id: "resumo", label: "Resumo do ano" }, { id: "lotes", label: "Resultado por lote" }]} />
      {aba === "lancamentos" && <Lancamentos onEdit={setModal} onNovo={() => setModal("novo")} />}
      {aba === "contas" && <Contas />}
      {aba === "resumo" && <Resumo />}
      {aba === "lotes" && <PorLote />}
      <LancamentoModal open={modal !== null} onClose={() => setModal(null)} tx={modal === "novo" ? null : modal} />
    </div>
  );
}

function Lancamentos({ onEdit, onNovo }: { onEdit: (t: Transaction) => void; onNovo: () => void }) {
  const lots = useLots(false);
  const partners = usePartners();
  const contas = useBankAccounts();
  const [mes, setMes] = useState(inicioMes(hoje()));
  const [tipo, setTipo] = useState<"" | TipoLanc>("");
  const [conta, setConta] = useState("");
  const [baixa, setBaixa] = useState<Transaction | null>(null);
  const fim = somaMeses(mes, 1);
  const q = useFarmQuery<Transaction[]>("transactions", (f) =>
    supabase.from("transactions").select("*").eq("farm_id", f).gte("data", mes).lt("data", fim).order("data", { ascending: false }).order("created_at", { ascending: false }),
  [mes]);
  const abertos = useFarmQuery<Transaction[]>("transactions-abertos", (f) =>
    supabase.from("transactions").select("*").eq("farm_id", f).eq("pago", false).order("vencimento", { nullsFirst: false }).order("data").limit(1000),
  );
  const rows = (q.data ?? []).filter((t) => (!tipo || t.tipo === tipo) && (!conta || (conta === "sem" ? !t.account_id : t.account_id === conta)));
  const rec = (q.data ?? []).filter((t) => t.tipo === "receita").reduce((s, t) => s + Number(t.valor), 0);
  const desp = (q.data ?? []).filter((t) => t.tipo === "despesa").reduce((s, t) => s + Number(t.valor), 0);
  const lotMap = byId(lots.data);
  const parMap = byId(partners.data);
  const contaMap = byId(contas.data);
  const aPagar = (abertos.data ?? []).filter((t) => t.tipo === "despesa");
  const aReceber = (abertos.data ?? []).filter((t) => t.tipo === "receita");

  function exportar() {
    baixarCsv(`financeiro-${mes.slice(0, 7)}`, ["Data", "Tipo", "Categoria", "Descrição", "Valor (R$)", "Conta", "Lote", "Parceiro", "Pago", "Vencimento", "Data do pagamento"], rows.map((t) => [fmtData(t.data), t.tipo === "receita" ? "Receita" : "Despesa", LANC_CAT_LABEL[t.categoria] ?? t.categoria, t.descricao, Number(t.valor), t.account_id ? contaMap.get(t.account_id)?.nome : "", t.lot_id ? lotMap.get(t.lot_id)?.nome : "", t.partner_id ? parMap.get(t.partner_id)?.nome : "", t.pago ? "sim" : "não", fmtData(t.vencimento), fmtData(t.data_pagamento)]));
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <EmAberto titulo="Contas a pagar" vazio="Nenhuma conta a pagar em aberto." rows={aPagar} parMap={parMap} onBaixa={setBaixa} onEdit={onEdit} loading={abertos.isLoading} />
        <EmAberto titulo="A receber" vazio="Nenhum valor em aberto para receber." rows={aReceber} parMap={parMap} onBaixa={setBaixa} onEdit={onEdit} loading={abertos.isLoading} receita />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white">
          <button className="p-2 hover:bg-stone-50" onClick={() => setMes(somaMeses(mes, -1))} aria-label="Mês anterior"><ChevronLeft className="h-4 w-4" /></button>
          <span className="min-w-[9.5rem] text-center text-sm font-medium">{fmtMes(mes)}</span>
          <button className="p-2 hover:bg-stone-50" onClick={() => setMes(somaMeses(mes, 1))} aria-label="Próximo mês"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <Segment value={tipo} onChange={setTipo} options={[["", "Tudo"], ["receita", "Receitas"], ["despesa", "Despesas"]]} />
        {(contas.data?.length ?? 0) > 0 && (
          <select className="input w-auto" value={conta} onChange={(e) => setConta(e.target.value)} aria-label="Filtrar por conta">
            <option value="">Todas as contas</option>
            {contas.data!.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            <option value="sem">Sem conta marcada</option>
          </select>
        )}
        <button className="btn-secondary ml-auto" onClick={exportar} disabled={!rows.length}><Download className="h-4 w-4" /> Exportar CSV</button>
      </div>

      <Panel>
        <div className="grid grid-cols-3 gap-5">
          <Stat label="Receitas" value={fmtBRL(rec)} tone="pasto" />
          <Stat label="Despesas" value={fmtBRL(desp)} />
          <Stat label="Saldo do mês" value={fmtBRL(rec - desp)} tone={rec - desp < 0 ? "perigo" : "pasto"} />
        </div>
      </Panel>

      <ErrorNote error={q.error || abertos.error} />
      <Panel flush>
        {q.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Data</th><th>Descrição</th><th className="hidden sm:table-cell">Categoria</th><th className="hidden lg:table-cell">Conta</th><th className="hidden md:table-cell">Lote</th><th className="num">Valor</th></tr>}
            empty={rows.length === 0 && <EmptyState icon={<Wallet className="h-8 w-8" />} title={`Nada lançado em ${fmtMes(mes).toLowerCase()}`} text="Compras e vendas de animais e entradas de estoque podem ser lançadas aqui direto da tela onde você registra." action={<button className="btn-primary" onClick={onNovo}>Novo lançamento</button>} />}
          >
            {rows.map((t) => (
              <tr key={t.id} className="clicavel" onClick={() => onEdit(t)}>
                <td className="whitespace-nowrap">{fmtData(t.data)}</td>
                <td>
                  {t.descricao}
                  {!t.pago && <span className="ml-2"><Badge tone="alerta">{t.tipo === "receita" ? "a receber" : "a pagar"}</Badge></span>}
                  {t.partner_id && <span className="block text-xs text-stone-500">{parMap.get(t.partner_id)?.nome}</span>}
                </td>
                <td className="hidden text-stone-600 sm:table-cell">{LANC_CAT_LABEL[t.categoria] ?? t.categoria}</td>
                <td className="hidden text-stone-600 lg:table-cell">{t.account_id ? contaMap.get(t.account_id)?.nome : "—"}</td>
                <td className="hidden text-stone-600 md:table-cell">{t.lot_id ? lotMap.get(t.lot_id)?.nome : "—"}</td>
                <td className={`num numero-sm ${t.tipo === "receita" ? "text-[#3f6a1f]" : ""}`}>{t.tipo === "despesa" ? "−" : "+"}{fmtBRL(Number(t.valor))}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <BaixaModal tx={baixa} onClose={() => setBaixa(null)} />
    </div>
  );
}

/** Lista do que está em aberto (a pagar ou a receber), com total e atrasados. */
function EmAberto({ titulo, vazio, rows, parMap, onBaixa, onEdit, loading, receita = false }: {
  titulo: string; vazio: string; rows: Transaction[]; parMap: Map<string, { nome: string }>;
  onBaixa: (t: Transaction) => void; onEdit: (t: Transaction) => void; loading: boolean; receita?: boolean;
}) {
  const [todos, setTodos] = useState(false);
  const h = hoje();
  const total = rows.reduce((s, t) => s + Number(t.valor), 0);
  const atrasado = rows.filter((t) => t.vencimento && t.vencimento < h).reduce((s, t) => s + Number(t.valor), 0);
  const mostra = todos ? rows : rows.slice(0, 6);
  return (
    <Panel flush className="min-w-0" title={
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h2 className="text-sm font-semibold">{titulo}</h2>
        <span className={`numero-sm ${receita ? "text-[#3f6a1f]" : ""}`}>{fmtBRL(total)}</span>
        {atrasado > 0 && <span className="text-xs text-red-700">{fmtBRL(atrasado)} {receita ? "atrasado" : "vencido"}</span>}
      </div>
    }>
      {loading ? <Loading /> : rows.length === 0 ? <p className="px-4 py-4 text-sm text-stone-500">{vazio}</p> : (
        <ul className="divide-y divide-stone-100">
          {mostra.map((t) => {
            const venceu = !!t.vencimento && t.vencimento < h;
            const logo = !!t.vencimento && !venceu && t.vencimento <= addDays(h, 7);
            return (
              <li key={t.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <button className="min-w-0 flex-1 text-left hover:underline" onClick={() => onEdit(t)}>
                  <span className="block truncate">{t.descricao}</span>
                  <span className="block truncate text-xs text-stone-500">
                    <span className={`sm:hidden ${venceu ? "text-red-700" : ""}`}>{t.vencimento ? `${venceu ? "venceu" : "vence"} ${fmtData(t.vencimento)}` : "sem vencimento"}{t.partner_id && " · "}</span>
                    {t.partner_id && parMap.get(t.partner_id)?.nome}
                  </span>
                </button>
                <span className="hidden shrink-0 sm:inline">
                  {t.vencimento
                    ? <Badge tone={venceu ? "perigo" : logo ? "alerta" : "neutro"}>{venceu ? "venceu" : "vence"} {fmtData(t.vencimento)}</Badge>
                    : <Badge>sem vencimento</Badge>}
                </span>
                <span className="numero-sm shrink-0 text-right sm:w-28">{fmtBRL(Number(t.valor))}</span>
                <button className="btn-secondary btn-sm shrink-0" onClick={() => onBaixa(t)}>{receita ? "Recebido" : "Pago"}</button>
              </li>
            );
          })}
          {rows.length > 6 && (
            <li className="px-4 py-2 text-center">
              <button className="text-sm text-stone-600 underline" onClick={() => setTodos(!todos)}>{todos ? "Mostrar menos" : `Ver todos (${rows.length})`}</button>
            </li>
          )}
        </ul>
      )}
    </Panel>
  );
}

function Resumo() {
  const desde = somaMeses(inicioMes(hoje()), -11);
  const q = useFarmQuery<Pick<Transaction, "data" | "tipo" | "categoria" | "valor">[]>("transactions-ano", (f) =>
    supabase.from("transactions").select("data, tipo, categoria, valor").eq("farm_id", f).gte("data", desde).limit(50000),
  );
  const meses = useMemo(() => {
    const m: Array<{ mes: string; rec: number; desp: number }> = [];
    for (let i = 0; i < 12; i++) m.push({ mes: somaMeses(desde, i), rec: 0, desp: 0 });
    for (const t of q.data ?? []) {
      const x = m.find((y) => y.mes === inicioMes(t.data));
      if (!x) continue;
      if (t.tipo === "receita") x.rec += Number(t.valor);
      else x.desp += Number(t.valor);
    }
    return m;
  }, [q.data, desde]);
  const porCat = useMemo(() => {
    const m = new Map<CategoriaLanc, number>();
    for (const t of q.data ?? []) if (t.tipo === "despesa") m.set(t.categoria, (m.get(t.categoria) ?? 0) + Number(t.valor));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [q.data]);
  const max = Math.max(1, ...meses.flatMap((m) => [m.rec, m.desp]));
  const totRec = meses.reduce((s, m) => s + m.rec, 0);
  const totDesp = meses.reduce((s, m) => s + m.desp, 0);

  if (q.isLoading) return <Loading />;
  return (
    <div className="space-y-5">
      <Panel>
        <div className="grid grid-cols-3 gap-5">
          <Stat label="Receitas em 12 meses" value={fmtBRL(totRec)} tone="pasto" />
          <Stat label="Despesas em 12 meses" value={fmtBRL(totDesp)} />
          <Stat label="Resultado" value={fmtBRL(totRec - totDesp)} tone={totRec - totDesp < 0 ? "perigo" : "pasto"} />
        </div>
      </Panel>
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Panel title="Mês a mês" actions={<span className="flex items-center gap-3 text-xs text-stone-500"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-pasto" /> receitas</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-carvao" /> despesas</span></span>}>
          <div className="flex h-48 items-end gap-1.5" role="img" aria-label="Receitas e despesas por mês">
            {meses.map((m) => (
              <div key={m.mes} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${fmtMes(m.mes)}: receitas ${fmtBRL(m.rec)}, despesas ${fmtBRL(m.desp)}`}>
                <div className="flex h-full w-full items-end justify-center gap-0.5">
                  <span className="w-1/2 max-w-3 rounded-t-sm bg-pasto" style={{ height: `${(m.rec / max) * 100}%` }} />
                  <span className="w-1/2 max-w-3 rounded-t-sm bg-carvao" style={{ height: `${(m.desp / max) * 100}%` }} />
                </div>
                <span className="text-[0.6875rem] text-stone-500">{parseDate(m.mes).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")}</span>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Para onde foi o dinheiro">
          {porCat.length ? <Bars rows={porCat.map(([c, v]) => ({ label: LANC_CAT_LABEL[c] ?? c, value: v, tone: "carvao" as const }))} format={(n) => fmtBRL(n)} /> : <p className="text-sm text-stone-500">Nenhuma despesa nos últimos 12 meses.</p>}
        </Panel>
      </div>
    </div>
  );
}

function PorLote() {
  const lots = useLots(false);
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const { stats } = useLotStats();
  const { fin, isLoading } = useLotFinance();
  if (isLoading || lots.isLoading) return <Loading />;
  const linhas = (lots.data ?? [])
    .map((l) => {
      const f = fin.get(l.id) ?? { despesas: 0, receitas: 0, trato: 0, tratoKg: 0 };
      const s = stats.get(l.id);
      const custos = f.despesas + f.trato;
      const arr = arrobas(s?.pesoTotal ?? null, cfg.rendimento_carcaca_pct);
      const valorRebanho = arr && cfg.preco_arroba ? arr * cfg.preco_arroba : null;
      const r = resultadoLote(f.receitas + (valorRebanho ?? 0), custos, s?.cabecas || 0, arr);
      return { l, f, s, custos, arr, valorRebanho, r };
    })
    .filter((x) => x.l.ativo || x.custos > 0 || x.f.receitas > 0);

  function exportar() {
    baixarCsv("resultado-por-lote", ["Lote", "Cabeças", "Despesas (R$)", "Trato estimado (R$)", "Receitas (R$)", "Rebanho a preço de arroba (R$)", "Resultado (R$)", "Por cabeça (R$)", "Por arroba (R$)"], linhas.map((x) => [x.l.nome, x.s?.cabecas ?? 0, x.f.despesas, Math.round(x.f.trato * 100) / 100, x.f.receitas, x.valorRebanho !== null ? Math.round(x.valorRebanho * 100) / 100 : null, Math.round(x.r.resultado * 100) / 100, x.r.porCabeca !== null ? Math.round(x.r.porCabeca * 100) / 100 : null, x.r.porArroba !== null ? Math.round(x.r.porArroba * 100) / 100 : null]));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm text-stone-600">
          Custos = despesas lançadas no lote + trato (pelo custo médio do estoque). Receitas = vendas lançadas no lote
          {cfg.preco_arroba ? <> + o rebanho atual a {fmtBRL(cfg.preco_arroba)}/@ ({fmtNum(cfg.rendimento_carcaca_pct, 0)}% de rendimento)</> : <>. Informe o preço da arroba em <Link to="/configuracoes" className="underline">Configurações</Link> para incluir o valor do rebanho que ainda está no Pasto</>}.
        </p>
        <button className="btn-secondary" onClick={exportar} disabled={!linhas.length}><Download className="h-4 w-4" /> Exportar CSV</button>
      </div>
      <Panel flush>
        <Table
          head={<tr><th>Lote</th><th className="num">Cabeças</th><th className="num">Custos</th><th className="num">Receitas</th><th className="num">Resultado</th><th className="num hidden sm:table-cell">Por cabeça</th><th className="num hidden sm:table-cell">Por arroba</th></tr>}
          empty={linhas.length === 0 && <EmptyState title="Nenhum lote com valores" text="Lance despesas e receitas escolhendo o lote para ver o resultado de cada um." />}
        >
          {linhas.map(({ l, f, s, custos, valorRebanho, r }) => (
            <tr key={l.id}>
              <td><Link to={`/lotes/${l.id}`} className="font-medium hover:underline">{l.nome}</Link>{!l.ativo && <span className="ml-2"><Badge>encerrado</Badge></span>}</td>
              <td className="num">{s?.cabecas ?? 0}</td>
              <td className="num" title={`Despesas ${fmtBRL(f.despesas)} + trato ${fmtBRL(f.trato)}`}>{fmtBRL(custos)}</td>
              <td className="num" title={valorRebanho ? `Vendas ${fmtBRL(f.receitas)} + rebanho ${fmtBRL(valorRebanho)}` : undefined}>{fmtBRL(f.receitas + (valorRebanho ?? 0))}</td>
              <td className={`num numero-sm ${r.resultado < 0 ? "text-red-700" : "text-[#3f6a1f]"}`}>{fmtBRL(r.resultado)}</td>
              <td className="num hidden sm:table-cell">{fmtBRL(r.porCabeca)}</td>
              <td className="num hidden sm:table-cell">{fmtBRL(r.porArroba)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

function LancamentoModal({ open, onClose, tx }: { open: boolean; onClose: () => void; tx: Transaction | null }) {
  const [tipo, setTipo] = useState<TipoLanc>("despesa");
  const [categoria, setCategoria] = useState<CategoriaLanc>("nutricao");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje());
  const [pago, setPago] = useState(true);
  const [venc, setVenc] = useState("");
  const [lotId, setLotId] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [contaId, setContaId] = useState("");
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const contaPadrao = useContaPadrao();
  const contasQ = useBankAccounts();
  const temContas = (contasQ.data ?? []).some((c) => c.ativo);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setTipo(tx?.tipo ?? "despesa");
    setCategoria(tx?.categoria ?? "nutricao");
    setDescricao(tx?.descricao ?? "");
    setValor(tx ? String(tx.valor).replace(".", ",") : "");
    setData(tx?.data ?? hoje());
    setPago(tx?.pago ?? true);
    setVenc(tx?.vencimento ?? "");
    setLotId(tx?.lot_id ?? "");
    setPartnerId(tx?.partner_id ?? "");
    setContaId(tx ? tx.account_id ?? "" : contaPadrao);
    setObs(tx?.observacao ?? "");
  }, [open, tx]);

  const base = tipo === "receita" ? CATS_RECEITA : CATS_DESPESA;
  // Categoria antiga de um lançamento já salvo continua aparecendo para não sumir na edição.
  const cats = tx && tx.tipo === tipo && !base.includes(tx.categoria) ? [...base, tx.categoria] : base;
  useEffect(() => { if (!cats.includes(categoria)) setCategoria(cats[0]); }, [tipo]); // eslint-disable-line react-hooks/exhaustive-deps

  const salvar = useFarmMutation(async (_: void, farmId) => {
    const v = parseNum(valor);
    if (!v || v <= 0) throw new Error("Informe o valor.");
    if (!descricao.trim()) throw new Error("Escreva uma descrição.");
    const campos = { tipo, categoria, descricao: descricao.trim(), valor: v, data, pago, data_pagamento: pago ? tx?.data_pagamento ?? data : null, vencimento: venc || null, lot_id: lotId || null, partner_id: partnerId || null, account_id: contaId || null, observacao: obs.trim() || null };
    if (tx) await run(supabase.from("transactions").update(campos).eq("id", tx.id));
    else await run(supabase.from("transactions").insert({ ...campos, farm_id: farmId }));
  }, onClose);
  const excluir = useFarmMutation(async () => { await run(supabase.from("transactions").delete().eq("id", tx!.id).select("id").single()); }, onClose);

  return (
    <Modal open={open} onClose={onClose} title={tx ? "Editar lançamento" : "Novo lançamento"}
      footer={<>
        {tx && <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar este lançamento?") && excluir.mutate(undefined, { onError: setErr })}>Apagar</button>}
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar lançamento</button>
      </>}>
      <div className="space-y-3">
        <Segment value={tipo} onChange={setTipo} options={[["despesa", "Despesa"], ["receita", "Receita"]]} />
        <Grid>
          <Field label="Valor"><NumInput value={valor} onChange={setValor} suffix="R$" /></Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        </Grid>
        <Field label="Descrição"><input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={tipo === "despesa" ? "Salário do vaqueiro" : "Venda de 20 bois"} /></Field>
        <Grid>
          <Field label="Categoria">
            <select className="input" value={categoria} onChange={(e) => setCategoria(e.target.value as CategoriaLanc)}>
              {cats.map((c) => <option key={c} value={c}>{LANC_CAT_LABEL[c] ?? c}</option>)}
            </select>
            {LANC_CAT_DICA[categoria] && <span className="mt-1 block text-xs text-stone-500">{LANC_CAT_DICA[categoria]}</span>}
          </Field>
          <Field label={tipo === "despesa" ? (pago ? "Saiu da conta" : "Vai sair da conta") : (pago ? "Entrou na conta" : "Vai entrar na conta")} hint={temContas ? undefined : <>Cadastre as contas na aba Contas bancárias.</>}>
            <ContaSelect value={contaId} onChange={setContaId} />
          </Field>
          <Field label="Lote" hint="Entra no resultado do lote."><LotSelect value={lotId} onChange={setLotId} vazio="Da fazenda toda" /></Field>
          <Field label={tipo === "despesa" ? "Fornecedor" : "Cliente"}><PartnerSelect value={partnerId} onChange={setPartnerId} tipoNovo={tipo === "despesa" ? "fornecedor" : "comprador"} /></Field>
          <Field label="Vencimento"><input type="date" className="input" value={venc} onChange={(e) => setVenc(e.target.value)} /></Field>
        </Grid>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pago} onChange={(e) => setPago(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" /> {tipo === "despesa" ? "Já foi pago" : "Já foi recebido"}</label>
        <Field label="Observações"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
