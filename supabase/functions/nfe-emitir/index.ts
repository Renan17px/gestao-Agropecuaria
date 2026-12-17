// Emissão de NF-e de venda pelo titular (dono pessoa física) via Nuvem Fiscal.
//
// POST { action: "configurar", farm_id, owner_id, config }    regras fiscais do titular
// POST { action: "cnpj", farm_id, cnpj }                       endereço do comprador pelo CNPJ
// POST { action: "emitir", farm_id, owner_id, venda }          emite e espera a SEFAZ
// POST { action: "consultar", farm_id, emission_id }           atualiza o status
// POST { action: "cancelar", farm_id, emission_id, justificativa }
// POST { action: "pdf" | "xml", farm_id, emission_id }         devolve o arquivo em base64
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { admin, cors, HttpError, json, onlyDigits, requireGestor } from "../_shared/http.ts";
import { nf, nfBytes, NuvemFiscalError } from "../_shared/nuvemfiscal.ts";
import { type Configuracao, type Destinatario, montarNfe, UF_IBGE, type Venda } from "../_shared/nfepayload.ts";

interface Dfe {
  id?: string;
  status?: string;
  numero?: number;
  serie?: number;
  chave?: string;
  autorizacao?: { codigo_status?: number; motivo_status?: string; mensagem?: string };
}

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
    if (e instanceof NuvemFiscalError) {
      console.error("nuvem fiscal", e.status, JSON.stringify(e.body));
      return json({ error: `Nuvem Fiscal: ${e.message}` }, 502);
    }
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Erro inesperado no servidor." }, 500);
  }
});

