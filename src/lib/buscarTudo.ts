// Leitura sem o corte de 1.000 linhas da API do Supabase.
import { useSyncExternalStore } from "react";

/**
 * A API devolve no máximo 1.000 linhas por pedido (Settings > API > Max rows),
 * mesmo que o código peça .limit(100000). Por isso lemos em páginas.
 * Se o "Max rows" do projeto for mudado para MENOS de 1.000, baixe isto junto.
 */
export const TAMANHO_PAGINA = 1000;

/** Teto quando quem chama não passa um. */
export const TETO_PADRAO = 100_000;

/** O pedaço do construtor de consulta do supabase-js que usamos. */
export interface ConsultaPaginavel {
  order(coluna: string, opcoes?: { ascending?: boolean }): ConsultaPaginavel;
  range(de: number, ate: number): PromiseLike<{ data: unknown; error: unknown }>;
}

export interface OpcoesBuscarTudo {
  /** Máximo de linhas. Passando disso, devolve só as primeiras e mostra aviso na tela. */
  teto?: number;
  /**
   * Coluna única usada como último critério de ordem, para nenhuma linha
   * se repetir ou sumir entre uma página e outra quando várias têm a mesma
   * data. Padrão "id". Use null só se a consulta já ordena por coluna única.
   */
  desempate?: string | null;
}

export type ResultadoBusca<T> = { data: T[]; error: null } | { data: null; error: unknown };

/**
 * Lê todas as linhas, de 1.000 em 1.000, na ordem da consulta.
 *
 * `nome` aparece no aviso da tela ("Pesagens"), então escreva para gente.
 * `montar` precisa devolver uma consulta NOVA a cada chamada, já com filtros e
 * ordem (ex.: `() => supabase.from("x").select("*").eq("farm_id", f).order("data")`),
 * sem .limit() nem .range().
 */
export async function buscarTudo<T>(nome: string, montar: () => ConsultaPaginavel, opcoes: OpcoesBuscarTudo = {}): Promise<ResultadoBusca<T>> {
  const teto = opcoes.teto ?? TETO_PADRAO;
  const desempate = opcoes.desempate === undefined ? "id" : opcoes.desempate;
  const linhas: T[] = [];
  // Identifica esta consulta no aviso (várias telas leem "Animais" com filtros diferentes).
  const chave = chaveDaConsulta(nome, montar());

  // Lê até teto + 1 para saber se passou do teto sem pedir a contagem.
  while (linhas.length <= teto) {
    const de = linhas.length;
    const ate = Math.min(de + TAMANHO_PAGINA, teto + 1) - 1;
    let q = montar();
    if (desempate) q = q.order(desempate, { ascending: true });
    const { data, error } = await q.range(de, ate);
    if (error) return { data: null, error };
    const pagina = (data ?? []) as T[];
    for (const l of pagina) linhas.push(l);
    if (pagina.length < ate - de + 1) break; // última página
  }

  if (linhas.length > teto) {
    linhas.length = teto;
    avisarCorte(chave, nome, teto);
  } else {
    limparCorte(chave);
  }
  return { data: linhas, error: null };
}

// ---------------------------------------------------------------------------
// Aviso de dados cortados (lido pelo <AvisoCorte />)
// ---------------------------------------------------------------------------
export interface Corte {
  chave: string;
  nome: string;
  teto: number;
}

function chaveDaConsulta(nome: string, q: ConsultaPaginavel): string {
  const url = (q as { url?: unknown }).url;
  return url ? `${nome}|${String(url)}` : nome;
}

let cortes: Corte[] = [];
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

export function avisarCorte(chave: string, nome: string, teto: number) {
  if (cortes.some((c) => c.chave === chave && c.teto === teto)) return;
  cortes = [...cortes.filter((c) => c.chave !== chave), { chave, nome, teto }];
  avisar();
}

/** Sem chave, limpa todos (troca de fazenda, saída da conta). */
export function limparCorte(chave?: string) {
  const antes = cortes.length;
  cortes = chave === undefined ? [] : cortes.filter((c) => c.chave !== chave);
  if (cortes.length !== antes) avisar();
}

export function lerCortes(): Corte[] {
  return cortes;
}

export function ouvirCortes(f: () => void) {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
}

export function useCortes(): Corte[] {
  return useSyncExternalStore(ouvirCortes, lerCortes, lerCortes);
}
