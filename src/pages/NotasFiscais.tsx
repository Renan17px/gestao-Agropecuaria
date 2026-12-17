import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Download, FileText, KeyRound, Lock, Plus, RefreshCw, Trash2, UserRound } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, callFunction, run, useFarmMutation, useFiscalInvoices, useFiscalOwners, type FiscalInvoice, type FiscalOwner } from "@/lib/db";
import { addDays, fmtBRL, fmtData, hoje } from "@/lib/format";
import { baixarCsv } from "@/lib/csv";
import { UFS } from "@/lib/ufs";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import { useSearchParams } from "react-router-dom";
import { ConfigEmissao, Emitidas } from "@/pages/notas/Emissao";

const UMA_HORA = 60 * 60 * 1000;

const DIRECAO_LABEL: Record<FiscalInvoice["direcao"], string> = {
  compra: "Compra",
  venda: "Venda",
  emitida: "Emitida pelo titular",
};

type Periodo = "30" | "90" | "365" | "ano";

function periodo(p: Periodo): [string, string] {
  const fim = addDays(hoje(), 1);
  if (p === "ano") return [`${hoje().slice(0, 4)}-01-01`, fim];
  return [addDays(hoje(), -Number(p)), fim];
}

export function mascaraCpf(cpf: string): string {
  return cpf.length === 11 ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : cpf;
}

