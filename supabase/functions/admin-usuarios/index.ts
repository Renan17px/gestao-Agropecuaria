// Contas de usuário, só para o administrador da plataforma.
// O cadastro público está fechado: as contas nascem aqui.
//
// POST { action: "listar" }
// POST { action: "criar", nome, email, senha }
// POST { action: "senha", user_id, senha }
// POST { action: "desativar", user_id }
// POST { action: "reativar", user_id }
import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Cliente com a chave de serviço: ignora RLS. Só usar depois de checar o administrador. */
function admin(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Confere que quem chamou é administrador da plataforma. Devolve o id dele. */
async function requireAdmin(req: Request, db: SupabaseClient): Promise<string> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) throw new HttpError(401, "Entre de novo para continuar.");
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) throw new HttpError(401, "Entre de novo para continuar.");
  const { data, error } = await db.from("platform_admins").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(403, "Só o administrador pode gerenciar contas.");
  return u.user.id;
}

const UUID = /^[0-9a-f-]{36}$/i;
// Desativar = bloquear o login por ~100 anos (o Supabase não tem "desativado").
const BLOQUEIO = "876000h";

function texto(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function validarSenha(senha: string) {
  if (senha.length < 8) throw new HttpError(400, "A senha precisa ter pelo menos 8 caracteres.");
  if (senha.length > 72) throw new HttpError(400, "A senha pode ter no máximo 72 caracteres.");
}

function idValido(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new HttpError(400, "Usuário inválido.");
  return v;
}

function desativado(u: User): boolean {
  const ate = (u as User & { banned_until?: string | null }).banned_until;
  return !!ate && new Date(ate).getTime() > Date.now();
}

async function listar(db: SupabaseClient) {
  const usuarios: User[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    usuarios.push(...data.users);
    if (data.users.length < 200) break;
  }
  const ids = usuarios.map((u) => u.id);
  const [{ data: perfis }, { data: admins }, { data: membros }] = await Promise.all([
    db.from("profiles").select("id, full_name").in("id", ids),
    db.from("platform_admins").select("user_id"),
    db.from("farm_members").select("user_id, role, farms(name)").in("user_id", ids),
  ]);
  const nome = new Map((perfis ?? []).map((p) => [p.id as string, p.full_name as string | null]));
  const ehAdmin = new Set((admins ?? []).map((a) => a.user_id as string));
  const fazendas = new Map<string, { nome: string; papel: string }[]>();
  for (const m of membros ?? []) {
    const lista = fazendas.get(m.user_id as string) ?? [];
    const farm = m.farms as unknown as { name: string } | null;
    lista.push({ nome: farm?.name ?? "", papel: m.role as string });
    fazendas.set(m.user_id as string, lista);
  }
  return usuarios
    .map((u) => ({
      id: u.id,
      email: u.email ?? "",
      nome: nome.get(u.id) ?? ((u.user_metadata?.full_name as string | undefined) ?? null),
      criado_em: u.created_at,
      ultimo_acesso: u.last_sign_in_at ?? null,
      desativado: desativado(u),
      admin: ehAdmin.has(u.id),
      fazendas: fazendas.get(u.id) ?? [],
    }))
    .sort((a, b) => (a.nome ?? a.email).localeCompare(b.nome ?? b.email, "pt-BR"));
}

async function criar(db: SupabaseClient, b: Record<string, unknown>) {
  const nome = texto(b.nome);
  const email = texto(b.email).toLowerCase();
  const senha = typeof b.senha === "string" ? b.senha : "";
  if (!nome) throw new HttpError(400, "Informe o nome.");
  if (nome.length > 120) throw new HttpError(400, "Nome muito longo.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "E-mail inválido.");
  validarSenha(senha);
  const { data, error } = await db.auth.admin.createUser({
    email,
    password: senha,
    email_confirm: true,
    user_metadata: { full_name: nome },
  });
  if (error) {
    if (error.status === 422 || /already|registered|exists/i.test(error.message)) {
      throw new HttpError(400, "Já existe uma conta com esse e-mail.");
    }
    throw error;
  }
  return { ok: true, id: data.user.id };
}

async function trocarSenha(db: SupabaseClient, b: Record<string, unknown>) {
  const id = idValido(b.user_id);
  const senha = typeof b.senha === "string" ? b.senha : "";
  validarSenha(senha);
  const { error } = await db.auth.admin.updateUserById(id, { password: senha });
  if (error) throw error;
  return { ok: true };
}

async function bloquear(db: SupabaseClient, b: Record<string, unknown>, quem: string, desativar: boolean) {
  const id = idValido(b.user_id);
  if (desativar && id === quem) throw new HttpError(400, "Você não pode desativar a sua própria conta.");
  const { error } = await db.auth.admin.updateUserById(id, { ban_duration: desativar ? BLOQUEIO : "none" });
  if (error) throw error;
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const db = admin();
    const quem = await requireAdmin(req, db);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    switch (body.action) {
      case "listar":
        return json({ usuarios: await listar(db) });
      case "criar":
        return json(await criar(db, body));
      case "senha":
        return json(await trocarSenha(db, body));
      case "desativar":
        return json(await bloquear(db, body, quem, true));
      case "reativar":
        return json(await bloquear(db, body, quem, false));
      default:
        throw new HttpError(400, "Ação desconhecida.");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Erro inesperado no servidor." }, 500);
  }
});
