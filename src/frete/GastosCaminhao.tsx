import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Plus, Wrench } from "lucide-react";
import { Bars, EmptyState, ErrorNote, Field, Loading, Modal, PageHeader, Panel, Table, confirmar } from "@/components/ui";
import { usePode } from "@/farm/FarmProvider";
import { byId } from "@/lib/db";
import { fmtBRL, fmtData, hoje } from "@/lib/format";
import { baixarCsv } from "@/lib/csv";
import { Dinheiro } from "./campos";
import { useApagar, useCaminhoes, useFretes, useGastos, useSalvar } from "./dados";
import { SeletorMes, fmt2, limitesMes, useMes } from "./comuns";
import { CATEGORIAS_GASTO, type GastoCaminhao } from "./tipos";

type Rascunho = Omit<GastoCaminhao, "id" | "farm_id"> & { id?: string };

export function GastosCaminhao() {
  const edita = usePode().editar("frete");
  const [mes, setMes] = useMes();
  const [cam, setCam] = useState("");
  const { de, ate } = limitesMes(mes);
  const q = useGastos(de, ate);
  const caminhoes = useCaminhoes();
  const fretes = useFretes();
  const camMap = byId(caminhoes.data);
  const freteMap = byId(fretes.data);
  const [edit, setEdit] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const salvar = useSalvar<Rascunho>("frete_gastos", () => setEdit(null));
  const apagar = useApagar("frete_gastos");

  const linhas = useMemo(() => (q.data ?? []).filter((g) => !cam || g.caminhao_id === cam), [q.data, cam]);
  const total = linhas.reduce((s, g) => s + g.valor, 0);
  const porCategoria = useMemo(() => {
    const m = new Map<string, number>();
    linhas.forEach((g) => m.set(g.categoria, (m.get(g.categoria) ?? 0) + g.valor));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, tone: "carvao" as const }));
  }, [linhas]);

  const novo = (): Rascunho => ({ caminhao_id: cam || null, frete_id: null, data: hoje(), categoria: "Manutenção", descricao: "", valor: 0, pago_em: null });
  function enviar() {
    if (!edit) return;
    if (!edit.caminhao_id) return setErro("Escolha o caminhão.");
    if (!edit.valor) return setErro("Informe o valor.");
    setErro(null);
    salvar.mutate(edit);
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Gastos do caminhão" description="Manutenção, pneus, documentos, parcelas e tudo que não é diesel. Gastos de uma viagem também podem ser lançados direto no frete." actions={edita && <button className="btn-primary" onClick={() => { setErro(null); setEdit(novo()); }}><Plus className="h-4 w-4" /> Lançar gasto</button>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SeletorMes mes={mes} onChange={setMes} />
        <select className="input w-auto" value={cam} onChange={(e) => setCam(e.target.value)} aria-label="Caminhão">
          <option value="">Todos os caminhões</option>
          {caminhoes.data?.map((c) => <option key={c.id} value={c.id}>{c.placa}</option>)}
        </select>
        <button className="btn-secondary ml-auto" disabled={!linhas.length} onClick={() => baixarCsv(`gastos-caminhao-${mes}`, ["Data", "Caminhão", "Categoria", "Descrição", "Frete", "Valor (R$)"], linhas.map((g) => [fmtData(g.data), g.caminhao_id ? camMap.get(g.caminhao_id)?.placa : "", g.categoria, g.descricao, g.frete_id ? freteMap.get(g.frete_id)?.numero : "", g.valor]))}><Download className="h-4 w-4" /> Exportar CSV</button>
      </div>
      <ErrorNote error={q.error || apagar.error} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Panel flush>
          {q.isLoading ? <Loading /> : (
            <Table
              head={<tr><th>Data</th><th>Caminhão</th><th>Categoria</th><th className="hidden md:table-cell">Descrição</th><th className="num">Valor</th></tr>}
              empty={!linhas.length && <EmptyState icon={<Wrench className="h-8 w-8" />} title="Nenhum gasto neste mês" text={caminhoes.data?.length ? "Lance pneus, manutenção e outros gastos para o resultado do caminhão ficar completo." : <>Primeiro <Link className="underline" to="/transportes/caminhoes">cadastre um caminhão</Link>.</>} />}
            >
              {linhas.map((g) => {
                const fr = g.frete_id ? freteMap.get(g.frete_id) : undefined;
                return (
                  <tr key={g.id} className={edita ? "clicavel" : ""} onClick={() => edita && (setErro(null), setEdit(g))}>
                    <td className="whitespace-nowrap">{fmtData(g.data)}</td>
                    <td>{g.caminhao_id ? camMap.get(g.caminhao_id)?.placa : ""}</td>
                    <td>{g.categoria}</td>
                    <td className="hidden md:table-cell">{g.descricao}{fr && <div className="text-xs text-stone-500">Frete <Link className="underline" to={`/transportes/fretes/${fr.id}`} onClick={(e) => e.stopPropagation()}>{fr.numero}</Link></div>}</td>
                    <td className="num">{fmt2(g.valor)}</td>
                  </tr>
                );
              })}
              {linhas.length > 0 && <tr className="font-semibold"><td colSpan={3}>Total</td><td className="hidden md:table-cell" /><td className="num">{fmtBRL(total)}</td></tr>}
            </Table>
          )}
        </Panel>
        {porCategoria.length > 0 && <Panel title="Por categoria"><Bars rows={porCategoria} format={fmtBRL} /></Panel>}
      </div>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? "Editar gasto" : "Lançar gasto"}
        footer={<>
          {edit?.id && <button className="btn-danger mr-auto" onClick={() => confirmar("Excluir este gasto?") && apagar.mutate(edit.id!, { onSuccess: () => setEdit(null) })}>Excluir</button>}
          <button className="btn-secondary" onClick={() => setEdit(null)}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={enviar}>Salvar gasto</button>
        </>}
      >
        {edit && (
          <div className="space-y-3">
            {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
            <ErrorNote error={salvar.error} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Caminhão">
                <select className="input" value={edit.caminhao_id ?? ""} onChange={(e) => setEdit({ ...edit, caminhao_id: e.target.value || null, frete_id: null })}>
                  <option value="">Escolher caminhão</option>
                  {caminhoes.data?.map((c) => <option key={c.id} value={c.id}>{c.placa}</option>)}
                </select>
              </Field>
              <Field label="Data"><input className="input" type="date" value={edit.data} onChange={(e) => setEdit({ ...edit, data: e.target.value })} /></Field>
              <Field label="Categoria"><select className="input" value={edit.categoria} onChange={(e) => setEdit({ ...edit, categoria: e.target.value })}>{CATEGORIAS_GASTO.map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Valor"><Dinheiro value={edit.valor} onChange={(n) => setEdit({ ...edit, valor: n ?? 0 })} /></Field>
            </div>
            <Field label="Descrição"><input className="input" placeholder="Ex: Troca de 4 pneus traseiros" value={edit.descricao} onChange={(e) => setEdit({ ...edit, descricao: e.target.value })} /></Field>
            <Field label="Ligado a um frete?" hint="Deixe em branco para gasto fora de viagem.">
              <select className="input" value={edit.frete_id ?? ""} onChange={(e) => setEdit({ ...edit, frete_id: e.target.value || null })}>
                <option value="">Não, gasto do caminhão</option>
                {(fretes.data ?? []).filter((f) => !edit.caminhao_id || f.caminhao_id === edit.caminhao_id).slice(0, 60).map((f) => <option key={f.id} value={f.id}>Frete {f.numero || "sem nº"} de {fmtData(f.data)}</option>)}
              </select>
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
