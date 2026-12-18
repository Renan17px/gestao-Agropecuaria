// Chamada de Edge Function que sobrevive a uma sessão vencida.

export interface RespostaFuncao {
  data: unknown;
  error: unknown;
}

export interface DepsFuncao {
  invoke(nome: string, body: Record<string, unknown>): Promise<RespostaFuncao>;
  /** Pede um token novo com o refresh token guardado no aparelho. */
  refreshSession(): Promise<{ error: unknown }>;
  /** Encerra a sessão deste aparelho e leva para a tela de entrar. */
  irParaEntrar(): Promise<void> | void;
}

/**
 * As funções respondem 401 só quando o token não vale mais
 * (`_shared/http.ts` e `admin-usuarios`: "Entre de novo para continuar.").
 */
export function sessaoVencida(error: unknown): boolean {
  const ctx = (error as { context?: { status?: unknown } } | null)?.context;
  return !!ctx && ctx.status === 401;
}

/**
 * Chama a função. Se voltar 401, renova a sessão uma vez e repete.
 * Se a renovação falhar ou o 401 voltar, sai deste aparelho e vai para /entrar.
 * Devolve a última resposta para quem chamou mostrar a mensagem de erro.
 */
export async function invocarComSessao(nome: string, body: Record<string, unknown>, deps: DepsFuncao): Promise<RespostaFuncao> {
  const primeira = await deps.invoke(nome, body);
  if (!sessaoVencida(primeira.error)) return primeira;

  const { error: erroRenovar } = await deps.refreshSession();
  if (!erroRenovar) {
    const segunda = await deps.invoke(nome, body);
    if (!sessaoVencida(segunda.error)) return segunda;
    await deps.irParaEntrar();
    return segunda;
  }
  await deps.irParaEntrar();
  return primeira;
}