export function NotasFiscais() {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const owners = useFiscalOwners(gestor);
  const [per, setPer] = useState<Periodo>("90");
  const [desde, ate] = periodo(per);
  const notas = useFiscalInvoices(desde, ate, gestor);
  const [titular, setTitular] = useState("");
  const [direcao, setDirecao] = useState<"" | FiscalInvoice["direcao"]>("");
  const [modal, setModal] = useState<FiscalOwner | "novo" | null>(null);
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const aba = (params.get("aba") as "recebidas" | "emitidas" | "config") || "recebidas";
  const [sync, setSync] = useState<{ rodando: boolean; erro: unknown; msg: string | null }>({ rodando: false, erro: null, msg: null });

  async function buscarAgora() {
    if (!current) return;
    setSync({ rodando: true, erro: null, msg: null });
    try {
      const r = await callFunction<{ titulares: Array<{ novas: number; ok: boolean }> }>("nfe-sincronizar", { farm_id: current.id });
      const novas = r.titulares.reduce((s, t) => s + t.novas, 0);
      setSync({ rodando: false, erro: null, msg: novas ? `${novas} ${novas === 1 ? "nota nova" : "notas novas"}.` : "Nenhuma nota nova por enquanto." });
    } catch (e) {
      setSync({ rodando: false, erro: e, msg: null });
    }
    await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "fiscal_owners" || q.queryKey[0] === "fiscal_invoices" });
  }

  // Ao abrir a tela, busca sozinho se a última busca tem mais de 1 hora.
  const autoFeito = useRef(false);
  useEffect(() => {
    if (autoFeito.current || !owners.data?.length) return;
    const velho = owners.data.some((o) => o.status !== "pendente" && (!o.ultima_busca || Date.now() - new Date(o.ultima_busca).getTime() > UMA_HORA));
    autoFeito.current = true;
    if (velho) void buscarAgora();
  }, [owners.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(
    () => (notas.data ?? []).filter((n) => (!titular || n.owner_id === titular) && (!direcao || n.direcao === direcao)),
    [notas.data, titular, direcao],
  );
  const total = (d: FiscalInvoice["direcao"]) => rows.filter((n) => n.direcao === d && n.situacao === "autorizada").reduce((s, n) => s + (n.valor ?? 0), 0);
  const ownerById = byId(owners.data);

  if (!gestor)
    return (
      <div className="mx-auto max-w-xl">
        <EmptyState icon={<Lock className="h-9 w-9" />} title="As notas fiscais são só para dono e gerente" text="Elas mostram CPF e valores dos donos da fazenda." />
      </div>
    );

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Notas fiscais"
        description="NF-e de compra e venda em nome dos donos: as recebidas chegam sozinhas da SEFAZ e as de venda podem ser emitidas aqui, com o certificado digital de cada um."
        actions={<>
          <button className="btn-ghost" disabled={sync.rodando || !owners.data?.length} onClick={buscarAgora}>
            <RefreshCw className={`h-4 w-4 ${sync.rodando ? "animate-spin" : ""}`} /> {sync.rodando ? "Buscando..." : "Buscar agora"}
          </button>
          <button className="btn-primary" onClick={() => setModal("novo")}><Plus className="h-4 w-4" /> Adicionar titular</button>
        </>}
      />

      <Panel title="Titulares" className="mb-5" flush>
        {owners.isLoading ? <Loading /> : !owners.data?.length ? (
          <EmptyState
            icon={<UserRound className="h-8 w-8" />}
            title="Nenhum titular cadastrado"
            text="Cadastre cada dono com o certificado digital A1 (e-CPF) dele. A partir daí as notas em que ele aparece chegam sozinhas."
            action={<button className="btn-primary" onClick={() => setModal("novo")}>Adicionar titular</button>}
          />
        ) : (
          <ul className="divide-y divide-stone-200">
            {owners.data.map((o) => <TitularLinha key={o.id} o={o} onTrocar={() => setModal(o)} />)}
          </ul>
        )}
      </Panel>
      {sync.msg && <p className="mb-3 text-sm text-stone-600">{sync.msg}</p>}
      <div className="mb-3"><ErrorNote error={sync.erro} /></div>

      <Tabs value={aba} onChange={(v) => setParams({ aba: v }, { replace: true })} tabs={[{ id: "recebidas", label: "Recebidas" }, { id: "emitidas", label: "Emitidas" }, { id: "config", label: "Configurar emissão" }]} />
      {aba === "emitidas" && <Emitidas />}
      {aba === "config" && <ConfigEmissao />}
      {aba === "recebidas" && <>

      <div className="mb-4 flex flex-wrap gap-2">
        <select className="input w-auto" value={per} onChange={(e) => setPer(e.target.value as Periodo)} aria-label="Período">
          <option value="30">Últimos 30 dias</option>
          <option value="90">Últimos 90 dias</option>
          <option value="ano">Este ano</option>
          <option value="365">Últimos 12 meses</option>
        </select>
        <select className="input w-auto" value={titular} onChange={(e) => setTitular(e.target.value)} aria-label="Titular">
          <option value="">Todos os titulares</option>
          {(owners.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>
        <select className="input w-auto" value={direcao} onChange={(e) => setDirecao(e.target.value as typeof direcao)} aria-label="Tipo">
          <option value="">Compras e vendas</option>
          {Object.entries(DIRECAO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button
          className="btn-ghost ml-auto"
          disabled={!rows.length}
          onClick={() => baixarCsv("notas-fiscais", ["Data", "Titular", "Tipo", "Emitente", "CPF/CNPJ emitente", "Número", "Natureza", "Valor", "Situação", "Chave"], rows.map((n) => [
            n.data_emissao?.slice(0, 10), ownerById.get(n.owner_id)?.nome, DIRECAO_LABEL[n.direcao], n.emitente_nome, n.emitente_cpf_cnpj, n.numero, n.natureza_operacao, n.valor, n.situacao, n.chave_acesso,
          ]))}
        >
          <Download className="h-4 w-4" /> Planilha
        </button>
      </div>

      <Panel className="mb-4">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Stat label="Compras no período" value={fmtBRL(total("compra"))} />
          <Stat label="Vendas no período" value={fmtBRL(total("venda") + total("emitida"))} tone="pasto" />
          <Stat label="Notas" value={rows.length} sub={rows.some((n) => n.resumo) ? "algumas ainda só com resumo" : undefined} />
        </div>
      </Panel>

      <ErrorNote error={notas.error} />
      <Panel flush>
        {notas.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Data</th><th>Emitente</th><th className="hidden md:table-cell">Natureza</th><th>Tipo</th><th className="text-right">Valor</th><th className="w-10"></th></tr>}
            empty={rows.length === 0 && <EmptyState icon={<FileText className="h-8 w-8" />} title={notas.data?.length ? "Nenhuma nota com esses filtros" : "Nenhuma nota no período"} text={owners.data?.length ? "Na primeira busca a SEFAZ manda só as notas dos últimos 90 dias, mais ou menos. Notas novas aparecem em algumas horas." : undefined} />}
          >
            {rows.map((n) => <NotaLinha key={n.id} n={n} titular={owners.data && owners.data.length > 1 ? ownerById.get(n.owner_id)?.nome : undefined} />)}
          </Table>
        )}
      </Panel>
      <p className="mt-3 text-xs text-stone-500">
        Compra: nota emitida por quem vendeu para o titular. Venda: nota de entrada emitida pelo comprador (por exemplo, o frigorífico). Notas de produtor feitas em alguns portais estaduais podem não aparecer.
      </p>
      </>}

      <TitularModal open={modal !== null} onClose={() => setModal(null)} owner={modal === "novo" ? null : modal} onSalvo={buscarAgora} />
    </div>
  );
}

function TitularLinha({ o, onTrocar }: { o: FiscalOwner; onTrocar: () => void }) {
  const { current } = useFarm();
  const [err, setErr] = useState<unknown>(null);
  const remover = useFarmMutation(async () => { await callFunction("nfe-titular", { action: "remover", farm_id: current!.id, owner_id: o.id }); });
  const dias = o.certificado_validade ? Math.floor((new Date(o.certificado_validade).getTime() - Date.now()) / 86_400_000) : null;
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{o.nome} <span className="font-normal text-stone-500">· {mascaraCpf(o.cpf)}</span></p>
        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-500">
          {o.status === "ativo" && <Badge tone="pasto">Buscando notas</Badge>}
          {o.status === "pendente" && <Badge tone="alerta">Falta o certificado</Badge>}
          {o.status === "erro" && <Badge tone="perigo">Erro na última busca</Badge>}
          {dias !== null && (dias < 0 ? <Badge tone="perigo">Certificado vencido</Badge> : <span className={dias < 30 ? "text-amber-800" : ""}>Certificado até {fmtData(o.certificado_validade!.slice(0, 10))}</span>)}
          {o.ultima_busca && <span>Última busca {new Date(o.ultima_busca).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>}
        </p>
        {o.status === "erro" && o.ultimo_erro && <p className="mt-1 flex items-start gap-1 text-xs text-red-700"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{o.ultimo_erro}</p>}
        <ErrorNote error={err} />
      </div>
      <div className="flex gap-2">
        <button className="btn-ghost" onClick={onTrocar}><KeyRound className="h-4 w-4" /> {o.status === "pendente" ? "Enviar certificado" : "Trocar certificado"}</button>
        <button
          className="btn-ghost text-red-700"
          aria-label={`Remover ${o.nome}`}
          disabled={remover.isPending}
          onClick={() => confirmar(`Remover ${o.nome}? As notas dele somem do app e a busca para.`) && remover.mutate(undefined, { onError: setErr })}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

function NotaLinha({ n, titular }: { n: FiscalInvoice; titular?: string }) {
  const [baixando, setBaixando] = useState(false);
  async function baixarXml() {
    setBaixando(true);
    try {
      const r = await run<{ xml: string | null }>(supabase.from("fiscal_invoices").select("xml").eq("id", n.id).single());
      if (!r.xml) return;
      const url = URL.createObjectURL(new Blob([r.xml], { type: "application/xml" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `NFe${n.chave_acesso}.xml`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setBaixando(false);
    }
  }
  return (
    <tr className={n.situacao === "cancelada" ? "opacity-60" : ""}>
      <td className="whitespace-nowrap">{n.data_emissao ? fmtData(n.data_emissao.slice(0, 10)) : "—"}</td>
      <td className="min-w-[12rem]">
        <span className="font-medium">{n.emitente_nome ?? "—"}</span>
        <span className="block text-xs text-stone-500">
          {[n.numero && `Nº ${n.numero}`, titular].filter(Boolean).join(" · ") || n.emitente_cpf_cnpj}
        </span>
      </td>
      <td className="hidden text-stone-600 md:table-cell">{n.natureza_operacao ?? (n.resumo ? <span className="text-xs text-stone-400">aguardando nota completa</span> : "—")}</td>
      <td>
        <Badge tone={n.direcao === "compra" ? "neutro" : "pasto"}>{DIRECAO_LABEL[n.direcao]}</Badge>
        {n.situacao === "cancelada" && <span className="ml-1"><Badge tone="perigo">Cancelada</Badge></span>}
      </td>
      <td className="text-right whitespace-nowrap tabular-nums">{fmtBRL(n.valor)}</td>
      <td>
        {!n.resumo && (
          <button className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100" onClick={baixarXml} disabled={baixando} aria-label="Baixar XML" title="Baixar XML">
            <Download className="h-4 w-4" />
          </button>
        )}
      </td>
    </tr>
  );
}

function lerArquivoBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    r.readAsDataURL(file);
  });
}

function TitularModal({ open, onClose, owner, onSalvo }: { open: boolean; onClose: () => void; owner: FiscalOwner | null; onSalvo: () => void }) {
  const { current } = useFarm();
  const vazio = { nome: "", cpf: "", email: "", cep: "", logradouro: "", numero: "", complemento: "", bairro: "", cidade: "", uf: current?.state ?? "", codigo_municipio: "", senha: "" };
  const [f, setF] = useState(vazio);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [buscandoCep, setBuscandoCep] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    setArquivo(null);
    setF(owner ? { ...vazio, nome: owner.nome, cpf: mascaraCpf(owner.cpf) } : vazio);
  }, [open, owner]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  async function buscarCep() {
    const cep = f.cep.replace(/\D/g, "");
    if (cep.length !== 8 || !current) return;
    setBuscandoCep(true);
    try {
      const r = await callFunction<{ logradouro: string; bairro: string; cidade: string; uf: string; codigo_municipio: string }>("nfe-titular", { action: "cep", farm_id: current.id, cep });
      setF((s) => ({ ...s, logradouro: s.logradouro || r.logradouro, bairro: s.bairro || r.bairro, cidade: r.cidade, uf: r.uf, codigo_municipio: r.codigo_municipio }));
    } catch (e) {
      setErr(e);
    } finally {
      setBuscandoCep(false);
    }
  }

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!arquivo) throw new Error("Escolha o arquivo do certificado (.pfx ou .p12).");
    if (arquivo.size > 50_000) throw new Error("Esse arquivo é grande demais para um certificado A1.");
    const certificado = await lerArquivoBase64(arquivo);
    return callFunction("nfe-titular", {
      action: "salvar",
      farm_id: farmId,
      nome: f.nome,
      cpf: f.cpf,
      email: f.email,
      endereco: { cep: f.cep, logradouro: f.logradouro, numero: f.numero, complemento: f.complemento, bairro: f.bairro, cidade: f.cidade, uf: f.uf, codigo_municipio: f.codigo_municipio },
      certificado,
      senha: f.senha,
    });
  }, () => {
    onClose();
    onSalvo();
  });

  return (
    <Modal open={open} onClose={onClose} title={owner ? `Certificado de ${owner.nome}` : "Adicionar titular"} wide
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>{salvar.isPending ? "Enviando..." : "Salvar e buscar notas"}</button>
      </>}>
      <div className="space-y-3">
        <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-600">
          Use o certificado <b>A1 (arquivo .pfx)</b> do e-CPF do próprio titular. O arquivo e a senha vão direto para a Nuvem Fiscal, que faz a consulta na SEFAZ. Eles não ficam guardados no app.
        </p>
        <Grid>
          <Field label="Nome completo"><input className="input" value={f.nome} onChange={(e) => set("nome", e.target.value)} /></Field>
          <Field label="CPF"><input className="input" inputMode="numeric" value={f.cpf} disabled={!!owner} onChange={(e) => set("cpf", e.target.value)} placeholder="000.000.000-00" /></Field>
          <Field label="E-mail" hint="A Nuvem Fiscal pede um e-mail de contato do titular."><input className="input" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
          <Field label="CEP" hint={buscandoCep ? "Buscando endereço..." : "Preenche a cidade sozinho."}>
            <input className="input" inputMode="numeric" value={f.cep} onChange={(e) => set("cep", e.target.value)} onBlur={buscarCep} placeholder="00000-000" />
          </Field>
        </Grid>
        <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
          <Field label="Rua ou estrada"><input className="input" value={f.logradouro} onChange={(e) => set("logradouro", e.target.value)} /></Field>
          <Field label="Número"><input className="input" value={f.numero} onChange={(e) => set("numero", e.target.value)} placeholder="S/N" /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_5.5rem]">
          <Field label="Bairro ou localidade"><input className="input" value={f.bairro} onChange={(e) => set("bairro", e.target.value)} /></Field>
          <Field label="Cidade" hint={f.codigo_municipio ? `Código IBGE ${f.codigo_municipio}` : "Informe o CEP para achar o código da cidade."}>
            <input className="input" value={f.cidade} onChange={(e) => set("cidade", e.target.value)} />
          </Field>
          <Field label="UF">
            <select className="input" value={f.uf} onChange={(e) => set("uf", e.target.value)}>
              <option value="">—</option>
              {UFS.map((u) => <option key={u}>{u}</option>)}
            </select>
          </Field>
        </div>
        <Grid>
          <Field label="Certificado A1 (.pfx ou .p12)">
            <input className="input" type="file" accept=".pfx,.p12,application/x-pkcs12" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Senha do certificado"><input className="input" type="password" autoComplete="off" value={f.senha} onChange={(e) => set("senha", e.target.value)} /></Field>
        </Grid>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
