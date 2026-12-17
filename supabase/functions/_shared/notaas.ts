// Cliente mínimo da API da Notaas (https://docs.notaas.com.br).
//
// Cada titular (dono pessoa física) é um "projeto" na Notaas, com o próprio
// certificado A1 (enviado no painel da Notaas) e a própria chave de API
// (ntaas_...). A chave fica cifrada no Supabase Vault e só é lida aqui, no
// servidor, por get_fiscal_owner_key. O ambiente (homologação ou produção)
// é configurado no projeto, no painel da Notaas.
import { admin, HttpError } from "./http.ts";

const BASE = (Deno.env.get("NOTAAS_API_URL") ?? "https://platform.notaas.com.br/api/v1").replace(/\/$/, "");

export class NotaasError extends Error {
  constructor(message: string, readonly status: number, readonly body: unknown) {
    super(message);
  }
}

/** Chave de API do titular, lida do Vault. */
export async function chaveDoTitular(ownerId: string): Promise<string> {
  const { data, error } = await admin().rpc("get_fiscal_owner_key", { p_owner_id: ownerId });
  if (error) throw error;
  if (typeof data !== "string" || !data) {
    throw new HttpError(400, "Este titular ainda não tem a chave de API da Notaas. Cadastre a chave no titular.");
  }
  return data;
}

function mensagemDeErro(parsed: unknown, status: number): string {
  if (typeof parsed === "string" && parsed.trim()) return parsed.slice(0, 500);
  const p = (parsed ?? {}) as Record<string, any>;
  const partes: string[] = [];
  const principal = p.message ?? p.error?.message ?? p.error ?? p.errorMessage ?? p.mensagem ?? p.detail;
  if (typeof principal === "string") partes.push(principal);
  const lista = p.errors ?? p.details ?? p.issues;
  if (Array.isArray(lista)) {
    for (const e of lista.slice(0, 5)) {
      if (typeof e === "string") partes.push(e);
      else if (e && typeof e === "object") partes.push([e.path ?? e.field ?? e.campo, e.message ?? e.mensagem].filter(Boolean).join(": "));
    }
  }
  if (p.code === "PAYWALL_PRODUCTION_PROJECT_REQUIRED" || status === 402) {
    partes.unshift("O plano grátis da Notaas permite só 1 CPF em produção. Para mais donos, é preciso um plano pago");
  }
  return partes.filter(Boolean).join(". ") || `erro ${status}`;
}

