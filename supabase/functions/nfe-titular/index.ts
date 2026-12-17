// Cadastra o titular (dono pessoa física) na Nuvem Fiscal, envia o certificado
// A1 e liga a busca automática de NF-e. O certificado e a senha passam por aqui
// direto para a Nuvem Fiscal e não são gravados no nosso banco.
//
// POST { action: "cep", farm_id, cep }
// POST { action: "salvar", farm_id, nome, cpf, email, endereco, certificado, senha }
// POST { action: "remover", farm_id, owner_id }
import { admin, cors, cpfValido, HttpError, json, onlyDigits, requireGestor } from "../_shared/http.ts";
import { ambiente, type Certificado, nf, NuvemFiscalError } from "../_shared/nuvemfiscal.ts";

interface Endereco {
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  codigo_municipio?: string;
  cidade?: string;
  uf?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const body = await req.json();
    await requireGestor(req, body.farm_id);
    switch (body.action) {
      case "cep":
        return json(await buscarCep(onlyDigits(body.cep)));
      case "salvar":
        return json(await salvar(body));
      case "remover":
        return json(await remover(body.farm_id, body.owner_id));
      default:
        throw new HttpError(400, "Ação desconhecida.");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof NuvemFiscalError) {
      console.error("nuvem fiscal", e.status, JSON.stringify(e.body));
      return json({ error: traduz(e) }, 502);
    }
    console.error(e);
    return json({ error: "Erro inesperado no servidor." }, 500);
  }
});

function traduz(e: NuvemFiscalError): string {
  const m = e.message.toLowerCase();
  if (m.includes("senha") || m.includes("password")) return "A senha do certificado não confere.";
  if (m.includes("certificado") && (m.includes("venc") || m.includes("expir"))) return "O certificado está vencido.";
  return `Nuvem Fiscal: ${e.message}`;
}

async function buscarCep(cep: string) {
  if (cep.length !== 8) throw new HttpError(400, "CEP deve ter 8 dígitos.");
  const r = await nf<{ logradouro?: string; bairro?: string; codigo_ibge?: string; municipio?: string; uf?: string; complemento?: string }>("GET", `/cep/${cep}`);
  return { cep, logradouro: r.logradouro ?? "", bairro: r.bairro ?? "", codigo_municipio: r.codigo_ibge ?? "", cidade: r.municipio ?? "", uf: r.uf ?? "", complemento: r.complemento ?? "" };
}

async function salvar(b: Record<string, unknown>) {
  const farmId = b.farm_id as string;
  const nome = typeof b.nome === "string" ? b.nome.trim() : "";
  const cpf = onlyDigits(b.cpf);
  const email = typeof b.email === "string" ? b.email.trim() : "";
  const end = (b.endereco ?? {}) as Endereco;
  const certificado = typeof b.certificado === "string" ? b.certificado.replace(/^data:[^,]*,/, "") : "";
  const senha = typeof b.senha === "string" ? b.senha : "";

  if (!nome) throw new HttpError(400, "Informe o nome do titular.");
  if (!cpfValido(cpf)) throw new HttpError(400, "CPF inválido.");
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, "Informe um e-mail válido.");
  for (const [k, label] of [["logradouro", "rua"], ["numero", "número"], ["bairro", "bairro"], ["codigo_municipio", "cidade (código IBGE)"], ["uf", "UF"]] as const) {
    if (!end[k] || !String(end[k]).trim()) throw new HttpError(400, `Endereço incompleto: falta ${label}.`);
  }
  if (!certificado) throw new HttpError(400, "Envie o arquivo do certificado (.pfx ou .p12).");
  if (!senha) throw new HttpError(400, "Informe a senha do certificado.");

  const db = admin();

  // 1) Empresa (titular) na Nuvem Fiscal: cria ou atualiza.
  const empresa = {
    cpf_cnpj: cpf,
    nome_razao_social: nome,
    email,
    endereco: {
      logradouro: String(end.logradouro).trim(),
      numero: String(end.numero).trim(),
      complemento: end.complemento?.trim() || undefined,
      bairro: String(end.bairro).trim(),
      codigo_municipio: onlyDigits(end.codigo_municipio),
      cidade: end.cidade?.trim() || undefined,
      uf: String(end.uf).trim().toUpperCase(),
      cep: onlyDigits(end.cep) || undefined,
      codigo_pais: "1058",
      pais: "Brasil",
    },
  };
  let existe = true;
  try {
    await nf("GET", `/empresas/${cpf}`);
  } catch (e) {
    if (e instanceof NuvemFiscalError && e.status === 404) existe = false;
    else throw e;
  }
  if (existe) await nf("PUT", `/empresas/${cpf}`, empresa);
  else await nf("POST", "/empresas", empresa);

  // 2) Certificado A1.
  const cert = await nf<Certificado>("PUT", `/empresas/${cpf}/certificado`, { certificado, password: senha });
  if (cert.cpf_cnpj && onlyDigits(cert.cpf_cnpj) !== cpf) {
    await nf("DELETE", `/empresas/${cpf}/certificado`).catch(() => undefined);
    throw new HttpError(400, "Esse certificado é de outro CPF/CNPJ. Envie o e-CPF do próprio titular.");
  }

  // 3) Busca automática (a Nuvem Fiscal consulta a SEFAZ sozinha) e ciência
  //    automática, que libera o XML completo das notas.
  await nf("PUT", `/empresas/${cpf}/distnfe`, {
    ambiente: ambiente(),
    distribuicao_automatica: true,
    distribuicao_intervalo_horas: 12,
    ciencia_automatica: true,
  });

  const { data, error } = await db
    .from("fiscal_owners")
    .upsert({
      farm_id: farmId,
      nome,
      cpf,
      status: "ativo",
      uf: empresa.endereco.uf,
      codigo_municipio: empresa.endereco.codigo_municipio,
      certificado_validade: cert.not_valid_after ?? null,
      certificado_titular: cert.nome_razao_social ?? cert.subject_name ?? null,
      ultimo_erro: null,
    }, { onConflict: "farm_id,cpf" })
    .select("id")
    .single();
  if (error) throw error;
  return { ok: true, owner_id: data.id, certificado_validade: cert.not_valid_after ?? null };
}

async function remover(farmId: string, ownerId: unknown) {
  if (typeof ownerId !== "string") throw new HttpError(400, "Titular inválido.");
  const db = admin();
  const { data: owner, error } = await db.from("fiscal_owners").select("id, cpf").eq("id", ownerId).eq("farm_id", farmId).maybeSingle();
  if (error) throw error;
  if (!owner) throw new HttpError(404, "Titular não encontrado.");
  const { error: delErr } = await db.from("fiscal_owners").delete().eq("id", owner.id);
  if (delErr) throw delErr;
  // Se nenhuma outra fazenda usa esse CPF, desliga a busca e apaga o certificado na Nuvem Fiscal.
  const { count } = await db.from("fiscal_owners").select("id", { count: "exact", head: true }).eq("cpf", owner.cpf);
  if (!count) {
    try {
      await nf("PUT", `/empresas/${owner.cpf}/distnfe`, { ambiente: ambiente(), distribuicao_automatica: false, ciencia_automatica: false });
      await nf("DELETE", `/empresas/${owner.cpf}/certificado`);
    } catch (e) {
      console.error("falha ao limpar titular na Nuvem Fiscal", e);
    }
  }
  return { ok: true };
}
