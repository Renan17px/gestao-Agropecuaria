// Emissão de NF-e de venda pelos titulares: notas emitidas, janela de emissão e
// regras fiscais de cada titular.
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Ban, Download, FileCheck2, FileCode2, Plus, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import {
  baixarBase64, byId, callFunction, useFarmQuery, useFiscalEmissions, useFiscalOwners, useFiscalSettings, usePartners,
  type FiscalEmission, type FiscalOwner, type FiscalSettings, type NfeDestinatario, type Transaction,
} from "@/lib/db";
import { addDays, fmtBRL, fmtData, fmtNum, hoje, parseNum } from "@/lib/format";
import { UFS } from "@/lib/ufs";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, Panel, Table } from "@/components/ui";
import { NumInput, PartnerSelect } from "@/components/selects";

const STATUS: Record<FiscalEmission["status"], { label: string; tone: "neutro" | "pasto" | "alerta" | "perigo" }> = {
  pendente: { label: "Aguardando SEFAZ", tone: "alerta" },
  autorizado: { label: "Autorizada", tone: "pasto" },
  rejeitado: { label: "Rejeitada", tone: "perigo" },
  denegado: { label: "Denegada", tone: "perigo" },
  cancelado: { label: "Cancelada", tone: "neutro" },
  erro: { label: "Erro", tone: "perigo" },
};

const recarregar = (qc: ReturnType<typeof useQueryClient>) =>
  qc.invalidateQueries({ predicate: (q) => ["fiscal_emissions", "fiscal_emission_settings"].includes(q.queryKey[0] as string) });

// ---------------------------------------------------------------------------
// Notas emitidas
// ---------------------------------------------------------------------------
export function Emitidas() {
  const owners = useFiscalOwners();
  const settings = useFiscalSettings();
  const emissions = useFiscalEmissions();
  const [modal, setModal] = useState<{ reenviar?: FiscalEmission } | null>(null);
  const ownerById = byId(owners.data);
  const configurados = (owners.data ?? []).filter((o) => o.status === "ativo" && settings.data?.some((s) => s.owner_id === o.id));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-stone-600">Notas de venda emitidas pelo app em nome dos titulares.</p>
        <button className="btn-primary" disabled={!configurados.length} onClick={() => setModal({})}><Plus className="h-4 w-4" /> Emitir nota de venda</button>
      </div>
      {!settings.isLoading && !configurados.length && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Para emitir, cadastre o titular com o certificado e preencha a aba <b>Configurar emissão</b>.
        </p>
      )}
      <ErrorNote error={emissions.error} />
      <Panel flush>
        {emissions.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Data</th><th>Nota</th><th>Comprador</th><th className="hidden md:table-cell">Cabeças</th><th className="text-right">Valor</th><th>Situação</th><th className="w-32"></th></tr>}
            empty={!emissions.data?.length && <EmptyState icon={<FileCheck2 className="h-8 w-8" />} title="Nenhuma nota emitida ainda" text="As notas emitidas em homologação servem só para teste e não têm valor fiscal." />}
          >
            {(emissions.data ?? []).map((e) => (
              <EmissaoLinha key={e.id} e={e} titular={(owners.data?.length ?? 0) > 1 ? ownerById.get(e.owner_id)?.nome : undefined} onReenviar={() => setModal({ reenviar: e })} />
            ))}
          </Table>
        )}
      </Panel>
      <EmitirModal open={modal !== null} onClose={() => setModal(null)} owners={configurados} settings={settings.data ?? []} reenviar={modal?.reenviar} />
    </>
  );
}