async function chamar(key: string, method: string, path: string, body?: unknown, query?: Record<string, string | number | undefined>): Promise<Response> {
  const url = new URL(path.startsWith("http") ? path : BASE + path.replace(/^\/api\/v1(?=\/)/, ""));
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  // Só manda a chave para o próprio domínio da Notaas.
  const mesmaOrigem = url.origin === new URL(BASE).origin;
  return await fetch(url, {
    method,
    headers: {
      ...(mesmaOrigem ? { "x-api-key": key } : {}),
      Accept: "application/json, application/pdf, application/xml, */*",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function notaas<T = unknown>(key: string, method: string, path: string, body?: unknown, query?: Record<string, string | number | undefined>): Promise<T> {
  const res = await chamar(key, method, path, body, query);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = text ? JSON.parse(text) : undefined; } catch { /* texto puro */ }
  if (!res.ok) throw new NotaasError(mensagemDeErro(parsed, res.status), res.status, parsed);
  return parsed as T;
}

export async function notaasBytes(key: string, path: string): Promise<{ bytes: Uint8Array; tipo: string }> {
  const res = await chamar(key, "GET", path);
  if (!res.ok) {
    const t = await res.text();
    let parsed: unknown = t;
    try { parsed = JSON.parse(t); } catch { /* texto */ }
    throw new NotaasError(mensagemDeErro(parsed, res.status), res.status, parsed);
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()), tipo: res.headers.get("content-type") ?? "" };
}

// Leitura tolerante das respostas ----------------------------------------------
// A documentação pública da Notaas não fecha todos os nomes de campo das
// respostas, então lemos os nomes mais prováveis (camelCase e snake_case).

const pick = (o: Record<string, any> | undefined, ...ks: string[]) => {
  if (!o) return undefined;
  for (const k of ks) {
    const v = k.split(".").reduce<any>((a, p) => (a == null ? undefined : a[p]), o);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
};

export interface StatusNfe {
  status: "pendente" | "autorizado" | "rejeitado" | "denegado" | "cancelado" | "erro";
  bruto: string | null;
  chave: string | null;
  numero: number | null;
  serie: number | null;
  protocolo: string | null;
  xmlUrl: string | null;
  danfeUrl: string | null;
  mensagem: string | null;
}

export function lerStatus(r: unknown): StatusNfe {
  const raiz = (r ?? {}) as Record<string, any>;
  const o = (raiz.data && typeof raiz.data === "object" ? raiz.data : raiz) as Record<string, any>;
  const bruto = String(pick(o, "status", "situacao", "state") ?? "").toLowerCase() || null;
  const cStat = Number(pick(o, "cStat", "codigoStatus", "sefaz.cStat", "sefazStatus.cStat") ?? 0);
  let status: StatusNfe["status"];
  if (bruto === "issued" || bruto === "authorized" || bruto === "autorizada" || bruto === "autorizado") status = "autorizado";
  else if (bruto === "cancelled" || bruto === "canceled" || bruto === "cancelada" || bruto === "cancelado") status = "cancelado";
  else if (bruto === "denied" || bruto === "denegada" || [110, 301, 302, 303].includes(cStat)) status = "denegado";
  else if (bruto === "error" || bruto === "rejected" || bruto === "rejeitada" || bruto === "failed") status = cStat || pick(o, "errorCode", "rejeicao") ? "rejeitado" : "erro";
  else status = "pendente"; // queued, processing
  const chave = String(pick(o, "chaveAcesso", "chave", "accessKey", "chave_acesso", "nfe.chaveAcesso") ?? "").replace(/\D/g, "");
  const num = Number(pick(o, "numero", "nNF", "number", "numeroNfe", "nfe.numero"));
  const ser = Number(pick(o, "serie", "series", "nfe.serie"));
  const msg = [pick(o, "errorCode", "cStat", "codigoStatus"), pick(o, "errorMessage", "xMotivo", "motivo", "mensagem", "message", "error.message", "rejeicao")]
    .filter((v) => v !== undefined && typeof v !== "object").join(" - ");
  return {
    status,
    bruto,
    chave: chave.length === 44 ? chave : null,
    numero: Number.isInteger(num) && num > 0 ? num : null,
    serie: Number.isInteger(ser) && ser >= 0 ? ser : null,
    protocolo: (pick(o, "protocolo", "nProt", "protocol", "protocoloAutorizacao") as string | undefined)?.toString() ?? null,
    xmlUrl: (pick(o, "xmlUrl", "urlXml", "xml_url", "links.xml", "urls.xml") as string | undefined) ?? null,
    danfeUrl: (pick(o, "danfeUrl", "urlDanfe", "pdfUrl", "danfe_url", "links.danfe", "urls.danfe") as string | undefined) ?? null,
    mensagem: msg || null,
  };
}

/** Item de GET /recebidas. */
export interface Recebida {
  tipo?: string;
  chaveAcesso?: string;
  papelEmpresa?: string;
  emitente?: { cnpj?: string; cpf?: string; cpfCnpj?: string; documento?: string; nome?: string; razaoSocial?: string; ie?: string };
  serie?: number | string;
  numero?: number | string;
  dhEmissao?: string;
  valorTotal?: number | string;
  valorLiquido?: number | string;
  nsu?: number | string;
  nivelDetalhe?: string;
  nfe?: Record<string, any>;
  eventos?: Array<{ id?: string; tipo?: string; tpEvento?: string; codigo?: string; descricao?: string }>;
  situacao?: string;
}
