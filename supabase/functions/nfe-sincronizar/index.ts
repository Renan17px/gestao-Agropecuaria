// Traz para o banco as NF-e em que os titulares da fazenda aparecem, a partir
// das "Notas Recebidas" da Notaas (beta). A Notaas consulta a SEFAZ sozinha com
// o certificado de cada titular e já registra a ciência da operação, o que
// libera o XML completo.
//
// POST { farm_id }
import { admin, cors, HttpError, json, requireGestor } from "../_shared/http.ts";
import { chaveDoTitular, notaas, notaasBytes, NotaasError, type Recebida } from "../_shared/notaas.ts";
import { direcao, lerNfe } from "../_shared/nfexml.ts";

const MAX_PAGINAS = 6; // 50 notas por página
const MAX_XML_POR_RODADA = 15; // a Notaas limita a 30 chamadas por minuto

interface Owner {
  id: string;
  farm_id: string;
  cpf: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const body = await req.json();
    await requireGestor(req, body.farm_id);
    const { data: owners, error } = await admin()
      .from("fiscal_owners")
      .select("id, farm_id, cpf")
      .eq("farm_id", body.farm_id)
      .in("status", ["ativo", "erro"]);
    if (error) throw error;
    const resultado = [];
    for (const o of (owners ?? []) as Owner[]) resultado.push(await sincronizar(o));
    return json({ ok: true, titulares: resultado });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: e instanceof NotaasError ? `Notaas: ${e.message}` : "Erro inesperado no servidor." }, 500);
  }
});

/** A resposta de /recebidas pode vir com a lista em nomes diferentes; aceita os prováveis. */
function lerPagina(r: unknown): { itens: Recebida[]; proximo: string | undefined } {
  if (Array.isArray(r)) return { itens: r as Recebida[], proximo: undefined };
  const o = (r ?? {}) as Record<string, any>;
  const base = o.data && !Array.isArray(o.data) && typeof o.data === "object" ? o.data : o;
  const lista = [base.items, base.itens, base.data, base.notas, base.documentos, base.results, base.recebidas].find(Array.isArray) ?? [];
  const prox = base.nextCursor ?? base.next_cursor ?? base.cursor?.next ?? base.pagination?.nextCursor ?? o.nextCursor;
  return { itens: lista as Recebida[], proximo: typeof prox === "string" && prox ? prox : undefined };
}

/** Só a forma da resposta (nomes de campo e tamanhos), sem dados das notas, para o log. */
function formato(r: unknown): unknown {
  if (Array.isArray(r)) return { lista: r.length, campos: r[0] && typeof r[0] === "object" ? Object.keys(r[0]) : [] };
  if (!r || typeof r !== "object") return typeof r;
  return Object.fromEntries(Object.entries(r as Record<string, unknown>).map(([k, v]) => [k, Array.isArray(v) ? { lista: v.length, campos: v[0] && typeof v[0] === "object" ? Object.keys(v[0]) : [] } : v && typeof v === "object" ? Object.keys(v) : typeof v]));
}

const num = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Number(v));

function cancelada(r: Recebida): boolean {
  if (String(r.situacao ?? "").toLowerCase().startsWith("cancel")) return true;
  return (r.eventos ?? []).some((e) => [e.tipo, e.tpEvento, e.codigo].map(String).includes("110111") || /cancel/i.test(String(e.descricao ?? e.tipo ?? "")));
}

async function sincronizar(o: Owner) {
  const db = admin();
  let novas = 0;
  let xmls = 0;
  try {
    const chave = await chaveDoTitular(o.id);
    let cursor: string | undefined;
    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
      const r = await notaas<unknown>(chave, "GET", "/recebidas", undefined, { tipo: "nfe", limite: 50, cursor });
      const { itens, proximo } = lerPagina(r);
      if (pagina === 0) console.log("recebidas", JSON.stringify(formato(r)));
      let mudou = 0;
      for (const it of itens) {
        const res = await gravar(o, chave, it, xmls < MAX_XML_POR_RODADA);
        if (res.nova) novas++;
        if (res.xml) xmls++;
        if (res.mudou) mudou++;
      }
      // A lista vem da mais nova para a mais antiga: página sem novidade, paramos.
      if (!proximo || !itens.length || mudou === 0) break;
      cursor = proximo;
    }
    await db.from("fiscal_owners").update({ ultima_busca: new Date().toISOString(), status: "ativo", ultimo_erro: null }).eq("id", o.id);
    return { owner_id: o.id, novas, ok: true };
  } catch (e) {
    let msg = e instanceof Error ? e.message : String(e);
    if (e instanceof NotaasError && (e.status === 403 || e.status === 404)) {
      msg = "A busca de notas recebidas ainda não está liberada nesse projeto da Notaas. Peça o acesso em Notas Recebidas, no painel da Notaas.";
    } else if (e instanceof NotaasError && e.status === 401) {
      msg = "A Notaas recusou a chave de API deste titular. Cadastre a chave de novo.";
    }
    console.error("sincronizar", o.id, msg);
    await db.from("fiscal_owners").update({ ultima_busca: new Date().toISOString(), status: "erro", ultimo_erro: msg.slice(0, 500) }).eq("id", o.id);
    return { owner_id: o.id, novas, ok: false, erro: msg };
  }
}

