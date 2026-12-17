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

/** Confere que quem chamou é dono ou gerente da fazenda. */
export async function requireGestor(req: Request, farmId: unknown): Promise<string> {
  if (typeof farmId !== "string" || !/^[0-9a-f-]{36}$/i.test(farmId)) throw new HttpError(400, "Fazenda inválida.");
  const auth = req.headers.get("Authorization") ?? "";
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: u } = await user.auth.getUser();
  if (!u.user) throw new HttpError(401, "Entre de novo para continuar.");
  const { data, error } = await user.rpc("has_farm_role", { p_farm_id: farmId, p_roles: ["dono", "gerente"] });
  if (error || data !== true) throw new HttpError(403, "Só o dono ou o gerente da fazenda pode fazer isso.");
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
