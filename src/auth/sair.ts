import type { AuthChangeEvent } from "@supabase/supabase-js";

/**
 * "local": encerra só a sessão deste aparelho (navegador).
 * "global": encerra a sessão em todos os aparelhos da conta.
 */
export type EscopoSaida = "local" | "global";

export interface DepsSaida {
  /** Só o pedaço do supabase.auth que usamos, para dar para testar sem rede. */
  auth: { signOut(opts: { scope: EscopoSaida }): Promise<{ error: unknown }> };
  /** Apaga os dados em cache da sessão (react-query). */
  limparCache(): void;
}

export type ResultadoSaida = { ok: true } | { ok: false; erro: unknown };

/**
 * Sai da conta. O padrão é só este aparelho, para que sair no celular não
 * derrube quem está logado no computador (diagnóstico de 18/12, D5).
 *
 * - local: a biblioteca apaga a sessão deste aparelho antes de chamar o
 *   servidor, então o aparelho sai mesmo sem internet. O cache é limpo sempre.
 * - global: se o servidor não confirmar, a sessão continua valendo nos outros
 *   aparelhos; nesse caso nada é limpo e o erro volta para a tela avisar.
 */
export async function sair(escopo: EscopoSaida, deps: DepsSaida): Promise<ResultadoSaida> {
  const { error } = await deps.auth.signOut({ scope: escopo });
  if (error && escopo === "global") return { ok: false, erro: error };
  deps.limparCache();
  return { ok: true };
}

/**
 * A sessão também acaba sem clicar em "Sair": quando alguém usa "Sair de todos
 * os aparelhos" em outro aparelho, ou o token expira. Nesses casos o cache
 * desta aba também precisa ser apagado.
 */
export function deveLimparCache(evento: AuthChangeEvent): boolean {
  return evento === "SIGNED_OUT";
}
