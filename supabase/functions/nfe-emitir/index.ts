// Emissão de NF-e de venda pelo titular (dono pessoa física) via Notaas.
// Cada titular usa a chave de API do próprio projeto na Notaas (guardada no Vault).
// O ambiente (homologação ou produção) é o do projeto na Notaas; aqui guardamos
// o mesmo valor para mostrar no app e para exigir a conferência do contador.
//
// POST { action: "configurar", farm_id, owner_id, config }    regras fiscais do titular
// POST { action: "cnpj", farm_id, cnpj }                       endereço do comprador pelo CNPJ
// POST { action: "emitir", farm_id, owner_id, venda }          emite e espera a SEFAZ
// POST { action: "consultar", farm_id, emission_id }           atualiza o status
// POST { action: "cancelar", farm_id, emission_id, justificativa }
// POST { action: "pdf" | "xml", farm_id, emission_id }         devolve o arquivo em base64
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { admin, cors, HttpError, json, onlyDigits, requireGestor } from "../_shared/http.ts";
import { chaveDoTitular, lerStatus, notaas, notaasBytes, NotaasError, type StatusNfe } from "../_shared/notaas.ts";
import { buscarCnpj } from "../_shared/consultas.ts";
import { type Configuracao, CSTS_ICMS, type Destinatario, montarNfe, UF_IBGE, type Venda } from "../_shared/nfepayload.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const b = await req.json();
    const userId = await requireGestor(req, b.farm_id);
    switch (b.action) {
      case "configurar": return json(await configurar(b.farm_id, b.owner_id, b.config ?? {}));
      case "cnpj": return json(await buscarCnpj(onlyDigits(b.cnpj)));
      case "emitir": return json(await emitir(b.farm_id, b.owner_id, b.venda ?? {}, b.transaction_id ?? null, b.partner_id ?? null, userId));
      case "consultar": return json(await consultar(b.farm_id, b.emission_id));
      case "cancelar": return json(await cancelar(b.farm_id, b.emission_id, b.justificativa));
      case "pdf": return json(await arquivo(b.farm_id, b.emission_id, "pdf"));
      case "xml": return json(await arquivo(b.farm_id, b.emission_id, "xml"));
      default: throw new HttpError(400, "Ação desconhecida.");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof NotaasError) {
      console.error("notaas", e.status, JSON.stringify(e.body));
      return json({ error: `Notaas: ${e.message}` }, 502);
    }
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Erro inesperado no servidor." }, 500);
  }
});