function EmissaoLinha({ e, titular, onReenviar }: { e: FiscalEmission; titular?: string; onReenviar: () => void }) {
  const { current } = useFarm();
  const qc = useQueryClient();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const st = STATUS[e.status];

  async function acao(nome: string, fn: () => Promise<unknown>) {
    setOcupado(nome);
    setErr(null);
    try {
      await fn();
    } catch (x) {
      setErr(x);
    } finally {
      setOcupado(null);
      await recarregar(qc);
    }
  }
  const base = { farm_id: current!.id, emission_id: e.id };
  const baixar = (tipo: "pdf" | "xml") =>
    acao(tipo, async () => {
      const r = await callFunction<{ nome: string; base64: string }>("nfe-emitir", { action: tipo, ...base });
      baixarBase64(r.nome, r.base64, tipo === "pdf" ? "application/pdf" : "application/xml");
    });
  const cancelar = () => {
    const j = window.prompt("Motivo do cancelamento (mínimo 15 letras). A SEFAZ só aceita até 24 horas depois da autorização.");
    if (j !== null) void acao("cancelar", () => callFunction("nfe-emitir", { action: "cancelar", ...base, justificativa: j }));
  };

  return (
    <>
      <tr className={e.status === "cancelado" ? "opacity-60" : ""}>
        <td className="whitespace-nowrap">{fmtData(e.data_emissao.slice(0, 10))}</td>
        <td className="whitespace-nowrap">
          Nº {e.numero} <span className="text-xs text-stone-500">série {e.serie}</span>
          {e.ambiente === "homologacao" && <span className="ml-1"><Badge tone="alerta">Teste</Badge></span>}
        </td>
        <td className="min-w-[10rem]">
          <span className="font-medium">{e.destinatario.nome}</span>
          <span className="block text-xs text-stone-500">{[e.gta && `GTA ${e.gta}`, titular].filter(Boolean).join(" · ") || e.destinatario.cidade + "/" + e.destinatario.uf}</span>
        </td>
        <td className="hidden md:table-cell">{e.cabecas ?? "—"}{e.peso_kg ? <span className="block text-xs text-stone-500">{fmtNum(e.peso_kg, 0)} kg</span> : null}</td>
        <td className="text-right whitespace-nowrap tabular-nums">{fmtBRL(e.valor)}</td>
        <td><Badge tone={st.tone}>{st.label}</Badge></td>
        <td>
          <div className="flex justify-end gap-0.5">
            {(e.status === "autorizado" || e.status === "cancelado") && <>
              <IconBtn label="Baixar DANFE (PDF)" onClick={() => baixar("pdf")} busy={ocupado === "pdf"}><Download className="h-4 w-4" /></IconBtn>
              <IconBtn label="Baixar XML" onClick={() => baixar("xml")} busy={ocupado === "xml"}><FileCode2 className="h-4 w-4" /></IconBtn>
            </>}
            {e.status === "autorizado" && <IconBtn label="Cancelar nota" onClick={cancelar} busy={ocupado === "cancelar"}><Ban className="h-4 w-4" /></IconBtn>}
            {e.status === "pendente" && <IconBtn label="Atualizar situação" onClick={() => acao("consultar", () => callFunction("nfe-emitir", { action: "consultar", ...base }))} busy={ocupado === "consultar"}><RefreshCw className="h-4 w-4" /></IconBtn>}
            {(e.status === "rejeitado" || e.status === "erro") && <IconBtn label="Corrigir e reenviar" onClick={onReenviar}><RotateCcw className="h-4 w-4" /></IconBtn>}
          </div>
        </td>
      </tr>
      {(e.mensagem && e.status !== "autorizado") || err ? (
        <tr>
          <td colSpan={7} className="pt-0">
            {e.mensagem && e.status !== "autorizado" && <p className="flex items-start gap-1 text-xs text-red-700"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />SEFAZ: {e.mensagem}</p>}
            <ErrorNote error={err} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function IconBtn({ label, onClick, busy, children }: { label: string; onClick: () => void; busy?: boolean; children: React.ReactNode }) {
  return (
    <button className="rounded-md p-1.5 text-stone-600 hover:bg-stone-100 disabled:opacity-40" onClick={onClick} disabled={busy} aria-label={label} title={label}>
      {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Janela de emissão
// ---------------------------------------------------------------------------
const DEST_VAZIO: NfeDestinatario = { nome: "", documento: "", ie: "", contribuinte: "1", email: "", logradouro: "", numero: "", complemento: "", bairro: "", codigo_municipio: "", cidade: "", uf: "", cep: "" };
type ItemForm = { descricao: string; cabecas: string; peso: string; valor: string };
const ITEM_VAZIO: ItemForm = { descricao: "Bovinos para abate", cabecas: "", peso: "", valor: "" };

function EmitirModal({ open, onClose, owners, settings, reenviar }: { open: boolean; onClose: () => void; owners: FiscalOwner[]; settings: FiscalSettings[]; reenviar?: FiscalEmission }) {
  const { current } = useFarm();
  const qc = useQueryClient();
  const partners = usePartners();
  const anteriores = useFiscalEmissions(open);
  const vendas = useFarmQuery<Pick<Transaction, "id" | "descricao" | "valor" | "data" | "partner_id">[]>(
    "transactions-vendas",
    (f) => supabase.from("transactions").select("id, descricao, valor, data, partner_id").eq("farm_id", f).eq("categoria", "venda_animais").gte("data", addDays(hoje(), -120)).order("data", { ascending: false }),
    [],
    open,
  );
  const [ownerId, setOwnerId] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [txId, setTxId] = useState("");
  const [d, setD] = useState<NfeDestinatario>(DEST_VAZIO);
  const [itens, setItens] = useState<ItemForm[]>([ITEM_VAZIO]);
  const [gta, setGta] = useState({ numero: "", serie: "", uf: "" });
  const [frete, setFrete] = useState("1");
  const [pagamento, setPagamento] = useState("18");
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ status: string; mensagem: string | null } | null>(null);
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setResultado(null);
    if (reenviar) {
      setOwnerId(reenviar.owner_id);
      setPartnerId(reenviar.partner_id ?? "");
      setTxId(reenviar.transaction_id ?? "");
      setD({ ...DEST_VAZIO, ...reenviar.destinatario });
      setItens(reenviar.itens.map((i) => ({ descricao: i.descricao, cabecas: String(i.cabecas), peso: i.peso_kg ? String(i.peso_kg).replace(".", ",") : "", valor: String(i.valor).replace(".", ",") })));
      const [serie, numero] = reenviar.gta?.includes("-") ? reenviar.gta.split("-", 2) : ["", reenviar.gta ?? ""];
      setGta({ numero, serie, uf: "" });
    } else {
      setOwnerId(owners[0]?.id ?? "");
      setPartnerId("");
      setTxId("");
      setD(DEST_VAZIO);
      setItens([ITEM_VAZIO]);
      setGta({ numero: "", serie: "", uf: "" });
      setObs("");
    }
  }, [open, reenviar]); // eslint-disable-line react-hooks/exhaustive-deps

  const cfg = settings.find((s) => s.owner_id === ownerId);
  const setDest = <K extends keyof NfeDestinatario>(k: K, v: NfeDestinatario[K]) => setD((s) => ({ ...s, [k]: v }));

  // Ao escolher o comprador, usa o endereço da última nota para o mesmo documento.
  function escolherParceiro(id: string) {
    setPartnerId(id);
    const p = partners.data?.find((x) => x.id === id);
    if (!p) return;
    const doc = (p.documento ?? "").replace(/\D/g, "");
    const ultima = anteriores.data?.find((e) => e.destinatario.documento === doc);
    setD(ultima ? { ...ultima.destinatario, nome: p.nome } : { ...DEST_VAZIO, nome: p.nome, documento: doc, cidade: p.cidade ?? "", uf: p.uf ?? "", email: p.email ?? "" });
  }
  function escolherVenda(id: string) {
    setTxId(id);
    const t = vendas.data?.find((x) => x.id === id);
    if (!t) return;
    if (t.partner_id && !partnerId) escolherParceiro(t.partner_id);
    if (itens.length === 1 && !itens[0].valor) setItens([{ ...itens[0], valor: String(t.valor).replace(".", ",") }]);
  }

  async function buscarEndereco() {
    if (!current) return;
    const doc = d.documento.replace(/\D/g, "");
    const cep = (d.cep ?? "").replace(/\D/g, "");
    setBuscando(true);
    setErr(null);
    try {
      if (doc.length === 14) {
        const r = await callFunction<Partial<NfeDestinatario>>("nfe-emitir", { action: "cnpj", farm_id: current.id, cnpj: doc });
        setD((s) => ({ ...s, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v)) }));
      } else if (cep.length === 8) {
        const r = await callFunction<{ logradouro: string; bairro: string; cidade: string; uf: string; codigo_municipio: string }>("nfe-titular", { action: "cep", farm_id: current.id, cep });
        setD((s) => ({ ...s, logradouro: s.logradouro || r.logradouro, bairro: s.bairro || r.bairro, cidade: r.cidade, uf: r.uf, codigo_municipio: r.codigo_municipio }));
      } else {
        throw new Error("Informe o CNPJ do comprador ou o CEP para buscar o endereço.");
      }
    } catch (x) {
      setErr(x);
    } finally {
      setBuscando(false);
    }
  }

  const total = itens.reduce((s, i) => s + (parseNum(i.valor) ?? 0), 0);

  async function emitir() {
    if (!current) return;
    setEnviando(true);
    setErr(null);
    setResultado(null);
    try {
      const r = await callFunction<{ status: string; mensagem: string | null }>("nfe-emitir", {
        action: "emitir",
        farm_id: current.id,
        owner_id: ownerId,
        partner_id: partnerId || null,
        transaction_id: txId || null,
        venda: {
          reenviar_id: reenviar?.id,
          destinatario: d,
          itens: itens.map((i) => ({ descricao: i.descricao, cabecas: parseNum(i.cabecas), valor: parseNum(i.valor), peso_kg: parseNum(i.peso) })),
          gta: gta.numero ? gta : null,
          frete: Number(frete),
          pagamento,
          observacao: obs,
        },
      });
      setResultado(r);
      if (r.status === "autorizado") setTimeout(onClose, 1500);
    } catch (x) {
      setErr(x);
    } finally {
      setEnviando(false);
      await recarregar(qc);
    }
  }

  return (
    <Modal open={open} onClose={onClose} wide title={reenviar ? `Reenviar nota Nº ${reenviar.numero}` : "Emitir nota de venda"}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Fechar</button>
        <button className="btn-primary" disabled={enviando || !cfg} onClick={emitir}>{enviando ? "Enviando à SEFAZ..." : `Emitir ${fmtBRL(total)}`}</button>
      </>}>
      <div className="space-y-4">
        {cfg && (cfg.ambiente === "homologacao"
          ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Ambiente de <b>teste (homologação)</b>: a nota vai para a SEFAZ, mas não tem valor fiscal.</p>
          : <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900">Ambiente de <b>produção</b>: a nota vale de verdade e só pode ser cancelada em até 24 horas.</p>)}
        <Grid>
          <Field label="Emitente (titular)">
            <select className="input" value={ownerId} disabled={!!reenviar} onChange={(e) => setOwnerId(e.target.value)}>
              {owners.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
            </select>
          </Field>
          <Field label="Venda no financeiro (opcional)" hint="Liga a nota ao lançamento da venda.">
            <select className="input" value={txId} onChange={(e) => escolherVenda(e.target.value)}>
              <option value="">Nenhuma</option>
              {(vendas.data ?? []).map((t) => <option key={t.id} value={t.id}>{fmtData(t.data)} · {t.descricao} · {fmtBRL(t.valor)}</option>)}
            </select>
          </Field>
        </Grid>

        <fieldset className="space-y-3 rounded-lg border border-stone-200 p-3">
          <legend className="px-1 text-sm font-semibold">Comprador</legend>
          <Grid>
            <Field label="Parceiro cadastrado"><PartnerSelect value={partnerId} onChange={escolherParceiro} vazio="Digitar os dados" tipos={["comprador", "frigorifico", "outro"]} /></Field>
            <Field label="Nome ou razão social"><input className="input" value={d.nome} onChange={(e) => setDest("nome", e.target.value)} /></Field>
            <Field label="CPF ou CNPJ"><input className="input" inputMode="numeric" value={d.documento} onChange={(e) => setDest("documento", e.target.value)} /></Field>
            <div className="grid grid-cols-[1fr_auto] items-end gap-2">
              <Field label="CEP"><input className="input" inputMode="numeric" value={d.cep ?? ""} onChange={(e) => setDest("cep", e.target.value)} /></Field>
              <button type="button" className="btn-ghost mb-px" disabled={buscando} onClick={buscarEndereco}>{buscando ? "Buscando..." : "Buscar endereço"}</button>
            </div>
          </Grid>
          <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
            <Field label="Rua ou estrada"><input className="input" value={d.logradouro} onChange={(e) => setDest("logradouro", e.target.value)} /></Field>
            <Field label="Número"><input className="input" value={d.numero} onChange={(e) => setDest("numero", e.target.value)} placeholder="S/N" /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_5.5rem]">
            <Field label="Bairro ou localidade"><input className="input" value={d.bairro} onChange={(e) => setDest("bairro", e.target.value)} /></Field>
            <Field label="Cidade" hint={d.codigo_municipio ? `Código IBGE ${d.codigo_municipio}` : "Use Buscar endereço para achar o código da cidade."}>
              <input className="input" value={d.cidade} onChange={(e) => setDest("cidade", e.target.value)} />
            </Field>
            <Field label="UF">
              <select className="input" value={d.uf} onChange={(e) => setDest("uf", e.target.value)}>
                <option value="">—</option>
                {UFS.map((u) => <option key={u}>{u}</option>)}
              </select>
            </Field>
          </div>
          <Grid cols={3}>
            <Field label="ICMS do comprador">
              <select className="input" value={d.contribuinte} onChange={(e) => setDest("contribuinte", e.target.value as NfeDestinatario["contribuinte"])}>
                <option value="1">Contribuinte (tem IE)</option>
                <option value="2">Isento de IE</option>
                <option value="9">Não contribuinte</option>
              </select>
            </Field>
            <Field label="Inscrição estadual"><input className="input" value={d.ie ?? ""} disabled={d.contribuinte !== "1"} onChange={(e) => setDest("ie", e.target.value)} /></Field>
            <Field label="E-mail (opcional)"><input className="input" type="email" value={d.email ?? ""} onChange={(e) => setDest("email", e.target.value)} /></Field>
          </Grid>
        </fieldset>

        <fieldset className="space-y-2 rounded-lg border border-stone-200 p-3">
          <legend className="px-1 text-sm font-semibold">Animais</legend>
          {itens.map((it, i) => {
            const set = (k: keyof ItemForm, v: string) => setItens((s) => s.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
            const cab = parseNum(it.cabecas), val = parseNum(it.valor), peso = parseNum(it.peso);
            return (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_6rem_8rem_9rem_auto] sm:items-end">
                <Field label={i === 0 ? "Descrição" : ""}><input className="input" value={it.descricao} onChange={(e) => set("descricao", e.target.value)} /></Field>
                <Field label={i === 0 ? "Cabeças" : ""}><NumInput value={it.cabecas} onChange={(v) => set("cabecas", v)} /></Field>
                <Field label={i === 0 ? "Peso vivo total" : ""}><NumInput value={it.peso} onChange={(v) => set("peso", v)} suffix="kg" /></Field>
                <Field label={i === 0 ? "Valor total" : ""} hint={val && cab ? `${fmtBRL(val / cab)}/cab${peso ? ` · ${fmtBRL(val / (peso / 30))}/@` : ""}` : undefined}>
                  <NumInput value={it.valor} onChange={(v) => set("valor", v)} suffix="R$" />
                </Field>
                <button type="button" className="btn-ghost mb-px text-red-700" disabled={itens.length === 1} onClick={() => setItens((s) => s.filter((_, j) => j !== i))} aria-label="Tirar item"><Trash2 className="h-4 w-4" /></button>
              </div>
            );
          })}
          <button type="button" className="btn-ghost" onClick={() => setItens((s) => [...s, { ...ITEM_VAZIO, descricao: "" }])}><Plus className="h-4 w-4" /> Outro tipo de animal</button>
        </fieldset>

        <Grid cols={3}>
          <Field label="GTA (número)"><input className="input" value={gta.numero} onChange={(e) => setGta((g) => ({ ...g, numero: e.target.value }))} /></Field>
          <Field label="Série da GTA"><input className="input" value={gta.serie} onChange={(e) => setGta((g) => ({ ...g, serie: e.target.value }))} /></Field>
          <Field label="UF da GTA">
            <select className="input" value={gta.uf} onChange={(e) => setGta((g) => ({ ...g, uf: e.target.value }))}>
              <option value="">—</option>
              {UFS.map((u) => <option key={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Frete">
            <select className="input" value={frete} onChange={(e) => setFrete(e.target.value)}>
              <option value="1">Por conta do comprador</option>
              <option value="0">Por conta do vendedor</option>
              <option value="2">Por conta de terceiros</option>
              <option value="9">Sem transporte</option>
            </select>
          </Field>
          <Field label="Pagamento">
            <select className="input" value={pagamento} onChange={(e) => setPagamento(e.target.value)}>
              <option value="18">Transferência ou depósito</option>
              <option value="17">PIX</option>
              <option value="15">Boleto</option>
              <option value="99">Outro / a combinar</option>
              <option value="90">Sem pagamento</option>
            </select>
          </Field>
          <Field label="Observação na nota"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        </Grid>

        {resultado && (
          <p className={`rounded-lg px-3 py-2 text-sm ${resultado.status === "autorizado" ? "bg-green-50 text-green-900" : "bg-red-50 text-red-800"}`}>
            {resultado.status === "autorizado" ? "Nota autorizada pela SEFAZ." : resultado.status === "pendente" ? "A SEFAZ ainda está processando. Atualize a situação na lista em instantes." : `Não autorizada: ${resultado.mensagem ?? resultado.status}`}
          </p>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Regras fiscais de cada titular
// ---------------------------------------------------------------------------
const CST_OPCOES: Array<[string, string]> = [
  ["00", "00 · Tributada integralmente"],
  ["40", "40 · Isenta"],
  ["41", "41 · Não tributada"],
  ["50", "50 · Suspensão"],
  ["51", "51 · Diferimento"],
  ["90", "90 · Outras"],
  ["102", "102 · Simples, sem crédito"],
  ["103", "103 · Simples, isenta"],
  ["300", "300 · Simples, imune"],
  ["400", "400 · Simples, não tributada"],
];

export function ConfigEmissao() {
  const owners = useFiscalOwners();
  const settings = useFiscalSettings();
  const ativos = (owners.data ?? []).filter((o) => o.status !== "pendente");
  if (owners.isLoading || settings.isLoading) return <Loading />;
  if (!ativos.length) return <EmptyState title="Cadastre um titular com certificado primeiro" text="A emissão usa o mesmo certificado A1 da busca de notas." />;
  return (
    <div className="space-y-5">
      <p className="rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-600">
        CFOP, NCM e ICMS da venda de gado mudam de estado para estado. Os valores abaixo são só um ponto de partida: <b>peça ao contador para conferir</b> antes de passar para produção.
      </p>
      {ativos.map((o) => <ConfigTitular key={o.id} o={o} s={settings.data?.find((x) => x.owner_id === o.id)} />)}
    </div>
  );
}

function ConfigTitular({ o, s }: { o: FiscalOwner; s?: FiscalSettings }) {
  const { current } = useFarm();
  const qc = useQueryClient();
  const inicial = useMemo(() => ({
    ambiente: s?.ambiente ?? "homologacao",
    inscricao_estadual: s?.inscricao_estadual ?? "",
    crt: String(s?.crt ?? 3),
    serie: String(s?.serie ?? 1),
    proximo_numero_homologacao: String(s?.proximo_numero_homologacao ?? 1),
    proximo_numero_producao: String(s?.proximo_numero_producao ?? 1),
    natureza_operacao: s?.natureza_operacao ?? "Venda de produção do estabelecimento",
    cfop_interna: s?.cfop_interna ?? "5101",
    cfop_interestadual: s?.cfop_interestadual ?? "6101",
    ncm: s?.ncm ?? "01022990",
    cst_icms_interna: s?.cst_icms_interna ?? "41",
    aliquota_icms_interna: String(s?.aliquota_icms_interna ?? 0).replace(".", ","),
    cst_icms_interestadual: s?.cst_icms_interestadual ?? "00",
    aliquota_icms_interestadual: String(s?.aliquota_icms_interestadual ?? 12).replace(".", ","),
    cst_pis_cofins: s?.cst_pis_cofins ?? "08",
    info_complementar: s?.info_complementar ?? "",
    revisado_contador: s?.revisado_contador ?? false,
  }), [s]);
  const [f, setF] = useState(inicial);
  useEffect(() => setF(inicial), [inicial]);
  const [err, setErr] = useState<unknown>(null);
  const [salvo, setSalvo] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setSalvo(false); setF((x) => ({ ...x, [k]: v })); };

  async function salvar() {
    if (f.ambiente === "producao" && s?.ambiente !== "producao" && !window.confirm("Passar para produção? A partir daí as notas valem de verdade.")) return;
    setSalvando(true);
    setErr(null);
    try {
      await callFunction("nfe-emitir", {
        action: "configurar",
        farm_id: current!.id,
        owner_id: o.id,
        config: {
          ...f,
          crt: Number(f.crt),
          serie: Number(f.serie),
          aliquota_icms_interna: parseNum(f.aliquota_icms_interna) ?? 0,
          aliquota_icms_interestadual: parseNum(f.aliquota_icms_interestadual) ?? 0,
        },
      });
      setSalvo(true);
      await recarregar(qc);
    } catch (x) {
      setErr(x);
    } finally {
      setSalvando(false);
    }
  }

  const cst = (k: "cst_icms_interna" | "cst_icms_interestadual") => (
    <select className="input" value={f[k]} onChange={(e) => set(k, e.target.value)}>
      {CST_OPCOES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  return (
    <Panel title={`${o.nome}${s ? "" : " · ainda não configurado"}`} actions={<Badge tone={f.ambiente === "producao" ? "perigo" : "alerta"}>{f.ambiente === "producao" ? "Produção" : "Teste (homologação)"}</Badge>}>
      <div className="space-y-3">
        <Grid cols={3}>
          <Field label="Inscrição estadual de produtor"><input className="input" value={f.inscricao_estadual} onChange={(e) => set("inscricao_estadual", e.target.value)} /></Field>
          <Field label="Regime">
            <select className="input" value={f.crt} onChange={(e) => set("crt", e.target.value)}>
              <option value="3">Regime normal (produtor pessoa física)</option>
              <option value="1">Simples Nacional</option>
            </select>
          </Field>
          <Field label="Série"><input className="input" inputMode="numeric" value={f.serie} onChange={(e) => set("serie", e.target.value)} /></Field>
          <Field label="Próximo número (teste)"><input className="input" inputMode="numeric" value={f.proximo_numero_homologacao} onChange={(e) => set("proximo_numero_homologacao", e.target.value)} /></Field>
          <Field label="Próximo número (produção)" hint="Se o titular já emitia em outro sistema, continue a numeração dele.">
            <input className="input" inputMode="numeric" value={f.proximo_numero_producao} onChange={(e) => set("proximo_numero_producao", e.target.value)} />
          </Field>
          <Field label="NCM" hint="01022990: bovinos vivos, exceto reprodutores de raça pura."><input className="input" value={f.ncm} onChange={(e) => set("ncm", e.target.value)} /></Field>
        </Grid>
        <Field label="Natureza da operação"><input className="input" value={f.natureza_operacao} onChange={(e) => set("natureza_operacao", e.target.value)} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-3 rounded-lg border border-stone-200 p-3">
            <p className="text-sm font-semibold">Venda dentro do estado</p>
            <Grid>
              <Field label="CFOP"><input className="input" value={f.cfop_interna} onChange={(e) => set("cfop_interna", e.target.value)} /></Field>
              <Field label="Alíquota ICMS"><NumInput value={f.aliquota_icms_interna} onChange={(v) => set("aliquota_icms_interna", v)} suffix="%" /></Field>
            </Grid>
            <Field label="CST do ICMS">{cst("cst_icms_interna")}</Field>
          </div>
          <div className="space-y-3 rounded-lg border border-stone-200 p-3">
            <p className="text-sm font-semibold">Venda para outro estado</p>
            <Grid>
              <Field label="CFOP"><input className="input" value={f.cfop_interestadual} onChange={(e) => set("cfop_interestadual", e.target.value)} /></Field>
              <Field label="Alíquota ICMS"><NumInput value={f.aliquota_icms_interestadual} onChange={(v) => set("aliquota_icms_interestadual", v)} suffix="%" /></Field>
            </Grid>
            <Field label="CST do ICMS">{cst("cst_icms_interestadual")}</Field>
          </div>
        </div>
        <Grid>
          <Field label="PIS e COFINS">
            <select className="input" value={f.cst_pis_cofins} onChange={(e) => set("cst_pis_cofins", e.target.value)}>
              <option value="08">08 · Sem incidência</option>
              <option value="07">07 · Isenta</option>
              <option value="06">06 · Alíquota zero</option>
              <option value="09">09 · Suspensão</option>
              <option value="04">04 · Monofásica</option>
              <option value="05">05 · Substituição tributária</option>
            </select>
          </Field>
          <Field label="Texto fixo nas informações complementares"><input className="input" value={f.info_complementar} onChange={(e) => set("info_complementar", e.target.value)} placeholder="Ex.: ICMS diferido conforme art. ... do RICMS" /></Field>
        </Grid>
        <div className="flex flex-col gap-2 rounded-lg bg-stone-50 p-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[#1d2b15]" checked={f.revisado_contador} onChange={(e) => set("revisado_contador", e.target.checked)} /> O contador conferiu estas regras</label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-[#1d2b15]" checked={f.ambiente === "producao"} disabled={!f.revisado_contador} onChange={(e) => set("ambiente", e.target.checked ? "producao" : "homologacao")} />
            Emitir em produção (notas com valor fiscal)
          </label>
        </div>
        <div className="flex items-center justify-end gap-3">
          {salvo && <span className="text-sm text-[#3f6a1f]">Salvo.</span>}
          <button className="btn-primary" disabled={salvando} onClick={salvar}>{salvando ? "Salvando..." : "Salvar regras"}</button>
        </div>
        <ErrorNote error={err} />
      </div>
    </Panel>
  );
}