/** Grava ou completa a nota. */
async function gravar(o: Owner, chaveApi: string, r: Recebida, podeBaixarXml: boolean) {
  const x = r as Record<string, any>;
  const chave = String(r.chaveAcesso ?? x.chave ?? x.chave_acesso ?? x.chNFe ?? "").replace(/\D/g, "");
  if (chave.length !== 44) return { nova: false, mudou: false, xml: false };
  const db = admin();
  const { data: atual } = await db.from("fiscal_invoices").select("id, resumo, situacao").eq("owner_id", o.id).eq("chave_acesso", chave).maybeSingle();
  const situacao = cancelada(r) ? "cancelada" : "autorizada";
  const completa = String(r.nivelDetalhe ?? "").toLowerCase() !== "resumo";

  if (atual && !atual.resumo) {
    if (atual.situacao === situacao) return { nova: false, mudou: false, xml: false };
    await db.from("fiscal_invoices").update({ situacao }).eq("id", atual.id);
    return { nova: false, mudou: true, xml: false };
  }

  const e = r.emitente ?? {};
  const linha: Record<string, unknown> = {
    farm_id: o.farm_id,
    owner_id: o.id,
    chave_acesso: chave,
    nsu: num(r.nsu),
    provedor_id: chave,
    numero: r.numero != null ? String(r.numero) : null,
    serie: r.serie != null ? String(r.serie) : null,
    valor: num(r.valorTotal ?? r.valorLiquido),
    emitente_cpf_cnpj: String(e.cnpj ?? e.cpf ?? e.cpfCnpj ?? e.documento ?? "").replace(/\D/g, "") || null,
    emitente_nome: e.nome ?? e.razaoSocial ?? null,
    emitente_ie: e.ie ?? null,
    data_emissao: r.dhEmissao ?? null,
    resumo: true,
    situacao,
  };

  let xml = false;
  if (completa && podeBaixarXml) {
    try {
      const { bytes } = await notaasBytes(chaveApi, `/recebidas/nfe/${chave}/xml`);
      const texto = new TextDecoder().decode(bytes);
      const n = lerNfe(texto);
      xml = true;
      Object.assign(linha, {
        xml: texto,
        resumo: false,
        numero: n.numero ?? linha.numero,
        serie: n.serie ?? linha.serie,
        natureza_operacao: n.natureza_operacao,
        data_emissao: n.data_emissao ?? linha.data_emissao,
        tipo_nfe: n.tipo_nfe,
        emitente_cpf_cnpj: n.emitente_cpf_cnpj ?? linha.emitente_cpf_cnpj,
        emitente_nome: n.emitente_nome ?? linha.emitente_nome,
        emitente_ie: n.emitente_ie ?? linha.emitente_ie,
        valor: n.valor ?? linha.valor,
      });
    } catch (err) {
      // 409 = a Notaas ainda só tem o resumo. Fica para a próxima busca.
      if (!(err instanceof NotaasError && err.status === 409)) console.warn("xml indisponível", chave.slice(-6), err instanceof Error ? err.message : err);
    }
  }
  linha.direcao = direcao(o.cpf, linha.emitente_cpf_cnpj as string | null, (linha.tipo_nfe as number | null) ?? null);

  const { error } = await db.from("fiscal_invoices").upsert(linha, { onConflict: "owner_id,chave_acesso" });
  if (error) throw error;
  return { nova: !atual, mudou: !atual || xml, xml };
}
