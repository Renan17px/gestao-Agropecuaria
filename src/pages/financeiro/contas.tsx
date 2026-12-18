import { useEffect, useState } from "react";
import { Landmark, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { run, useBankAccounts, useBankBalances, useFarmMutation, type BankAccount, type Transaction } from "@/lib/db";
import { fmtBRL, fmtData, hoje, parseNum } from "@/lib/format";
import { TIPOS_CONTA, TIPO_CONTA_LABEL, type TipoConta } from "@/lib/pecuaria";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, Panel, Stat, confirmar } from "@/components/ui";
import { NumInput } from "@/components/selects";

/** Seletor de conta. Mostra só as ativas, mais a já escolhida (se estiver inativa). */
export function ContaSelect({ value, onChange, vazio = "Sem conta" }: { value: string; onChange: (v: string) => void; vazio?: string }) {
  const contas = useBankAccounts();
  const lista = (contas.data ?? []).filter((c) => c.ativo || c.id === value);
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{vazio}</option>
      {lista.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.ativo ? "" : " (inativa)"}</option>)}
    </select>
  );
}

/** Conta sugerida para um lançamento novo: a única conta ativa, se houver só uma. */
export function useContaPadrao(): string {
  const contas = useBankAccounts();
  const ativas = (contas.data ?? []).filter((c) => c.ativo);
  return ativas.length === 1 ? ativas[0].id : "";
}

