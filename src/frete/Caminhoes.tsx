import { useState } from "react";
import { Plus, Truck } from "lucide-react";
import { Badge, EmptyState, ErrorNote, Field, Loading, Modal, PageHeader, Panel, Table, confirmar } from "@/components/ui";
import { usePode } from "@/farm/FarmProvider";
import { fmtInt, fmtNum } from "@/lib/format";
import { Decimal, Inteiro } from "./campos";
import { useApagar, useCaminhoes, useFretes, useSalvar } from "./dados";
import { AbasFrete } from "./comuns";
import type { Caminhao } from "./tipos";

type Rascunho = Omit<Caminhao, "id" | "farm_id"> & { id?: string };
const VAZIO: Rascunho = { placa: "", modelo: "", ano: null, capacidade_t: null, km_atual: null, ativo: true };
const limparPlaca = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
const placaValida = (s: string) => /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(s);

export function Caminhoes() {
  const pode = usePode();
  const edita = pode.editar("frete");
  const q = useCaminhoes();
  const fretes = useFretes();
  const [edit, setEdit] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const salvar = useSalvar<Rascunho>("frete_caminhoes", () => setEdit(null));
  const apagar = useApagar("frete_caminhoes");
  const usado = (id: string) => (fretes.data ?? []).some((f) => f.caminhao_id === id);

  function enviar() {
    if (!edit) return;
    if (!placaValida(edit.placa)) return setErro("Placa inválida. Use o formato ABC1234 ou ABC1D23.");
    if (q.data?.some((c) => c.placa === edit.placa && c.id !== edit.id)) return setErro("Já existe um caminhão com essa placa.");
    setErro(null);
    salvar.mutate(edit);
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Frete" description="Os caminhões da frota." actions={edita && <button className="btn-primary" onClick={() => { setErro(null); setEdit({ ...VAZIO }); }}><Plus className="h-4 w-4" /> Cadastrar caminhão</button>} />
      <AbasFrete />
      <ErrorNote error={q.error || apagar.error} />
      <Panel flush>
        {q.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Placa</th><th>Modelo</th><th className="num">Ano</th><th className="num hidden sm:table-cell">Capacidade</th><th className="num hidden sm:table-cell">KM atual</th><th>Situação</th></tr>}
            empty={!q.data?.length && <EmptyState icon={<Truck className="h-8 w-8" />} title="Nenhum caminhão cadastrado" text="Cadastre a frota para ver o resultado de cada caminhão." action={edita && <button className="btn-primary" onClick={() => setEdit({ ...VAZIO })}>Cadastrar caminhão</button>} />}
          >
            {q.data?.map((c) => (
              <tr key={c.id} className={edita ? "clicavel" : ""} onClick={() => edita && (setErro(null), setEdit(c))}>
                <td className="font-medium">{c.placa}</td><td>{c.modelo}</td><td className="num">{c.ano ?? ""}</td>
                <td className="num hidden sm:table-cell">{c.capacidade_t ? `${fmtNum(c.capacidade_t, 2)} t` : ""}</td>
                <td className="num hidden sm:table-cell">{c.km_atual != null ? fmtInt(c.km_atual) : ""}</td>
                <td><Badge tone={c.ativo ? "pasto" : "neutro"}>{c.ativo ? "Em uso" : "Parado"}</Badge></td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? `Editar ${edit.placa}` : "Cadastrar caminhão"}
        footer={<>
          {edit?.id && !usado(edit.id) && <button className="btn-danger mr-auto" onClick={() => confirmar(`Excluir o caminhão ${edit.placa}?`) && apagar.mutate(edit.id!, { onSuccess: () => setEdit(null) })}>Excluir</button>}
          <button className="btn-secondary" onClick={() => setEdit(null)}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={enviar}>Salvar caminhão</button>
        </>}
      >
        {edit && (
          <div className="space-y-3">
            {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
            <ErrorNote error={salvar.error} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Placa" hint="Letras e números, sem traço."><input className="input uppercase" placeholder="ABC1D23" value={edit.placa} onChange={(e) => setEdit({ ...edit, placa: limparPlaca(e.target.value) })} /></Field>
              <Field label="Modelo"><input className="input" placeholder="Ex: Scania R 450" value={edit.modelo} onChange={(e) => setEdit({ ...edit, modelo: e.target.value })} /></Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Ano"><Inteiro milhar={false} max={4} placeholder="2021" value={edit.ano} onChange={(n) => setEdit({ ...edit, ano: n })} /></Field>
              <Field label="Capacidade"><Decimal casas={2} sufixo="t" value={edit.capacidade_t} onChange={(n) => setEdit({ ...edit, capacidade_t: n })} /></Field>
              <Field label="KM atual"><Inteiro sufixo="km" value={edit.km_atual} onChange={(n) => setEdit({ ...edit, km_atual: n })} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="h-4 w-4" checked={edit.ativo} onChange={(e) => setEdit({ ...edit, ativo: e.target.checked })} />
              Em uso (aparece ao lançar frete)
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
}
