import { useEffect, useMemo, useState } from "react";
import { Handshake, Mail, Phone, Plus, Search, Truck } from "lucide-react";
import { CopiarParaFazendaModal, useDestinos } from "@/forms/transferencia";
import { supabase } from "@/lib/supabase";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { run, useFarmMutation, usePartners, type Partner } from "@/lib/db";
import { PARCEIRO_LABEL, type TipoParceiro } from "@/lib/pecuaria";
import { UFS } from "@/lib/ufs";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, PageHeader, Panel, Table, confirmar } from "@/components/ui";

export function Parceiros() {
  const p = usePartners();
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<"" | TipoParceiro>("");
  const [modal, setModal] = useState<Partner | "novo" | null>(null);
  const [levar, setLevar] = useState<Partner | null>(null);
  const destinos = useDestinos();
  const rows = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (p.data ?? []).filter((x) => (!tipo || x.tipo === tipo) && (!t || [x.nome, x.cidade, x.documento].some((v) => (v ?? "").toLowerCase().includes(t))));
  }, [p.data, busca, tipo]);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Parceiros"
        description="Fornecedores, compradores, frigoríficos, veterinários e funcionários. Aparecem nas compras, vendas e lançamentos."
        actions={<button className="btn-primary" onClick={() => setModal("novo")}><Plus className="h-4 w-4" /> Novo parceiro</button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input className="input pl-9" placeholder="Buscar por nome, cidade ou documento" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <select className="input w-auto" value={tipo} onChange={(e) => setTipo(e.target.value as TipoParceiro | "")} aria-label="Tipo">
          <option value="">Todos os tipos</option>
          {Object.entries(PARCEIRO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <ErrorNote error={p.error} />
      <Panel flush>
        {p.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Nome</th><th>Tipo</th><th className="hidden sm:table-cell">Contato</th><th className="hidden md:table-cell">Cidade</th>{destinos.length > 0 && <th className="w-10" />}</tr>}
            empty={rows.length === 0 && <EmptyState icon={<Handshake className="h-8 w-8" />} title={p.data?.length ? "Ninguém com esses filtros" : "Nenhum parceiro cadastrado"} action={!p.data?.length ? <button className="btn-primary" onClick={() => setModal("novo")}>Novo parceiro</button> : undefined} />}
          >
            {rows.map((x) => (
              <tr key={x.id} className={`clicavel ${x.ativo ? "" : "opacity-60"}`} onClick={() => setModal(x)}>
                <td className="font-medium">{x.nome}{x.documento && <span className="block text-xs font-normal text-stone-500">{x.documento}</span>}</td>
                <td><Badge>{PARCEIRO_LABEL[x.tipo]}</Badge></td>
                <td className="hidden text-stone-600 sm:table-cell">
                  {x.telefone && <span className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{x.telefone}</span>}
                  {x.email && <span className="flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />{x.email}</span>}
                  {!x.telefone && !x.email && "—"}
                </td>
                <td className="hidden text-stone-600 md:table-cell">{[x.cidade, x.uf].filter(Boolean).join(" / ") || "—"}</td>
                {destinos.length > 0 && (
                  <td className="text-right">
                    <button className="btn-ghost btn-sm" title="Levar para outra fazenda" aria-label={`Levar ${x.nome} para outra fazenda`} onClick={(e) => { e.stopPropagation(); setLevar(x); }}><Truck className="h-3.5 w-3.5" /></button>
                  </td>
                )}
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <ParceiroModal open={modal !== null} onClose={() => setModal(null)} partner={modal === "novo" ? null : modal} />
      {levar && <CopiarParaFazendaModal open onClose={() => setLevar(null)} tipo="parceiro" registro={levar} />}
    </div>
  );
}

function ParceiroModal({ open, onClose, partner }: { open: boolean; onClose: () => void; partner: Partner | null }) {
  const { current } = useFarm();
  const pode = usePode();
  const gestor = canManageMembers(current?.role) && pode.editar("parceiros");
  const vazio = { nome: "", tipo: "fornecedor" as TipoParceiro, documento: "", telefone: "", email: "", cidade: "", uf: "", observacao: "", ativo: true };
  const [f, setF] = useState(vazio);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    setF(partner ? { nome: partner.nome, tipo: partner.tipo, documento: partner.documento ?? "", telefone: partner.telefone ?? "", email: partner.email ?? "", cidade: partner.cidade ?? "", uf: partner.uf ?? "", observacao: partner.observacao ?? "", ativo: partner.ativo } : vazio);
  }, [open, partner]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!f.nome.trim()) throw new Error("Informe o nome.");
    const campos = { nome: f.nome.trim(), tipo: f.tipo, documento: f.documento.trim() || null, telefone: f.telefone.trim() || null, email: f.email.trim() || null, cidade: f.cidade.trim() || null, uf: f.uf || null, observacao: f.observacao.trim() || null, ativo: f.ativo };
    if (partner) await run(supabase.from("partners").update(campos).eq("id", partner.id));
    else await run(supabase.from("partners").insert({ ...campos, farm_id: farmId }));
  }, onClose);
  const excluir = useFarmMutation(async () => { await run(supabase.from("partners").delete().eq("id", partner!.id).select("id").single()); }, onClose);

  return (
    <Modal open={open} onClose={onClose} title={partner ? partner.nome : "Novo parceiro"}
      footer={<>
        {partner && gestor && <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar este parceiro? Os lançamentos ficam, sem o nome.") && excluir.mutate(undefined, { onError: setErr })}>Apagar</button>}
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar parceiro</button>
      </>}>
      <div className="space-y-3">
        <Grid>
          <Field label="Nome"><input className="input" value={f.nome} onChange={(e) => set("nome", e.target.value)} /></Field>
          <Field label="Tipo">
            <select className="input" value={f.tipo} onChange={(e) => set("tipo", e.target.value as TipoParceiro)}>
              {Object.entries(PARCEIRO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="CPF ou CNPJ"><input className="input" value={f.documento} onChange={(e) => set("documento", e.target.value)} /></Field>
          <Field label="Telefone"><input className="input" type="tel" value={f.telefone} onChange={(e) => set("telefone", e.target.value)} /></Field>
          <Field label="E-mail"><input className="input" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
          <div className="grid grid-cols-[1fr_5.5rem] gap-2">
            <Field label="Cidade"><input className="input" value={f.cidade} onChange={(e) => set("cidade", e.target.value)} /></Field>
            <Field label="UF">
              <select className="input" value={f.uf} onChange={(e) => set("uf", e.target.value)}>
                <option value="">—</option>
                {UFS.map((u) => <option key={u}>{u}</option>)}
              </select>
            </Field>
          </div>
        </Grid>
        <Field label="Observações"><textarea className="input" rows={2} value={f.observacao} onChange={(e) => set("observacao", e.target.value)} /></Field>
        {partner && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ativo} onChange={(e) => set("ativo", e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" /> Parceiro ativo</label>}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
