import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDownLeft, ArrowUpRight, Check, Download, Wallet } from "lucide-react";
import { Bars, Badge, EmptyState, ErrorNote, Field, Loading, Modal, PageHeader, Panel, Table, Tabs, confirmar } from "@/components/ui";
import { usePode } from "@/farm/FarmProvider";
import { byId } from "@/lib/db";
import { fmtBRL, fmtData, hoje } from "@/lib/format";
import { baixarCsv } from "@/lib/csv";
import { Dinheiro, Inteiro } from "./campos";
import {
  useAbastecimentosAbertos, useAbastecimentosPeriodo, useApagar, useCaminhoes, useFretes, useFretesCaixa, useFretesPendentes,
  useGastosAbertos, useGastosCaixa, useInserirLancamentos, useLancamentos, useLancamentosAbertos, useMotoristas, useSalvar,
} from "./dados";
import { Placa, SeletorMes, fmt2, limitesMes, useMes } from "./comuns";
import {
  confirmacao, movimentoAbastecimento, movimentoGasto, movimentoLancamento, movimentosDoFrete, porCategoria, totaisDoMes, vencimentosMensais,
  type Movimento,
} from "./financeiro";
import { CATEGORIAS_ENTRADA, CATEGORIAS_SAIDA, type Frete, type Lancamento, type TipoLancamento } from "./tipos";

type Rascunho = Omit<Lancamento, "id" | "farm_id"> & { id?: string; pago: boolean; nParcelas: number | null };

const ORIGEM: Record<Movimento["origem"], string> = { frete: "Frete", abastecimento: "Diesel", gasto: "Gasto do caminhão", lancamento: "Lançamento" };

