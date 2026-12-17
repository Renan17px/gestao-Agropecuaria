// Cadastra o titular (dono pessoa física) e guarda a chave de API do projeto
// dele na Notaas. O certificado A1 é enviado pelo próprio titular no painel da
// Notaas e não passa pelo nosso servidor. A chave fica cifrada no Vault.
//
// POST { action: "cep", farm_id, cep }
// POST { action: "salvar", farm_id, owner_id?, nome, cpf, uf, chave_api? }
// POST { action: "remover", farm_id, owner_id }
import { admin, cors, cpfValido, HttpError, json, onlyDigits, requireGestor } from "../_shared/http.ts";
import { notaas, NotaasError } from "../_shared/notaas.ts";
import { buscarCep } from "../_shared/consultas.ts";
import { UF_IBGE } from "../_shared/nfepayload.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const body = await req.json();
    const userId = await requireGestor(req, body.farm_id);
    switch (body.action) {
      case "cep":
        return json(await buscarCep(onlyDigits(body.cep)));
      case "salvar":
        return json(await salvar(body, userId));
      case "remover":
        return json(await remover(body.farm_id, body.owner_id));
      default:
        throw new HttpError(400, "Ação desconhecida.");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof NotaasError) {
      console.error("notaas", e.status, JSON.stringify(e.body));
      return json({ error: `Notaas: ${e.message}` }, 502);
    }
    console.error(e);
    return json({ error: "Erro inesperado no servidor." }, 500);
  }
});

/** Confere a chave numa leitura simples. 401 = chave errada; outros erros não bloqueiam o cadastro. */
async function conferirChave(chave: string): Promise<string | null> {
  try {
    await notaas(chave, "GET", "/recebidas", undefined, { limite: 1, tipo: "nfe" });
    return null;
  } catch (e) {
    if (e instanceof NotaasError && e.status === 401) throw new HttpError(400, "A Notaas não aceitou essa chave de API. Copie de novo a chave do projeto do titular.");
    if (e instanceof NotaasError && (e.status === 403 || e.status === 404)) {
      return "Chave salva. A busca de notas recebidas ainda não está liberada nesse projeto da Notaas: peça o acesso em Notas Recebidas, no painel.";
    }
    console.warn("conferir chave", e instanceof Error ? e.message : e);
    return null;
  }
}

async function salvar(b: Record<string, unknown>, userId: string) {
  const farmId = b.farm_id as string;
  const ownerId = typeof b.owner_id === "string" ? b.owner_id : null;
  const nome = typeof b.nome === "string" ? b.nome.trim() : "";
  const cpf = onlyDigits(b.cpf);
  const uf = typeof b.uf === "string" ? b.uf.trim().toUpperCase() : "";
  const chave = typeof b.chave_api === "string" ? b.chave_api.trim() : "";

  if (!nome) throw new HttpError(400, "Informe o nome do titular.");
  if (!cpfValido(cpf)) throw new HttpError(400, "CPF inválido.");
  if (!UF_IBGE[uf]) throw new HttpError(400, "Informe a UF da propriedade do titular.");
  if (chave) {
    if (chave.startsWith("ntaas_org_")) throw new HttpError(400, "Essa é a chave da organização. Use a chave de API do projeto do titular (Projeto > Chaves de API).");
    if (!/^ntaas_[A-Za-z0-9_-]{8,}$/.test(chave)) throw new HttpError(400, "A chave de API da Notaas começa com ntaas_. Copie de novo.");
  }

  const db = admin();
  if (ownerId) {
    const { data } = await db.from("fiscal_owners").select("id").eq("id", ownerId).eq("farm_id", farmId).maybeSingle();
    if (!data) throw new HttpError(404, "Titular não encontrado.");
  } else if (!chave) {
    throw new HttpError(400, "Cole a chave de API do projeto do titular na Notaas.");
  }

  const aviso = chave ? await conferirChave(chave) : null;

  const linha = { farm_id: farmId, nome, cpf, uf, ultimo_erro: aviso, ...(ownerId ? {} : { created_by: userId }) };
  const q = ownerId
    ? db.from("fiscal_owners").update(linha).eq("id", ownerId).select("id").single()
    : db.from("fiscal_owners").upsert(linha, { onConflict: "farm_id,cpf" }).select("id").single();
  const { data, error } = await q;
  if (error) {
    if (error.code === "23505") throw new HttpError(400, "Esse CPF já está cadastrado nesta fazenda.");
    throw error;
  }
  const id = data.id as string;

  if (chave) {
    const { error: kErr } = await db.rpc("set_fiscal_owner_key", { p_owner_id: id, p_key: chave });
    if (kErr) throw new HttpError(400, "Não foi possível guardar a chave de API.");
  }
  const { data: tem } = await db.rpc("get_fiscal_owner_key", { p_owner_id: id });
  await db.from("fiscal_owners").update({ status: tem ? (aviso ? "erro" : "ativo") : "pendente" }).eq("id", id);
  return { ok: true, owner_id: id, aviso };
}

async function remover(farmId: string, ownerId: unknown) {
  if (typeof ownerId !== "string") throw new HttpError(400, "Titular inválido.");
  const db = admin();
  const { data: owner, error } = await db.from("fiscal_owners").select("id").eq("id", ownerId).eq("farm_id", farmId).maybeSingle();
  if (error) throw error;
  if (!owner) throw new HttpError(404, "Titular não encontrado.");
  const { count } = await db.from("fiscal_emissions").select("id", { count: "exact", head: true }).eq("owner_id", owner.id).in("status", ["autorizado", "cancelado"]);
  if (count) throw new HttpError(400, "Esse titular já emitiu notas pelo app. Para não perder o histórico, ele não pode ser removido; troque só a chave, se precisar.");
  // Apaga titular, notas e chave (o segredo no Vault sai junto, por gatilho).
  const { error: delErr } = await db.from("fiscal_owners").delete().eq("id", owner.id);
  if (delErr) throw delErr;
  return { ok: true };
}
