// Cliente mínimo da API da Nuvem Fiscal (https://dev.nuvemfiscal.com.br/docs/api).
// Segredos (Edge Functions > Secrets no Supabase):
//   NUVEM_FISCAL_CLIENT_ID, NUVEM_FISCAL_CLIENT_SECRET
//   NUVEM_FISCAL_SCOPE     (opcional: escopos do token)
//   NUVEM_FISCAL_API_URL   (opcional: https://api.sandbox.nuvemfiscal.com.br para usar o sandbox)
// A busca de notas recebidas usa sempre o ambiente de produção da SEFAZ. A emissão
// escolhe o ambiente (homologação ou produção) pela configuração de cada titular.

const TOKEN_URL = "https://auth.nuvemfiscal.com.br/oauth/token";
const DEFAULT_SCOPE = "empresa cep cnpj nfe distribuicao-nfe";
const FALLBACK_SCOPE = "empresa cep cnpj nfe";

export type Ambiente = "producao" | "homologacao";

/** Ambiente da busca de notas recebidas. */
export function ambiente(): Ambiente {
  return "producao";
}

function apiBase(): string {
  return (Deno.env.get("NUVEM_FISCAL_API_URL") ?? "https://api.nuvemfiscal.com.br").replace(/\/$/, "");
}

export class NuvemFiscalError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message);
  }
}

let cached: { token: string; exp: number } | null = null;

async function requestToken(scope: string): Promise<Response> {
  const id = Deno.env.get("NUVEM_FISCAL_CLIENT_ID");
  const secret = Deno.env.get("NUVEM_FISCAL_CLIENT_SECRET");
  if (!id || !secret) {
    throw new NuvemFiscalError("A integração com a Nuvem Fiscal ainda não foi configurada (faltam as credenciais no servidor).", 500, null);
  }
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret, scope });
  return fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
}

async function token(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const scope = Deno.env.get("NUVEM_FISCAL_SCOPE") ?? DEFAULT_SCOPE;
  let res = await requestToken(scope);
  if (!res.ok && !Deno.env.get("NUVEM_FISCAL_SCOPE")) {
    const txt = await res.text();
    if (/scope/i.test(txt)) res = await requestToken(FALLBACK_SCOPE);
    else throw new NuvemFiscalError(`Não foi possível entrar na Nuvem Fiscal (${res.status}). Confira o Client ID e o Client Secret.`, res.status, txt);
  }
  if (!res.ok) throw new NuvemFiscalError(`Não foi possível entrar na Nuvem Fiscal (${res.status}). Confira o Client ID e o Client Secret.`, res.status, await res.text());
  const j = await res.json() as { access_token: string; expires_in?: number };
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

export async function nf<T = unknown>(method: string, path: string, body?: unknown, query?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(apiBase() + path);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${await token()}`, Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = text ? JSON.parse(text) : undefined; } catch { /* texto puro */ }
  if (!res.ok) {
    const msg = (parsed as { error?: { message?: string } })?.error?.message ?? (typeof parsed === "string" ? parsed : `erro ${res.status}`);
    throw new NuvemFiscalError(msg, res.status, parsed);
  }
  return parsed as T;
}

export async function nfText(path: string): Promise<string> {
  const res = await fetch(apiBase() + path, { headers: { Authorization: `Bearer ${await token()}` } });
  if (!res.ok) throw new NuvemFiscalError(`erro ${res.status} ao baixar ${path}`, res.status, await res.text());
  return res.text();
}

export async function nfBytes(path: string): Promise<Uint8Array> {
  const res = await fetch(apiBase() + path, { headers: { Authorization: `Bearer ${await token()}` } });
  if (!res.ok) throw new NuvemFiscalError(`erro ${res.status} ao baixar ${path}`, res.status, await res.text());
  return new Uint8Array(await res.arrayBuffer());
}

// Tipos usados ----------------------------------------------------------------
export interface Certificado {
  serial_number?: string;
  issuer_name?: string;
  not_valid_before?: string;
  not_valid_after?: string;
  thumbprint?: string;
  subject_name?: string;
  cpf_cnpj?: string;
  nome_razao_social?: string;
}

export interface DocDistribuicao {
  id: string;
  nsu?: number;
  schema: string;
  tipo_documento?: "nota" | "evento";
  chave_acesso?: string;
  resumo?: boolean;
  tipo_evento?: string;
  data_evento?: string;
  data_recebimento?: string;
  numero_protocolo?: string;
  tipo_nfe?: number;
  valor_nfe?: number;
  emitente_cpf_cnpj?: string;
  emitente_nome_razao_social?: string;
  emitente_inscricao_estadual?: string;
}