async function titular(farmId: string, ownerId: unknown) {
  if (typeof ownerId !== "string") throw new HttpError(400, "Titular inválido.");
  const { data, error } = await admin().from("fiscal_owners").select("id, cpf, uf, status").eq("id", ownerId).eq("farm_id", farmId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Titular não encontrado.");
  return data as { id: string; cpf: string; uf: string | null; status: string };
}

async function configurar(farmId: string, ownerId: unknown, c: Record<string, unknown>) {
  const o = await titular(farmId, ownerId);
  const str = (k: string) => (typeof c[k] === "string" ? (c[k] as string).trim() : "");
  const num = (k: string, d: number) => (c[k] === undefined || c[k] === null || c[k] === "" ? d : Number(c[k]));
  const cfg = {
    owner_id: o.id,
    farm_id: farmId,
    ambiente: c.ambiente === "producao" ? "producao" : "homologacao",
    inscricao_estadual: onlyDigits(str("inscricao_estadual")) || (str("inscricao_estadual").toUpperCase() === "ISENTO" ? "ISENTO" : null),
    crt: 3, // produtor rural com CPF: sempre Regime Normal
    serie: num("serie", 920),
    natureza_operacao: str("natureza_operacao") || "Venda de produção do estabelecimento",
    cfop_interna: str("cfop_interna") || "5101",
    cfop_interestadual: str("cfop_interestadual") || "6101",
    ncm: onlyDigits(str("ncm")) || "01022990",
    cst_icms_interna: str("cst_icms_interna") || "41",
    aliquota_icms_interna: num("aliquota_icms_interna", 0),
    cst_icms_interestadual: str("cst_icms_interestadual") || "00",
    aliquota_icms_interestadual: num("aliquota_icms_interestadual", 12),
    cst_pis_cofins: str("cst_pis_cofins") || "08",
    info_complementar: str("info_complementar") || null,
    revisado_contador: c.revisado_contador === true,
  } as Record<string, unknown>;
  if (!CSTS_ICMS.includes(cfg.cst_icms_interna as string) || !CSTS_ICMS.includes(cfg.cst_icms_interestadual as string)) {
    throw new HttpError(400, "CST de ICMS não serve para produtor rural (use 00, 40, 41, 50, 51 ou 90).");
  }
  if (!Number.isInteger(cfg.serie) || (cfg.serie as number) < 920 || (cfg.serie as number) > 969) throw new HttpError(400, "Produtor rural com CPF usa série de 920 a 969.");
  if (cfg.ambiente === "producao") {
    if (!cfg.revisado_contador) throw new HttpError(400, "Antes de emitir em produção, confirme que o contador conferiu as regras.");
    if (!/^\d{2,14}$/.test(String(cfg.inscricao_estadual ?? ""))) throw new HttpError(400, "Informe a inscrição estadual de produtor rural (só números) para emitir em produção.");
  }
  const { error } = await admin().from("fiscal_emission_settings").upsert(cfg, { onConflict: "owner_id" });
  if (error) throw new HttpError(400, error.message);
  return { ok: true };
}

function validarVenda(v: Record<string, any>): Omit<Venda, "data"> {
  const d = (v.destinatario ?? {}) as Record<string, any>;
  const documento = onlyDigits(d.documento);
  if (!d.nome?.trim()) throw new HttpError(400, "Informe o nome do comprador.");
  if (documento.length !== 11 && documento.length !== 14) throw new HttpError(400, "CPF ou CNPJ do comprador inválido.");
  for (const [k, label] of [["logradouro", "rua"], ["bairro", "bairro"], ["cidade", "cidade"], ["uf", "UF"]]) {
    if (!String(d[k] ?? "").trim()) throw new HttpError(400, `Endereço do comprador incompleto: falta ${label}.`);
  }
  if (!/^\d{7}$/.test(onlyDigits(d.codigo_municipio))) throw new HttpError(400, "Falta o código IBGE da cidade do comprador. Preencha pelo CEP.");
  if (!UF_IBGE[String(d.uf).toUpperCase()]) throw new HttpError(400, "UF do comprador inválida.");
  const contribuinte = ["1", "2", "9"].includes(String(d.contribuinte)) ? String(d.contribuinte) as "1" | "2" | "9" : "9";
  if (contribuinte === "1" && !onlyDigits(d.ie)) throw new HttpError(400, "Informe a inscrição estadual do comprador (ele é contribuinte do ICMS).");
  const destinatario: Destinatario = {
    nome: String(d.nome).trim(), documento, ie: onlyDigits(d.ie) || null, contribuinte, email: d.email?.trim() || null,
    logradouro: String(d.logradouro).trim(), numero: String(d.numero ?? "").trim() || "S/N", complemento: d.complemento?.trim() || null,
    bairro: String(d.bairro).trim(), codigo_municipio: onlyDigits(d.codigo_municipio), cidade: String(d.cidade).trim(),
    uf: String(d.uf).toUpperCase(), cep: onlyDigits(d.cep) || null,
  };
  const itens = (Array.isArray(v.itens) ? v.itens : []).map((it: Record<string, any>) => ({
    descricao: String(it.descricao ?? "").trim(),
    cabecas: Number(it.cabecas),
    valor: Number(it.valor),
    peso_kg: it.peso_kg ? Number(it.peso_kg) : null,
  }));
  if (!itens.length) throw new HttpError(400, "Inclua pelo menos um item.");
  for (const it of itens) {
    if (!it.descricao) throw new HttpError(400, "Descreva cada item (ex.: Bovinos machos para abate).");
    if (!Number.isInteger(it.cabecas) || it.cabecas < 1) throw new HttpError(400, "Quantidade de cabeças inválida.");
    if (!(it.valor > 0)) throw new HttpError(400, "Valor do item inválido.");
  }
  const gtaNum = String(v.gta?.numero ?? "").trim();
  return {
    destinatario,
    itens,
    frete: [0, 1, 2, 9].includes(Number(v.frete)) ? Number(v.frete) as 0 | 1 | 2 | 9 : 1,
    pagamento: ["17", "18", "15", "99", "90"].includes(String(v.pagamento)) ? v.pagamento : "18",
    gta: gtaNum ? { numero: gtaNum, serie: String(v.gta?.serie ?? "").trim() || null, uf: String(v.gta?.uf ?? "").trim().toUpperCase() || null } : null,
    observacao: String(v.observacao ?? "").trim() || null,
  };
}

const UPD = (st: StatusNfe) => ({
  status: st.status,
  ...(st.chave ? { chave_acesso: st.chave } : {}),
  ...(st.numero ? { numero: st.numero } : {}),
  ...(st.serie !== null ? { serie: st.serie } : {}),
  mensagem: st.mensagem,
});

async function emitir(farmId: string, ownerId: unknown, v: Record<string, any>, transactionId: unknown, partnerId: unknown, userId: string) {
  const db = admin();
  const o = await titular(farmId, ownerId);
  if (!o.uf) throw new HttpError(400, "Informe a UF do titular no cadastro dele.");
  const chave = await chaveDoTitular(o.id);
  const { data: cfg, error: cErr } = await db.from("fiscal_emission_settings").select("*").eq("owner_id", o.id).maybeSingle();
  if (cErr) throw cErr;
  if (!cfg) throw new HttpError(400, "Configure a emissão deste titular primeiro (aba Configurar emissão).");
  const venda = validarVenda(v);

  if (typeof transactionId === "string") {
    const { data: t } = await db.from("transactions").select("id").eq("id", transactionId).eq("farm_id", farmId).maybeSingle();
    if (!t) throw new HttpError(400, "Lançamento do financeiro não encontrado.");
  }
  if (typeof partnerId === "string") {
    const { data: p } = await db.from("partners").select("id").eq("id", partnerId).eq("farm_id", farmId).maybeSingle();
    if (!p) throw new HttpError(400, "Comprador não encontrado nos parceiros.");
  }

  // Reenvio de nota rejeitada reaproveita a mesma linha; a Notaas dá o número.
  let emissionId: string | null = typeof v.reenviar_id === "string" ? v.reenviar_id : null;
  if (emissionId) {
    const { data: ant } = await db.from("fiscal_emissions").select("id, status, ambiente").eq("id", emissionId).eq("farm_id", farmId).maybeSingle();
    if (!ant || !["rejeitado", "erro"].includes(ant.status) || ant.ambiente !== cfg.ambiente) throw new HttpError(400, "Só dá para reenviar nota rejeitada, no mesmo ambiente.");
  }

  const data = new Date();
  const { body, totais } = montarNfe(cfg as Configuracao, { uf: o.uf }, { ...venda, data });
  const linha = {
    farm_id: farmId,
    owner_id: o.id,
    partner_id: typeof partnerId === "string" ? partnerId : null,
    transaction_id: typeof transactionId === "string" ? transactionId : null,
    ambiente: cfg.ambiente,
    status: "pendente",
    provedor_id: null,
    chave_acesso: null,
    serie: cfg.serie,
    numero: null,
    data_emissao: data.toISOString(),
    valor: totais.valor,
    cabecas: totais.cabecas,
    peso_kg: totais.peso_kg,
    destinatario: venda.destinatario,
    itens: venda.itens,
    gta: venda.gta ? [venda.gta.serie, venda.gta.numero].filter(Boolean).join("-") : null,
    mensagem: null,
    created_by: userId,
  };
  if (emissionId) {
    const { error } = await db.from("fiscal_emissions").update(linha).eq("id", emissionId);
    if (error) throw error;
  } else {
    const { data: ins, error } = await db.from("fiscal_emissions").insert(linha).select("id").single();
    if (error) throw error;
    emissionId = ins.id as string;
  }

  let invoiceId: string;
  try {
    const r = await notaas<Record<string, any>>(chave, "POST", "/nfe/emitir", body);
    invoiceId = String(r?.invoiceId ?? r?.id ?? r?.data?.invoiceId ?? "");
    if (!invoiceId) throw new NotaasError("A Notaas não devolveu o identificador da nota.", 502, r);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("fiscal_emissions").update({ status: "erro", mensagem: msg.slice(0, 1000) }).eq("id", emissionId);
    return { ok: false, emission_id: emissionId, status: "erro", mensagem: msg };
  }
  await db.from("fiscal_emissions").update({ provedor_id: invoiceId }).eq("id", emissionId);

  // A emissão é em fila: espera até ~15 s pela SEFAZ. Se não vier, fica "pendente"
  // e a tela atualiza depois pelo botão de consultar.
  let st: StatusNfe = { status: "pendente", bruto: null, chave: null, numero: null, serie: null, protocolo: null, xmlUrl: null, danfeUrl: null, mensagem: null };
  for (let i = 0; i < 8 && st.status === "pendente"; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 2000));
    try {
      st = lerStatus(await notaas(chave, "GET", `/nfe/invoices/${invoiceId}/status`));
    } catch (e) {
      console.warn("status", e instanceof Error ? e.message : e);
    }
  }
  const upd = UPD(st);
  await db.from("fiscal_emissions").update(upd).eq("id", emissionId);
  return { ok: upd.status === "autorizado", emission_id: emissionId, ...upd };
}

