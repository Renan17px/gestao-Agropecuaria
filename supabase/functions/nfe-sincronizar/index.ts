// Traz para o banco as NF-e que a Nuvem Fiscal já baixou da SEFAZ para os
// titulares da fazenda. A Nuvem Fiscal consulta a SEFAZ sozinha a cada 12 h
// (configurado em nfe-titular); aqui também pedimos uma consulta nova quando a
// última tem mais de 1 hora (a SEFAZ bloqueia quem consulta mais que isso).
//
// POST { farm_id }
import { admin, cors, HttpError, json, requireGestor } from "../_shared/http.ts";
import { ambiente, type DocDistribuicao, nf, NuvemFiscalError, nfText } from "../_shared/nuvemfiscal.ts";
import { direcao, lerNfe } from "../_shared/nfexml.ts";

const UMA_HORA = 60 * 60 * 1000;
const MAX_DOCS_POR_TITULAR = 400;

interface Owner {
  id: string;
  farm_id: string;
  cpf: string;
  ultimo_nsu: number;
  ultima_busca: string | null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const body = await req.json();
    await requireGestor(req, body.farm_id);
    const db = admin();
    const { data: owners, error } = await db
      .from("fiscal_owners")
      .select("id, farm_id, cpf, ultimo_nsu, ultima_busca")
      .eq("farm_id", body.farm_id)
      .in("status", ["ativo", "erro"]);
    if (error) throw error;
    const resultado = [];
    for (const o of (owners ?? []) as Owner[]) resultado.push(await sincronizar(o));
    return json({ ok: true, titulares: resultado });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: e instanceof NuvemFiscalError ? `Nuvem Fiscal: ${e.message}` : "Erro inesperado no servidor." }, 500);
  }
});

async function sincronizar(o: Owner) {
  const db = admin();
  const amb = ambiente();
  let novas = 0;
  let ultimo = Number(o.ultimo_nsu ?? 0);
  try {
    // 1) Pede uma consulta nova à SEFAZ, no máximo uma vez por hora.
    if (!o.ultima_busca || Date.now() - new Date(o.ultima_busca).getTime() > UMA_HORA) {
      try {
        await nf("POST", "/distribuicao/nfe", { cpf_cnpj: o.cpf, ambiente: amb, tipo_consulta: "dist-nsu", dist_nsu: ultimo });
      } catch (e) {
        // "Consumo indevido" / intervalo mínimo: seguimos com o que já está na Nuvem Fiscal.
        console.warn("pedido de distribuição não aceito", o.cpf.slice(0, 3), e instanceof Error ? e.message : e);
      }
    }

    // 2) Lê os documentos novos (NSU maior que o último que gravamos).
    const docs: DocDistribuicao[] = [];
    for (let skip = 0; docs.length < MAX_DOCS_POR_TITULAR; skip += 100) {
      const page = await nf<{ data?: DocDistribuicao[] }>("GET", "/distribuicao/nfe/documentos", undefined, {
        cpf_cnpj: o.cpf,
        ambiente: amb,
        dist_nsu: ultimo,
        $top: 100,
        $skip: skip,
      });
      const rows = page.data ?? [];
      docs.push(...rows.filter((d) => (d.nsu ?? 0) > ultimo));
      if (rows.length < 100) break;
    }
    docs.sort((a, b) => (a.nsu ?? 0) - (b.nsu ?? 0));

    for (const d of docs) {
      if (d.tipo_documento === "evento") {
        if (d.tipo_evento === "110111" && d.chave_acesso) {
          await db.from("fiscal_invoices").update({ situacao: "cancelada" }).eq("owner_id", o.id).eq("chave_acesso", d.chave_acesso);
        }
      } else if (d.chave_acesso) {
        if (await gravarNota(o, d)) novas++;
      }
      ultimo = Math.max(ultimo, d.nsu ?? 0);
    }

    await db.from("fiscal_owners").update({ ultimo_nsu: ultimo, ultima_busca: new Date().toISOString(), status: "ativo", ultimo_erro: null }).eq("id", o.id);
    return { owner_id: o.id, novas, ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("sincronizar", o.id, msg);
    await db.from("fiscal_owners").update({ ultimo_nsu: ultimo, ultima_busca: new Date().toISOString(), status: "erro", ultimo_erro: msg.slice(0, 500) }).eq("id", o.id);
    return { owner_id: o.id, novas, ok: false, erro: msg };
  }
}

/** Grava ou completa a nota. Devolve true se a nota é nova. */
async function gravarNota(o: Owner, d: DocDistribuicao): Promise<boolean> {
  const db = admin();
  const { data: atual } = await db.from("fiscal_invoices").select("id, resumo").eq("owner_id", o.id).eq("chave_acesso", d.chave_acesso!).maybeSingle();
  if (atual && !atual.resumo) return false; // já temos a nota completa

  const linha: Record<string, unknown> = {
    farm_id: o.farm_id,
    owner_id: o.id,
    chave_acesso: d.chave_acesso,
    nsu: d.nsu ?? null,
    nuvem_id: d.id,
    tipo_nfe: d.tipo_nfe ?? null,
    valor: d.valor_nfe ?? null,
    emitente_cpf_cnpj: d.emitente_cpf_cnpj ?? null,
    emitente_nome: d.emitente_nome_razao_social ?? null,
    emitente_ie: d.emitente_inscricao_estadual ?? null,
    numero_protocolo: d.numero_protocolo ?? null,
    data_emissao: d.data_recebimento ?? d.data_evento ?? null,
    resumo: d.resumo !== false,
  };

  if (d.resumo === false) {
    try {
      const xml = await nfText(`/distribuicao/nfe/documentos/${encodeURIComponent(d.id)}/xml`);
      const r = lerNfe(xml);
      Object.assign(linha, {
        xml,
        numero: r.numero,
        serie: r.serie,
        natureza_operacao: r.natureza_operacao,
        data_emissao: r.data_emissao ?? linha.data_emissao,
        tipo_nfe: r.tipo_nfe ?? linha.tipo_nfe,
        emitente_cpf_cnpj: r.emitente_cpf_cnpj ?? linha.emitente_cpf_cnpj,
        emitente_nome: r.emitente_nome ?? linha.emitente_nome,
        emitente_ie: r.emitente_ie ?? linha.emitente_ie,
        valor: r.valor ?? linha.valor,
      });
    } catch (e) {
      console.warn("xml indisponível", d.id, e instanceof Error ? e.message : e);
      linha.resumo = true;
    }
  }
  linha.direcao = direcao(o.cpf, linha.emitente_cpf_cnpj as string | null, linha.tipo_nfe as number | null);

  const { error } = await db.from("fiscal_invoices").upsert(linha, { onConflict: "owner_id,chave_acesso" });
  if (error) throw error;
  return !atual;
}
