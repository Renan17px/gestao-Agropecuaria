import { useMemo, useState } from "react";
import { Plus, UserRound } from "lucide-react";
import { Badge, EmptyState, ErrorNote, Field, Loading, Modal, PageHeader, Panel, Table, confirmar } from "@/components/ui";
import { usePode } from "@/farm/FarmProvider";
import { fmtBRL, fmtData, fmtNum, hoje } from "@/lib/format";
import { contaFrete } from "./calculo";
import { Decimal, Mascara, fmtCpf, fmtTel } from "./campos";
import { useApagar, useFretes, useMotoristas, useSalvar } from "./dados";
import { AbasFrete, limitesMes, mesAtual } from "./comuns";
import type { Motorista } from "./tipos";

type Rascunho = Omit<Motorista, "id" | "farm_id"> & { id?: string };
const VAZIO: Rascunho = { nome: "", cpf: "", telefone: "", cnh: "", cnh_validade: null, comissao_pct: 12, ativo: true };

export function Motoristas() {
  const edita = usePode().editar("frete");
  const q = useMotoristas();
  const { de, ate } = limitesMes(mesAtual());
  const fretesMes = useFretes(de, ate);
  const todos = useFretes();
  const [edit, setEdit] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const salvar = useSalvar<Rascunho>("frete_motoristas", () => setEdit(null));
  const apagar = useApagar("frete_motoristas");
  const comissaoMes = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of fretesMes.data ?? []) if (f.motorista_id) m.set(f.motorista_id, (m.get(f.motorista_id) ?? 0) + contaFrete(f).comissao);
    return m;
  }, [fretesMes.data]);
  const usado = (id: string) => (todos.data ?? []).some((f) => f.motorista_id === id);
  const hj = hoje();

  function enviar() {
    if (!edit) return;
    if (!edit.nome.trim()) return setErro("Informe o nome.");
    if (edit.cpf && edit.cpf.length !== 11) return setErro("O CPF precisa ter 11 números.");
    if (edit.telefone && edit.telefone.length < 10) return setErro("O telefone precisa ter DDD e número.");
    setErro(null);
    salvar.mutate({ ...edit, nome: edit.nome.trim() });
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Frete" description="Os motoristas e a comissão de cada um." actions={edita && <button className="btn-primary" onClick={() => { setErro(null); setEdit({ ...VAZIO }); }}><Plus className="h-4 w-4" /> Cadastrar motorista</button>} />
      <AbasFrete />
      <ErrorNote error={q.error || apagar.error} />
      <Panel flush>
        {q.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Nome</th><th className="hidden sm:table-cell">Telefone</th><th className="hidden md:table-cell">CNH vence em</th><th className="num">Comissão</th><th className="num">Comissão neste mês</th></tr>}
            empty={!q.data?.length && <EmptyState icon={<UserRound className="h-8 w-8" />} title="Nenhum motorista cadastrado" text="Cadastre os motoristas para calcular a comissão de cada um." action={edita && <button className="btn-primary" onClick={() => setEdit({ ...VAZIO })}>Cadastrar motorista</button>} />}
          >
            {q.data?.map((m) => {
              const vencida = !!m.cnh_validade && m.cnh_validade < hj;
              return (
                <tr key={m.id} className={edita ? "clicavel" : ""} onClick={() => edita && (setErro(null), setEdit(m))}>
                  <td><div className="font-medium">{m.nome} {!m.ativo && <Badge>afastado</Badge>}</div><div className="text-xs text-stone-500">{m.cpf ? fmtCpf(m.cpf) : ""}</div></td>
                  <td className="hidden sm:table-cell">{m.telefone ? fmtTel(m.telefone) : ""}</td>
                  <td className="hidden md:table-cell">{m.cnh_validade ? <span className={vencida ? "font-medium text-barro-texto" : ""}>{fmtData(m.cnh_validade)}{vencida ? " (vencida)" : ""}</span> : ""}</td>
                  <td className="num">{fmtNum(m.comissao_pct, 2)}%</td>
                  <td className="num">{fmtBRL(comissaoMes.get(m.id) ?? 0)}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? `Editar ${edit.nome}` : "Cadastrar motorista"}
        footer={<>
          {edit?.id && !usado(edit.id) && <button className="btn-danger mr-auto" onClick={() => confirmar(`Excluir ${edit.nome}?`) && apagar.mutate(edit.id!, { onSuccess: () => setEdit(null) })}>Excluir</button>}
          <button className="btn-secondary" onClick={() => setEdit(null)}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={enviar}>Salvar motorista</button>
        </>}
      >
        {edit && (
          <div className="space-y-3">
            {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
            <ErrorNote error={salvar.error} />
            <Field label="Nome completo"><input className="input" value={edit.nome} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="CPF"><Mascara mascara="999.999.999-99" value={edit.cpf} onChange={(s) => setEdit({ ...edit, cpf: s })} /></Field>
              <Field label="Telefone"><Mascara mascara="(99) 99999-9999" value={edit.telefone} onChange={(s) => setEdit({ ...edit, telefone: s })} /></Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Nº da CNH"><Mascara mascara="99999999999" placeholder="Só números" value={edit.cnh} onChange={(s) => setEdit({ ...edit, cnh: s })} /></Field>
              <Field label="Validade da CNH"><input className="input" type="date" value={edit.cnh_validade ?? ""} onChange={(e) => setEdit({ ...edit, cnh_validade: e.target.value || null })} /></Field>
              <Field label="Comissão padrão" hint="Sugerida ao lançar frete."><Decimal casas={2} sufixo="%" value={edit.comissao_pct} onChange={(n) => setEdit({ ...edit, comissao_pct: Math.min(n ?? 0, 100) })} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="h-4 w-4" checked={edit.ativo} onChange={(e) => setEdit({ ...edit, ativo: e.target.checked })} />
              Trabalhando (aparece ao lançar frete)
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
}