export function Contas() {
  const contas = useBankAccounts();
  const saldos = useBankBalances();
  const [modal, setModal] = useState<BankAccount | "nova" | null>(null);
  if (contas.isLoading || saldos.isLoading) return <Loading />;
  const sal = new Map((saldos.data ?? []).map((s) => [s.account_id, s]));
  const lista = contas.data ?? [];
  const ativas = lista.filter((c) => c.ativo);
  const total = ativas.reduce((s, c) => s + Number(sal.get(c.id)?.saldo ?? c.saldo_inicial), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-stone-600">
          Cadastre as contas da fazenda e marque em cada lançamento de onde saiu ou para onde foi o dinheiro.
          O saldo soma o saldo inicial com o que já foi recebido e pago naquela conta.
        </p>
        <button className="btn-primary" onClick={() => setModal("nova")}><Plus className="h-4 w-4" /> Nova conta</button>
      </div>

      <ErrorNote error={contas.error || saldos.error} />

      {lista.length === 0 ? (
        <Panel>
          <EmptyState icon={<Landmark className="h-8 w-8" />} title="Nenhuma conta cadastrada" text="Comece pela conta corrente principal e pelo caixa em dinheiro, se a fazenda tiver." action={<button className="btn-primary" onClick={() => setModal("nova")}>Cadastrar conta</button>} />
        </Panel>
      ) : (
        <>
          <Panel>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
              <Stat label="Saldo somado das contas ativas" value={fmtBRL(total)} tone={total < 0 ? "perigo" : "pasto"} />
              <Stat label="Contas ativas" value={ativas.length} />
            </div>
          </Panel>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {lista.map((c) => {
              const s = sal.get(c.id);
              const saldo = Number(s?.saldo ?? c.saldo_inicial);
              return (
                <button key={c.id} onClick={() => setModal(c)} className={`painel p-4 text-left transition hover:ring-1 hover:ring-stone-400 ${c.ativo ? "" : "opacity-60"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{c.nome}</p>
                      <p className="truncate text-xs text-stone-500">
                        {TIPO_CONTA_LABEL[c.tipo]}
                        {c.banco && <> · {c.banco}</>}
                        {(c.agencia || c.numero) && <> · {[c.agencia && `ag. ${c.agencia}`, c.numero].filter(Boolean).join(" ")}</>}
                      </p>
                    </div>
                    {!c.ativo && <Badge>inativa</Badge>}
                  </div>
                  <p className={`numero mt-3 text-xl ${saldo < 0 ? "text-red-700" : "text-stone-900"}`}>{fmtBRL(saldo)}</p>
                  <p className="mt-1 text-xs text-stone-500">
                    entrou {fmtBRL(Number(s?.entradas ?? 0))} · saiu {fmtBRL(Number(s?.saidas ?? 0))}
                    {s?.ultimo_movimento && <> · último em {fmtData(s.ultimo_movimento)}</>}
                  </p>
                </button>
              );
            })}
          </div>
        </>
      )}

      <ContaModal open={modal !== null} onClose={() => setModal(null)} conta={modal === "nova" ? null : modal} />
    </div>
  );
}

function ContaModal({ open, onClose, conta }: { open: boolean; onClose: () => void; conta: BankAccount | null }) {
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<TipoConta>("corrente");
  const [banco, setBanco] = useState("");
  const [agencia, setAgencia] = useState("");
  const [numero, setNumero] = useState("");
  const [saldo, setSaldo] = useState("");
  const [desde, setDesde] = useState(hoje());
  const [ativo, setAtivo] = useState(true);
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setNome(conta?.nome ?? "");
    setTipo(conta?.tipo ?? "corrente");
    setBanco(conta?.banco ?? "");
    setAgencia(conta?.agencia ?? "");
    setNumero(conta?.numero ?? "");
    setSaldo(conta ? String(conta.saldo_inicial).replace(".", ",") : "");
    setDesde(conta?.saldo_inicial_data ?? hoje());
    setAtivo(conta?.ativo ?? true);
    setObs(conta?.observacao ?? "");
  }, [open, conta]);

  const semBanco = tipo === "caixa";
  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!nome.trim()) throw new Error("Dê um nome para a conta.");
    const s = saldo.trim() ? parseNum(saldo) : 0;
    if (s === null || Number.isNaN(s)) throw new Error("Saldo inicial inválido.");
    const campos = {
      nome: nome.trim(), tipo, banco: semBanco ? null : banco.trim() || null, agencia: semBanco ? null : agencia.trim() || null,
      numero: semBanco ? null : numero.trim() || null, saldo_inicial: s, saldo_inicial_data: desde || hoje(), ativo, observacao: obs.trim() || null,
    };
    if (conta) await run(supabase.from("bank_accounts").update(campos).eq("id", conta.id));
    else await run(supabase.from("bank_accounts").insert({ ...campos, farm_id: farmId }));
  }, onClose);
  const excluir = useFarmMutation(async () => { await run(supabase.from("bank_accounts").delete().eq("id", conta!.id).select("id").single()); }, onClose);

  return (
    <Modal open={open} onClose={onClose} title={conta ? "Editar conta" : "Nova conta"}
      footer={<>
        {conta && <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar esta conta? Os lançamentos dela continuam no financeiro, só ficam sem conta. Se a conta só foi encerrada, prefira desmarcar \"Conta em uso\".") && excluir.mutate(undefined, { onError: setErr })}>Apagar</button>}
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar conta</button>
      </>}>
      <div className="space-y-3">
        <Grid>
          <Field label="Nome da conta"><input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Sicredi da fazenda" /></Field>
          <Field label="Tipo">
            <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoConta)}>
              {TIPOS_CONTA.map((t) => <option key={t} value={t}>{TIPO_CONTA_LABEL[t]}</option>)}
            </select>
          </Field>
        </Grid>
        {!semBanco && (
          <Grid cols={3}>
            <Field label="Banco"><input className="input" value={banco} onChange={(e) => setBanco(e.target.value)} placeholder="Banco do Brasil" /></Field>
            <Field label="Agência"><input className="input" value={agencia} onChange={(e) => setAgencia(e.target.value)} /></Field>
            <Field label={tipo === "cartao" ? "Final do cartão" : "Número da conta"}><input className="input" value={numero} onChange={(e) => setNumero(e.target.value)} /></Field>
          </Grid>
        )}
        <Grid>
          <Field label="Saldo inicial" hint={tipo === "cartao" ? "Fatura em aberto entra negativa." : "Use negativo se a conta estiver no vermelho."}><NumInput value={saldo} onChange={setSaldo} suffix="R$" /></Field>
          <Field label="Saldo na data" hint="Lançamentos pagos antes dessa data não mexem no saldo."><input type="date" className="input" value={desde} onChange={(e) => setDesde(e.target.value)} /></Field>
        </Grid>
        <Field label="Observações"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" /> Conta em uso</label>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

/** Dar baixa num lançamento em aberto: data do pagamento e conta. */
export function BaixaModal({ tx, onClose }: { tx: Transaction | null; onClose: () => void }) {
  const padrao = useContaPadrao();
  const [data, setData] = useState(hoje());
  const [conta, setConta] = useState("");
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (!tx) return;
    setErr(null);
    setData(hoje());
    setConta(tx.account_id ?? padrao);
  }, [tx]); // eslint-disable-line react-hooks/exhaustive-deps

  const salvar = useFarmMutation(async () => {
    if (!data) throw new Error("Informe a data.");
    await run(supabase.from("transactions").update({ pago: true, data_pagamento: data, account_id: conta || null }).eq("id", tx!.id));
  }, onClose);
  const receita = tx?.tipo === "receita";
  return (
    <Modal open={!!tx} onClose={onClose} title={receita ? "Marcar como recebido" : "Marcar como pago"}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>{receita ? "Confirmar recebimento" : "Confirmar pagamento"}</button>
      </>}>
      {tx && (
        <div className="space-y-3">
          <p className="text-sm">{tx.descricao} · <span className="numero-sm">{fmtBRL(Number(tx.valor))}</span></p>
          <Grid>
            <Field label={receita ? "Recebido em" : "Pago em"}><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
            <Field label={receita ? "Entrou na conta" : "Saiu da conta"}><ContaSelect value={conta} onChange={setConta} /></Field>
          </Grid>
          <ErrorNote error={err} />
        </div>
      )}
    </Modal>
  );
}
