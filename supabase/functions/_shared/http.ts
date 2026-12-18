import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Cliente com a chave de serviço: ignora RLS. Só usar depois de checar o papel. */
export function admin(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
}

/**
 * Confere que quem chamou é dono ou gerente da fazenda e pode mexer nas notas
 * fiscais (o dono pode tirar essa permissão do gerente). Devolve o id do usuário.
 */
export async function requireGestor(req: Request, farmId: unknown): Promise<string> {
  if (typeof farmId !== "string" || !/^[0-9a-f-]{36}$/i.test(farmId)) throw new HttpError(400, "Fazenda inválida.");
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) throw new HttpError(401, "Entre de novo para continuar.");
  const db = admin();
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) throw new HttpError(401, "Entre de novo para continuar.");
  const { data, error } = await db
    .from("farm_members")
    .select("role, permissoes")
    .eq("farm_id", farmId)
    .eq("user_id", u.user.id)
    .maybeSingle();
  if (error || !data || !["dono", "gerente"].includes(data.role as string)) {
    throw new HttpError(403, "Só o dono ou o gerente da fazenda pode fazer isso.");
  }
  // Mesma regra de public.nivel_permissao: o dono sempre pode; o gerente, se não foi tirado.
  const perm = (data.permissoes as Record<string, string> | null)?.notas_fiscais;
  if (data.role !== "dono" && perm && perm !== "editar") {
    throw new HttpError(403, "O dono da fazenda não liberou as notas fiscais para você.");
  }
  return u.user.id;
}

export function onlyDigits(v: unknown): string {
  return typeof v === "string" ? v.replace(/\D/g, "") : "";
}

/** Valida CPF pelos dígitos verificadores. */
export function cpfValido(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(cpf[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(cpf[9]) && dv(10) === Number(cpf[10]);
}