async function titular(farmId: string, ownerId: unknown) {
  if (typeof ownerId !== "string") throw new HttpError(400, "Titular inválido.");
  const { data, error } = await admin().from("fiscal_owners").select("id, cpf, uf, codigo_municipio, status").eq("id", ownerId).eq("farm_id", farmId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Titular não encontrado.");
  return data as { id: string; cpf: string; uf: string | null; codigo_municipio: string | null; status: string };
}

const CSTS = ["00", "40", "41", "50", "51", "90", "102", "103", "300", "400"];

async function configurar(farmId: string, ownerId: unknown, c: Record<string, unknown>) {
  const o = await titular(farmId, ownerId);
  const str = (k: string) => (typeof c[k] === "string" ? (c[k] as string).trim() : "");
  const num = (k: string, d: number) => (c[k] === undefined || c[k] === null || c[k] === "" ? d : Number(c[k]));
  const cfg = {
    owner_id: o.id,
    farm_id: farmId,
    ambiente: c.ambiente === "producao" ? "producao" : "homologacao",
    inscricao_estadual: onlyDigits(str("inscricao_estadual")) || (str("inscricao_estadual").toUpperCase() === "ISENTO" ? "ISENTO" : null),
    crt: num("crt", 3),
    serie: num("serie", 1),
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
  if (!CSTS.includes(cfg.cst_icms_interna as string) || !CSTS.includes(cfg.cst_icms_interestadual as string)) throw new HttpError(400, "CST de ICMS não suportado.");
  if (cfg.ambiente === "producao") {
    if (!cfg.revisado_contador) throw new HttpError(400, "Antes de emitir em produção, confirme que o contador conferiu as regras.");
    if (!cfg.inscricao_estadual) throw new HttpError(400, "Informe a inscrição estadual de produtor rural para emitir em produção.");
  }
  for (const k of ["proximo_numero_homologacao", "proximo_numero_producao"]) {
    if (c[k] !== undefined && c[k] !== null && c[k] !== "") {
      const n = Number(c[k]);
      if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "Número da próxima nota inválido.");
      cfg[k] = n;
    }
  }

  // A Nuvem Fiscal precisa saber o regime e o ambiente de emissão do titular.
  await nf("PUT", `/empresas/${o.cpf}/nfe`, { CRT: cfg.crt, ambiente: cfg.ambiente });

  const { error } = await admin().from("fiscal_emission_settings").upsert(cfg, { onConflict: "owner_id" });
  if (error) throw new HttpError(400, error.message);
  return { ok: true };
}

async function buscarCnpj(cnpj: string) {
  if (cnpj.length !== 14) throw new HttpError(400, "CNPJ deve ter 14 dígitos.");
  const r = await nf<Record<string, any>>("GET", `/cnpj/${cnpj}`);
  const e = r.endereco ?? {};
  return {
    nome: r.razao_social ?? "",
    logradouro: [e.tipo_logradouro, e.logradouro].filter(Boolean).join(" "),
    numero: e.numero ?? "",
    complemento: e.complemento ?? "",
    bairro: e.bairro ?? "",
    cep: e.cep ?? "",
    uf: e.uf ?? "",
    cidade: e.municipio?.descricao ?? "",
    codigo_municipio: e.municipio?.codigo_ibge ?? "",
    email: r.email ?? "",
  };
}

function validarVenda(v: Record<string, any>): Omit<Venda, "numero" | "data"> {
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

const traduzStatus = (s?: string) => (["pendente", "autorizado", "rejeitado", "denegado", "cancelado", "erro"].includes(s ?? "") ? s! : "erro");
const mensagem = (d: Dfe) => [d.autorizacao?.codigo_status, d.autorizacao?.motivo_status ?? d.autorizacao?.mensagem].filter(Boolean).join(" - ") || null;

async function emitir(farmId: string, ownerId: unknown, v: Record<string, any>, transactionId: unknown, partnerId: unknown, userId: string) {
  const db = admin();
  const o = await titular(farmId, ownerId);
  if (!o.uf || !o.codigo_municipio) throw new HttpError(400, "Atualize o cadastro do titular (envie o certificado de novo) para gravar o endereço dele.");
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

  // Reenvio de uma nota rejeitada usa o mesmo número; senão reserva um novo.
  let emissionId: string | null = typeof v.reenviar_id === "string" ? v.reenviar_id : null;
  let numero: number;
  if (emissionId) {
    const { data: ant } = await db.from("fiscal_emissions").select("id, numero, status, ambiente").eq("id", emissionId).eq("farm_id", farmId).maybeSingle();
    if (!ant || !["rejeitado", "erro"].includes(ant.status) || ant.ambiente !== cfg.ambiente) throw new HttpError(400, "Só dá para reenviar nota rejeitada, no mesmo ambiente.");
    numero = ant.numero;
  } else {
    const { data: n, error: nErr } = await db.rpc("reserve_nfe_number", { p_owner_id: o.id, p_ambiente: cfg.ambiente });
    if (nErr) throw new HttpError(400, nErr.message);
    numero = n as number;
  }

  const data = new Date();
  const { infNFe, totais } = montarNfe(cfg as Configuracao, { cpf: o.cpf, uf: o.uf, codigo_municipio: o.codigo_municipio }, { ...venda, numero, data });
  const linha = {
    farm_id: farmId,
    owner_id: o.id,
    partner_id: typeof partnerId === "string" ? partnerId : null,
    transaction_id: typeof transactionId === "string" ? transactionId : null,
    ambiente: cfg.ambiente,
    status: "pendente",
    serie: cfg.serie,
    numero,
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

  let dfe: Dfe;
  try {
    dfe = await nf<Dfe>("POST", "/nfe", { infNFe, ambiente: cfg.ambiente, referencia: `${emissionId}-${numero}-${Date.now()}` });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("fiscal_emissions").update({ status: "erro", mensagem: msg.slice(0, 1000) }).eq("id", emissionId);
    return { ok: false, emission_id: emissionId, status: "erro", mensagem: msg };
  }
  // A SEFAZ costuma responder em poucos segundos; espera um pouco se vier "pendente".
  for (let i = 0; i < 6 && dfe.status === "pendente" && dfe.id; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    dfe = await nf<Dfe>("GET", `/nfe/${dfe.id}`);
  }
  const upd = { nuvem_id: dfe.id ?? null, status: traduzStatus(dfe.status), chave_acesso: dfe.chave ?? null, mensagem: mensagem(dfe) };
  await db.from("fiscal_emissions").update(upd).eq("id", emissionId);
  return { ok: upd.status === "autorizado", emission_id: emissionId, ...upd };
}

async function emissao(farmId: string, id: unknown) {
  if (typeof id !== "string") throw new HttpError(400, "Nota inválida.");
  const { data, error } = await admin().from("fiscal_emissions").select("id, nuvem_id, status, chave_acesso, numero").eq("id", id).eq("farm_id", farmId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Nota não encontrada.");
  return data as { id: string; nuvem_id: string | null; status: string; chave_acesso: string | null; numero: number };
}

async function consultar(farmId: string, id: unknown) {
  const e = await emissao(farmId, id);
  if (!e.nuvem_id) return { status: e.status };
  const dfe = await nf<Dfe>("GET", `/nfe/${e.nuvem_id}`);
  const upd = { status: traduzStatus(dfe.status), chave_acesso: dfe.chave ?? e.chave_acesso, mensagem: mensagem(dfe) };
  await admin().from("fiscal_emissions").update(upd).eq("id", e.id);
  return upd;
}

async function cancelar(farmId: string, id: unknown, justificativa: unknown) {
  const e = await emissao(farmId, id);
  const j = typeof justificativa === "string" ? justificativa.trim() : "";
  if (j.length < 15) throw new HttpError(400, "A justificativa do cancelamento precisa ter pelo menos 15 letras.");
  if (e.status !== "autorizado" || !e.nuvem_id) throw new HttpError(400, "Só dá para cancelar nota autorizada.");
  const ev = await nf<{ status?: string; codigo_status?: number; motivo_status?: string }>("POST", `/nfe/${e.nuvem_id}/cancelamento`, { justificativa: j.slice(0, 255) });
  const ok = ev.status === "registrado";
  await admin().from("fiscal_emissions").update({ status: ok ? "cancelado" : e.status, mensagem: [ev.codigo_status, ev.motivo_status].filter(Boolean).join(" - ") || null }).eq("id", e.id);
  if (!ok) throw new HttpError(400, `A SEFAZ não aceitou o cancelamento: ${ev.motivo_status ?? ev.status}. Lembre que o prazo é de 24 horas depois da autorização.`);
  return { ok: true };
}

async function arquivo(farmId: string, id: unknown, tipo: "pdf" | "xml") {
  const e = await emissao(farmId, id);
  if (!e.nuvem_id || !["autorizado", "cancelado"].includes(e.status)) throw new HttpError(400, "A nota ainda não foi autorizada.");
  const bytes = await nfBytes(`/nfe/${e.nuvem_id}/${tipo}`);
  return { nome: `NFe-${e.numero}${e.chave_acesso ? "-" + e.chave_acesso : ""}.${tipo}`, base64: encodeBase64(bytes) };
}