async function emissao(farmId: string, id: unknown) {
  if (typeof id !== "string") throw new HttpError(400, "Nota inválida.");
  const { data, error } = await admin().from("fiscal_emissions").select("id, owner_id, provedor_id, status, chave_acesso, numero").eq("id", id).eq("farm_id", farmId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Nota não encontrada.");
  return data as { id: string; owner_id: string; provedor_id: string | null; status: string; chave_acesso: string | null; numero: number | null };
}

async function statusAtual(chave: string, invoiceId: string) {
  return lerStatus(await notaas(chave, "GET", `/nfe/invoices/${invoiceId}/status`));
}

async function consultar(farmId: string, id: unknown) {
  const e = await emissao(farmId, id);
  if (!e.provedor_id) return { status: e.status };
  const st = await statusAtual(await chaveDoTitular(e.owner_id), e.provedor_id);
  const upd = UPD(st);
  await admin().from("fiscal_emissions").update(upd).eq("id", e.id);
  return upd;
}

async function cancelar(farmId: string, id: unknown, justificativa: unknown) {
  const e = await emissao(farmId, id);
  const j = typeof justificativa === "string" ? justificativa.trim() : "";
  if (j.length < 15) throw new HttpError(400, "A justificativa do cancelamento precisa ter pelo menos 15 letras.");
  if (e.status !== "autorizado" || !e.provedor_id) throw new HttpError(400, "Só dá para cancelar nota autorizada.");
  const chave = await chaveDoTitular(e.owner_id);
  try {
    await notaas(chave, "POST", "/nfe/cancelar", { invoiceId: e.provedor_id, motivo: j.slice(0, 255) });
  } catch (err) {
    if (err instanceof NotaasError) throw new HttpError(400, `A SEFAZ não aceitou o cancelamento: ${err.message}. Lembre que o prazo é de 24 horas depois da autorização.`);
    throw err;
  }
  // O cancelamento também é em fila: confere o status algumas vezes.
  let st: StatusNfe | null = null;
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    st = await statusAtual(chave, e.provedor_id).catch(() => null);
    if (st?.status === "cancelado") break;
  }
  if (st?.status === "cancelado") {
    await admin().from("fiscal_emissions").update({ status: "cancelado", mensagem: st.mensagem }).eq("id", e.id);
    return { ok: true, status: "cancelado" };
  }
  await admin().from("fiscal_emissions").update({ mensagem: "Cancelamento pedido; aguardando a SEFAZ." }).eq("id", e.id);
  return { ok: true, status: e.status, aguardando: true };
}

async function arquivo(farmId: string, id: unknown, tipo: "pdf" | "xml") {
  const e = await emissao(farmId, id);
  if (!e.provedor_id || !["autorizado", "cancelado"].includes(e.status)) throw new HttpError(400, "A nota ainda não foi autorizada.");
  const chave = await chaveDoTitular(e.owner_id);
  let caminho = `/nfe/invoices/${e.provedor_id}/danfe`;
  if (tipo === "xml") {
    const st = await statusAtual(chave, e.provedor_id);
    if (!st.xmlUrl) throw new HttpError(404, "A Notaas ainda não liberou o XML desta nota. Tente de novo em instantes.");
    caminho = st.xmlUrl;
  }
  const { bytes } = await notaasBytes(chave, caminho);
  return { nome: `NFe-${e.numero ?? "s-n"}${e.chave_acesso ? "-" + e.chave_acesso : ""}.${tipo}`, base64: encodeBase64(bytes) };
}