export function Financeiro() {
  const edita = usePode().editar("frete");
  const [mes, setMes] = useMes();
  const [cam, setCam] = useState("");
  const [aba, setAba] = useState<"extrato" | "pagar" | "receber">("extrato");
  const [edit, setEdit] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [quitando, setQuitando] = useState<{ m: Movimento; data: string } | null>(null);
  const { de, ate } = limitesMes(mes);
  const hj = hoje();

  const caminhoes = useCaminhoes();
  const motoristas = useMotoristas();
  const fretesQ = useFretesCaixa(de, ate);
  const abastQ = useAbastecimentosPeriodo(de, ate);
  const gastosQ = useGastosCaixa(de, ate);
  const lancQ = useLancamentos(de, ate);
  const abertosQ = useLancamentosAbertos();
  const fretesPendQ = useFretesPendentes();
  const abastPendQ = useAbastecimentosAbertos();
  const gastosPendQ = useGastosAbertos();
  const todosFretes = useFretes();
  const freteMap = byId(todosFretes.data);
  const camMap = byId(caminhoes.data);
  const motMap = byId(motoristas.data);
  const doFrete = (f: Frete) => movimentosDoFrete(f, f.motorista_id ? motMap.get(f.motorista_id)?.nome : undefined);

  const doCaminhao = (m: Movimento) => !cam || m.caminhao_id === cam;

  // Movimentos do mês (realizados e previstos para este mês)
  const movs = useMemo(() => {
    const m: Movimento[] = [
      ...(fretesQ.data ?? []).flatMap(doFrete),
      ...(abastQ.data ?? []).map((a) => movimentoAbastecimento(a, freteMap.get(a.frete_id))),
      ...(gastosQ.data ?? []).map((g) => movimentoGasto(g, g.frete_id ? freteMap.get(g.frete_id) : undefined)),
      ...(lancQ.data ?? []).map(movimentoLancamento),
    ];
    return m.filter((x) => doCaminhao(x) && x.data >= de && x.data <= ate).sort((a, b) => a.data.localeCompare(b.data) || (a.tipo === b.tipo ? 0 : a.tipo === "entrada" ? -1 : 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fretesQ.data, abastQ.data, gastosQ.data, lancQ.data, todosFretes.data, motoristas.data, cam, de, ate]);
  const t = totaisDoMes(movs, de, ate);

  // Contas abertas de qualquer mês
  const abertas = useMemo(() => {
    const m: Movimento[] = [
      ...(abertosQ.data ?? []).map(movimentoLancamento),
      ...(fretesPendQ.data ?? []).flatMap(doFrete),
      ...(abastPendQ.data ?? []).map((a) => movimentoAbastecimento(a, freteMap.get(a.frete_id))),
      ...(gastosPendQ.data ?? []).map((g) => movimentoGasto(g, g.frete_id ? freteMap.get(g.frete_id) : undefined)),
    ];
    return m.filter((x) => !x.pago && doCaminhao(x)).sort((a, b) => a.data.localeCompare(b.data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abertosQ.data, fretesPendQ.data, abastPendQ.data, gastosPendQ.data, todosFretes.data, motoristas.data, cam]);
  const aPagar = abertas.filter((m) => m.tipo === "saida");
  const aReceber = abertas.filter((m) => m.tipo === "entrada");
  const vencidoPagar = aPagar.filter((m) => m.data < hj).reduce((s, m) => s + m.valor, 0);

  const salvar = useSalvar<Partial<Lancamento> & { id?: string }>("frete_lancamentos", () => setEdit(null));
  const inserir = useInserirLancamentos(() => setEdit(null));
  const apagar = useApagar("frete_lancamentos", () => setEdit(null));
  const confirmarFrete = useSalvar<Record<string, unknown> & { id: string }>("fretes");
  const confirmarAbast = useSalvar<Record<string, unknown> & { id: string }>("frete_abastecimentos");
  const confirmarGasto = useSalvar<Record<string, unknown> & { id: string }>("frete_gastos");
  const confirmarLanc = useSalvar<Record<string, unknown> & { id: string }>("frete_lancamentos");
  const porTabela = { fretes: confirmarFrete, frete_abastecimentos: confirmarAbast, frete_gastos: confirmarGasto, frete_lancamentos: confirmarLanc };
  const confirmando = Object.values(porTabela).some((x) => x.isPending);
  const erroConfirmar = Object.values(porTabela).map((x) => x.error).find(Boolean);

  const carregando = fretesQ.isLoading || abastQ.isLoading || gastosQ.isLoading || lancQ.isLoading;
  const erroQ = fretesQ.error || abastQ.error || gastosQ.error || lancQ.error || abertosQ.error || fretesPendQ.error || abastPendQ.error || gastosPendQ.error;

  const novo = (tipo: TipoLancamento): Rascunho => ({
    tipo, categoria: tipo === "saida" ? CATEGORIAS_SAIDA[0] : CATEGORIAS_ENTRADA[0], descricao: "", valor: 0,
    vencimento: hj, pago_em: null, caminhao_id: cam || null, motorista_id: null, grupo: null, parcela: null, parcelas: null,
    pago: false, nParcelas: null,
  });
  const abrir = (l: Lancamento) => { setErro(null); setEdit({ ...l, pago: !!l.pago_em, nParcelas: null }); };

  function enviar() {
    if (!edit) return;
    if (!edit.valor) return setErro("Informe o valor.");
    if (!edit.vencimento) return setErro(edit.pago ? "Informe a data." : "Informe o vencimento.");
    const n = edit.nParcelas ?? 1;
    if (n < 1 || n > 120) return setErro("As parcelas vão de 1 a 120.");
    setErro(null);
    const { pago, nParcelas: _np, id, ...resto } = edit;
    void _np;
    const base = { ...resto, descricao: resto.descricao.trim(), pago_em: pago ? (edit.pago_em || edit.vencimento) : null };
    if (id) return salvar.mutate({ ...base, id });
    if (n === 1) return inserir.mutate([{ ...base, grupo: null, parcela: null, parcelas: null }]);
    const grupo = crypto.randomUUID();
    // Só a primeira parcela pode já estar paga; as demais ficam como contas futuras.
    inserir.mutate(vencimentosMensais(edit.vencimento, n).map((v, i) => ({
      ...base, vencimento: v, pago_em: i === 0 ? base.pago_em : null, grupo, parcela: i + 1, parcelas: n,
    })));
  }

  /** Confirma (com a data) ou desfaz (null) o pagamento ou recebimento de um movimento. */
  function quitar(m: Movimento, data: string | null) {
    if (!data && !confirmar(`Voltar "${m.categoria}" de ${fmtBRL(m.valor)} para ${m.tipo === "saida" ? "contas a pagar" : "a receber"}?`)) return;
    porTabela[m.alvo.tabela].mutate({ id: m.alvo.id, ...confirmacao(m, data) }, { onSuccess: () => setQuitando(null) });
  }

  const exportar = () =>
    baixarCsv(`financeiro-transporte-${mes}`, ["Data", "Situação", "Tipo", "Categoria", "Descrição", "Origem", "Caminhão", "Entrada (R$)", "Saída (R$)"],
      movs.map((m) => [fmtData(m.data), m.pago ? (m.tipo === "entrada" ? "Recebido" : "Pago") : "Previsto", m.tipo === "entrada" ? "Entrada" : "Saída", m.categoria, m.descricao, ORIGEM[m.origem], m.caminhao_id ? camMap.get(m.caminhao_id)?.placa : "", m.tipo === "entrada" ? m.valor : "", m.tipo === "saida" ? m.valor : ""]));

  const falta = t.saldo < 0;
  const saidasCat = porCategoria(movs.filter((m) => m.pago), "saida").map((r) => ({ ...r, tone: "carvao" as const }));
  const entradasCat = porCategoria(movs.filter((m) => m.pago), "entrada").map((r) => ({ ...r, tone: "pasto" as const }));

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Financeiro"
        description="O dinheiro do transporte pela data em que entrou ou saiu. Fretes, diesel e gastos do caminhão chegam aqui como pendentes e só contam no saldo depois que você confirma o pagamento ou o recebimento."
        actions={edita && <>
          <button className="btn-secondary" onClick={() => { setErro(null); setEdit(novo("entrada")); }}><ArrowDownLeft className="h-4 w-4" /> Lançar entrada</button>
          <button className="btn-primary" onClick={() => { setErro(null); setEdit(novo("saida")); }}><ArrowUpRight className="h-4 w-4" /> Lançar gasto</button>
        </>}
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SeletorMes mes={mes} onChange={setMes} />
        <select className="input w-auto" value={cam} onChange={(e) => setCam(e.target.value)} aria-label="Caminhão">
          <option value="">Frota toda</option>
          {caminhoes.data?.map((c) => <option key={c.id} value={c.id}>{c.placa}</option>)}
        </select>
        <button className="btn-secondary ml-auto" disabled={!movs.length} onClick={exportar}><Download className="h-4 w-4" /> Exportar CSV</button>
      </div>
      <ErrorNote error={erroQ || erroConfirmar} />

      {carregando ? <Loading /> : (
        <div className="space-y-5">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <Placa rotulo={falta ? "Saiu mais do que entrou" : "Saldo do mês"} valor={fmtBRL(Math.abs(t.saldo))} sub={`Previsão para o fim do mês: ${fmtBRL(t.previsao)}`} falta={falta} />
            <Panel className="flex-1" flush>
              <dl className="divide-y divide-stone-100 px-4 py-1 text-sm">
                <Linha rotulo="Entrou no mês" valor={fmtBRL(t.entradas)} />
                <Linha rotulo="Saiu no mês" valor={fmtBRL(-t.saidas)} />
                <Linha rotulo="Ainda vai entrar neste mês" valor={fmtBRL(t.aReceber)} fraco />
                <Linha rotulo="Ainda vai sair neste mês" valor={fmtBRL(-t.aPagar)} fraco />
                <Linha rotulo="Previsão do saldo do mês" valor={fmtBRL(t.previsao)} forte tom={t.previsao < 0 ? "falta" : "sobra"} />
              </dl>
            </Panel>
          </div>

          {vencidoPagar > 0 && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900">
              Há {fmtBRL(vencidoPagar)} em contas vencidas e não pagas.{" "}
              <button className="font-semibold underline" onClick={() => setAba("pagar")}>Ver contas a pagar</button>
            </p>
          )}

          <div>
            <Tabs
              value={aba}
              onChange={setAba}
              tabs={[
                { id: "extrato", label: "Extrato do mês", count: movs.length },
                { id: "pagar", label: "Contas a pagar", count: aPagar.length },
                { id: "receber", label: "A receber", count: aReceber.length },
              ]}
            />
            {aba === "extrato" ? (
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
                <Panel flush>
                  <Table
                    head={<tr><th>Data</th><th>Descrição</th><th className="hidden md:table-cell">Origem</th><th className="num">Entrada</th><th className="num">Saída</th>{edita && <th><span className="sr-only">Confirmação</span></th>}</tr>}
                    empty={!movs.length && <EmptyState icon={<Wallet className="h-8 w-8" />} title="Nada neste mês" text="Fretes, diesel e gastos do caminhão aparecem aqui como pendentes. Para parcelas, impostos ou salários, use Lançar gasto." />}
                  >
                    {movs.map((m) => (
                      <tr key={m.chave} className={m.lancamento && edita ? "clicavel" : ""} onClick={() => m.lancamento && edita && abrir(m.lancamento)}>
                        <td className="whitespace-nowrap">{fmtData(m.data)}{!m.pago && <div className="text-xs font-medium text-palha-texto">pendente</div>}</td>
                        <td>
                          <div className="font-medium">{m.categoria}</div>
                          <div className="text-xs text-stone-500">
                            {m.frete ? <Link className="underline" to={`/transportes/fretes/${m.frete.id}`} onClick={(e) => e.stopPropagation()}>{m.descricao}</Link> : m.descricao}
                            {m.caminhao_id && !cam && <>, {camMap.get(m.caminhao_id)?.placa}</>}
                          </div>
                        </td>
                        <td className="hidden md:table-cell text-stone-600">{ORIGEM[m.origem]}</td>
                        <td className={`num ${m.pago ? "text-capim-escuro" : "text-stone-400"}`}>{m.tipo === "entrada" ? fmt2(m.valor) : ""}</td>
                        <td className={`num ${m.pago ? "" : "text-stone-400"}`}>{m.tipo === "saida" ? fmt2(m.valor) : ""}</td>
                        {edita && (
                          <td className="w-0 whitespace-nowrap text-right">
                            {m.pago ? (
                              <button className="text-xs text-stone-500 underline hover:text-stone-800" disabled={confirmando} onClick={(e) => { e.stopPropagation(); quitar(m, null); }}>Desfazer</button>
                            ) : (
                              <button className="btn-secondary btn-sm" disabled={confirmando} onClick={(e) => { e.stopPropagation(); setQuitando({ m, data: hj }); }}>
                                <Check className="h-3.5 w-3.5" /> {m.tipo === "saida" ? "Paguei" : "Recebi"}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                    {movs.length > 0 && (
                      <tr className="font-semibold">
                        <td colSpan={2}>Realizado no mês</td><td className="hidden md:table-cell" />
                        <td className="num text-capim-escuro">{fmt2(t.entradas)}</td><td className="num">{fmt2(t.saidas)}</td>{edita && <td />}
                      </tr>
                    )}
                  </Table>
                </Panel>
                <div className="space-y-5">
                  {entradasCat.length > 0 && <Panel title="Entradas por tipo"><Bars rows={entradasCat} format={fmtBRL} /></Panel>}
                  {saidasCat.length > 0 && <Panel title="Saídas por tipo"><Bars rows={saidasCat} format={fmtBRL} /></Panel>}
                </div>
              </div>
            ) : (
              <Contas
                lista={aba === "pagar" ? aPagar : aReceber}
                tipo={aba === "pagar" ? "saida" : "entrada"}
                hoje={hj}
                edita={edita}
                camMap={camMap}
                onAbrir={abrir}
                onQuitar={(m) => quitar(m, hj)}
                onOutraData={(m) => setQuitando({ m, data: hj })}
                ocupado={confirmando}
              />
            )}
          </div>
        </div>
      )}

      <Modal
        open={!!quitando}
        onClose={() => setQuitando(null)}
        title={quitando?.m.tipo === "entrada" ? "Confirmar recebimento" : "Confirmar pagamento"}
        footer={<>
          <button className="btn-secondary" onClick={() => setQuitando(null)}>Cancelar</button>
          <button className="btn-primary" disabled={confirmando || !quitando?.data} onClick={() => quitando && quitar(quitando.m, quitando.data)}>
            {quitando?.m.tipo === "entrada" ? "Confirmar recebimento" : "Confirmar pagamento"}
          </button>
        </>}
      >
        {quitando && (
          <div className="space-y-3">
            <ErrorNote error={erroConfirmar} />
            <p className="text-sm">
              <span className="font-semibold">{quitando.m.categoria}</span>, {quitando.m.descricao || ORIGEM[quitando.m.origem]}:{" "}
              <span className="numero-sm font-semibold">{fmtBRL(quitando.m.valor)}</span>
            </p>
            <Field label={quitando.m.tipo === "entrada" ? "Recebido em" : "Pago em"} hint="O valor entra no saldo do mês desta data.">
              <input className="input" type="date" value={quitando.data} onChange={(e) => setQuitando({ ...quitando, data: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? (edit.tipo === "entrada" ? "Editar entrada" : "Editar gasto") : edit?.tipo === "entrada" ? "Lançar entrada" : "Lançar gasto"}
        footer={<>
          {edit?.id && <button className="btn-danger mr-auto" onClick={() => confirmar("Excluir este lançamento?") && apagar.mutate(edit.id!)}>Excluir</button>}
          <button className="btn-secondary" onClick={() => setEdit(null)}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending || inserir.isPending} onClick={enviar}>
            {edit && !edit.id && (edit.nParcelas ?? 1) > 1 ? `Lançar ${edit.nParcelas} parcelas` : "Salvar"}
          </button>
        </>}
      >
        {edit && (
          <div className="space-y-3">
            {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
            <ErrorNote error={salvar.error || inserir.error || apagar.error} />
            {!edit.id && (
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1" role="radiogroup" aria-label="Tipo">
                {(["saida", "entrada"] as const).map((tp) => (
                  <button key={tp} type="button" role="radio" aria-checked={edit.tipo === tp}
                    className={`rounded-md px-3 py-1.5 text-sm font-semibold ${edit.tipo === tp ? "bg-white shadow-sm" : "text-stone-600"}`}
                    onClick={() => setEdit({ ...edit, tipo: tp, categoria: tp === "saida" ? CATEGORIAS_SAIDA[0] : CATEGORIAS_ENTRADA[0] })}>
                    {tp === "saida" ? "Gasto (saída)" : "Entrada"}
                  </button>
                ))}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Categoria">
                <select className="input" value={edit.categoria} onChange={(e) => setEdit({ ...edit, categoria: e.target.value })}>
                  {(edit.tipo === "saida" ? CATEGORIAS_SAIDA : CATEGORIAS_ENTRADA).map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
              <Field label={(edit.nParcelas ?? 1) > 1 ? "Valor de cada parcela" : "Valor"}><Dinheiro value={edit.valor || null} onChange={(n) => setEdit({ ...edit, valor: n ?? 0 })} /></Field>
            </div>
            <Field label="Descrição"><input className="input" maxLength={200} placeholder={edit.tipo === "saida" ? "Ex: Financiamento Scania QRT4E21" : "Ex: Frete avulso para a Cargill"} value={edit.descricao} onChange={(e) => setEdit({ ...edit, descricao: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={edit.pago ? "Data" : (edit.nParcelas ?? 1) > 1 ? "Vencimento da 1ª parcela" : "Vencimento"}>
                <input className="input" type="date" value={edit.vencimento} onChange={(e) => setEdit({ ...edit, vencimento: e.target.value })} />
              </Field>
              {!edit.id && (
                <Field label="Parcelas" hint={(edit.nParcelas ?? 1) > 1 ? `Total: ${fmtBRL(edit.valor * (edit.nParcelas ?? 1))}, uma por mês.` : "Para financiamentos e compras parceladas."}>
                  <Inteiro milhar={false} max={3} placeholder="1" value={edit.nParcelas} onChange={(n) => setEdit({ ...edit, nParcelas: n })} />
                </Field>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="h-4 w-4" checked={edit.pago} onChange={(e) => setEdit({ ...edit, pago: e.target.checked, pago_em: e.target.checked ? edit.pago_em ?? edit.vencimento : null })} />
              {edit.tipo === "saida" ? "Já foi pago" : "Já foi recebido"}{(edit.nParcelas ?? 1) > 1 && " (só a 1ª parcela)"}
            </label>
            {edit.pago && edit.id && (
              <Field label={edit.tipo === "saida" ? "Pago em" : "Recebido em"}>
                <input className="input" type="date" value={edit.pago_em ?? ""} onChange={(e) => setEdit({ ...edit, pago_em: e.target.value || null })} />
              </Field>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Caminhão (opcional)">
                <select className="input" value={edit.caminhao_id ?? ""} onChange={(e) => setEdit({ ...edit, caminhao_id: e.target.value || null })}>
                  <option value="">Nenhum</option>
                  {caminhoes.data?.map((c) => <option key={c.id} value={c.id}>{c.placa}</option>)}
                </select>
              </Field>
              <Field label="Motorista (opcional)">
                <select className="input" value={edit.motorista_id ?? ""} onChange={(e) => setEdit({ ...edit, motorista_id: e.target.value || null })}>
                  <option value="">Nenhum</option>
                  {motoristas.data?.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                </select>
              </Field>
            </div>
            {edit.id && edit.parcelas && edit.parcelas > 1 && <p className="text-xs text-stone-500">Parcela {edit.parcela} de {edit.parcelas}. As outras parcelas não mudam.</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}

function Linha({ rotulo, valor, fraco, forte, tom }: { rotulo: string; valor: string; fraco?: boolean; forte?: boolean; tom?: "sobra" | "falta" }) {
  return (
    <div className={`flex items-center justify-between py-2.5 ${forte ? "font-semibold" : ""} ${fraco ? "text-stone-500" : ""}`}>
      <dt>{rotulo}</dt>
      <dd className={`numero-sm whitespace-nowrap ${tom === "falta" ? "text-barro-texto" : tom === "sobra" ? "text-capim-escuro" : ""}`}>{valor}</dd>
    </div>
  );
}

function Contas({ lista, tipo, hoje: hj, edita, camMap, onAbrir, onQuitar, onOutraData, ocupado }: {
  lista: Movimento[]; tipo: TipoLancamento; hoje: string; edita: boolean; camMap: Map<string, { placa: string }>;
  onAbrir: (l: Lancamento) => void; onQuitar: (m: Movimento) => void; onOutraData: (m: Movimento) => void; ocupado: boolean;
}) {
  const total = lista.reduce((s, m) => s + m.valor, 0);
  return (
    <Panel flush>
      <Table
        head={<tr><th>Vencimento</th><th>Descrição</th><th className="num">Valor</th><th /></tr>}
        empty={!lista.length && <EmptyState icon={<Check className="h-8 w-8" />} title={tipo === "saida" ? "Nenhuma conta a pagar" : "Nada a receber"} text={tipo === "saida" ? "Diesel, gastos do caminhão, comissões e contas lançadas ficam aqui até você confirmar o pagamento." : "Adiantamentos e saldos de fretes e entradas lançadas ficam aqui até você confirmar o recebimento."} />}
      >
        {lista.map((m) => {
          const vencida = m.data < hj;
          return (
            <tr key={m.chave} className={m.lancamento && edita ? "clicavel" : ""} onClick={() => m.lancamento && edita && onAbrir(m.lancamento)}>
              <td className="whitespace-nowrap">
                {fmtData(m.data)}
                <div className="mt-0.5">{vencida ? <Badge tone="perigo">Vencida</Badge> : m.data === hj ? <Badge tone="ouro">Vence hoje</Badge> : null}</div>
              </td>
              <td>
                <div className="font-medium">{m.categoria}</div>
                <div className="text-xs text-stone-500">
                  {m.frete ? <Link className="underline" to={`/transportes/fretes/${m.frete.id}`} onClick={(e) => e.stopPropagation()}>{m.descricao}</Link> : m.descricao}
                  {m.caminhao_id && <>, {camMap.get(m.caminhao_id)?.placa}</>}
                </div>
              </td>
              <td className={`num font-semibold ${vencida && tipo === "saida" ? "text-barro-texto" : ""}`}>{fmt2(m.valor)}</td>
              <td className="w-0 text-right">
                {edita && (
                  <div className="flex items-center justify-end gap-2">
                    <button className="whitespace-nowrap text-xs text-stone-500 underline hover:text-stone-800" disabled={ocupado} onClick={(e) => { e.stopPropagation(); onOutraData(m); }}>Outra data</button>
                    <button className="btn-secondary btn-sm whitespace-nowrap" disabled={ocupado} onClick={(e) => { e.stopPropagation(); onQuitar(m); }}>
                      <Check className="h-3.5 w-3.5" /> {tipo === "saida" ? "Paguei hoje" : "Recebi hoje"}
                    </button>
                  </div>
                )}
              </td>
            </tr>
          );
        })}
        {lista.length > 0 && <tr className="font-semibold"><td colSpan={2}>Total {tipo === "saida" ? "a pagar" : "a receber"}</td><td className="num">{fmtBRL(total)}</td><td /></tr>}
      </Table>
    </Panel>
  );
}
