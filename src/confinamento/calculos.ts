// Contas do confinamento: fases, escore de cocho, sugestão do trato,
// divisão nos tratos do dia, necessidade de ingredientes e resultados por baia.
// Tudo puro (sem banco), para testar.
import { addDays, diasEntre } from "@/lib/format";
import { arrobas, normalizarPesagens, pesoEstimado, type PontoPeso } from "@/lib/pecuaria";

export interface Fase {
  de: number;
  ate: number | null;
  nome: string;
}

export interface NotaEscore {
  nota: number;
  descricao: string;
  ajuste_pct: number;
}

export interface ConfigConfinamento {
  tratos_pct: number[];
  fabricacao_responsavel_id: string | null;
  fases: Fase[];
  escala: NotaEscore[];
}

/** Os mesmos padrões da migração (linha ausente no banco = estes valores). */
export const CONFIG_PADRAO: ConfigConfinamento = {
  tratos_pct: [34, 33, 33],
  fabricacao_responsavel_id: null,
  fases: [
    { de: 0, ate: 21, nome: "Adaptação" },
    { de: 22, ate: 70, nome: "Crescimento" },
    { de: 71, ate: null, nome: "Terminação" },
  ],
  escala: [
    { nota: 0, descricao: "Cocho limpo e lambido", ajuste_pct: 10 },
    { nota: 1, descricao: "Poucas sobras espalhadas", ajuste_pct: 0 },
    { nota: 2, descricao: "Sobra de até metade do trato", ajuste_pct: -5 },
    { nota: 3, descricao: "Sobra de mais da metade", ajuste_pct: -10 },
    { nota: 4, descricao: "Trato quase intocado", ajuste_pct: -15 },
  ],
};

/** Dias de cocho: dia 0 é o dia em que o lote entrou na baia. */
export function diasDeCocho(entrada: string | null, ref: string): number | null {
  if (!entrada) return null;
  const d = diasEntre(entrada, ref);
  return d >= 0 ? d : null;
}

export function faseDoDia(fases: Fase[], dia: number | null): { fase: Fase; indice: number } | null {
  if (dia === null) return null;
  for (let i = 0; i < fases.length; i++) {
    const f = fases[i];
    if (dia >= f.de && (f.ate === null || dia <= f.ate)) return { fase: f, indice: i };
  }
  // Passou da última fase com fim: fica na última.
  const ult = fases[fases.length - 1];
  return ult && dia > (ult.ate ?? Infinity) ? { fase: ult, indice: fases.length - 1 } : null;
}

/** Ajuste (%) da nota lida. Nota fora da escala usa a nota mais próxima. */
export function ajusteDoEscore(escala: NotaEscore[], escore: number | null): number | null {
  if (escore === null || !escala.length) return null;
  let melhor = escala[0];
  for (const n of escala) if (Math.abs(n.nota - escore) < Math.abs(melhor.nota - escore)) melhor = n;
  return melhor.ajuste_pct;
}

export type MotivoSugestao = "escore" | "sem_escore" | "consumo_dieta" | "sem_base";

/**
 * Sugestão do trato de amanhã.
 * - Com o trato de hoje (programado ou, se não houver, o fornecido) e o escore
 *   lido hoje: trato de hoje x (1 + ajuste da nota).
 * - Sem escore: repete o trato de hoje.
 * - Sem trato de hoje: cabeças x consumo previsto da dieta.
 */
export function sugestaoTrato(p: {
  programadoHoje: number | null;
  fornecidoHoje: number | null;
  escore: number | null;
  escala: NotaEscore[];
  cabecas: number | null;
  consumoCabDia: number | null;
}): { kg: number | null; motivo: MotivoSugestao; ajuste_pct: number | null } {
  const base = p.programadoHoje && p.programadoHoje > 0 ? p.programadoHoje : p.fornecidoHoje && p.fornecidoHoje > 0 ? p.fornecidoHoje : null;
  if (base !== null) {
    const aj = ajusteDoEscore(p.escala, p.escore);
    if (aj === null) return { kg: Math.round(base), motivo: "sem_escore", ajuste_pct: null };
    return { kg: Math.max(1, Math.round(base * (1 + aj / 100))), motivo: "escore", ajuste_pct: aj };
  }
  if (p.cabecas && p.cabecas > 0 && p.consumoCabDia && p.consumoCabDia > 0) {
    return { kg: Math.round(p.cabecas * p.consumoCabDia), motivo: "consumo_dieta", ajuste_pct: null };
  }
  return { kg: null, motivo: "sem_base", ajuste_pct: null };
}

/** Divide o trato do dia nos tratos, arredondando em kg; o último fica com o resto. Igual ao banco. */
export function dividirTratos(kg: number, pct: number[]): number[] {
  if (!(kg > 0) || !pct.length) return pct.map(() => 0);
  const out: number[] = [];
  let resto = kg;
  pct.forEach((p, i) => {
    const v = i === pct.length - 1 ? Math.round(resto * 100) / 100 : Math.round((kg * p) / 100);
    out.push(v);
    resto -= v;
  });
  return out;
}

/** Quanto de cada ingrediente o trato programado pede, e quanto falta no estoque. */
export function necessidadeIngredientes(
  planos: Array<{ diet_id: string; kg: number }>,
  ingredientes: Array<{ diet_id: string; item_id: string; proporcao_pct: number }>,
  saldo: Map<string, number>,
): Array<{ item_id: string; kg: number; saldo: number; falta: number }> {
  const porDieta = new Map<string, number>();
  for (const p of planos) if (p.kg > 0) porDieta.set(p.diet_id, (porDieta.get(p.diet_id) ?? 0) + p.kg);
  const total = new Map<string, number>();
  for (const [diet, kg] of porDieta) {
    const ing = ingredientes.filter((i) => i.diet_id === diet);
    const soma = ing.reduce((s, i) => s + Number(i.proporcao_pct), 0);
    if (soma <= 0) continue;
    for (const i of ing) total.set(i.item_id, (total.get(i.item_id) ?? 0) + (kg * Number(i.proporcao_pct)) / soma);
  }
  return [...total.entries()]
    .map(([item_id, kg]) => {
      const s = saldo.get(item_id) ?? 0;
      return { item_id, kg, saldo: s, falta: Math.max(0, kg - s) };
    })
    .sort((a, b) => b.falta - a.falta || b.kg - a.kg);
}

export interface ResultadoBaia {
  dias: number | null;
  consumoTotalKg: number;
  consumoCabDia7: number | null;
  custoTotal: number | null;
  custoCabDia: number | null;
  pesoEntrada: number | null;
  pesoAtual: number | null;
  gmd: number | null;
  ganhoCab: number | null;
  conversao: number | null;
  custoArroba: number | null;
}

/**
 * Resultado da baia desde a entrada do lote.
 * consumos: tratos lançados na baia (kg e custo estimado, quando houver).
 * serie: pesos médios do lote por data.
 */
export function resultadoBaia(p: {
  entrada: string | null;
  ref: string;
  consumos: Array<{ data: string; kg: number; custo: number | null }>;
  serie: PontoPeso[];
  cabecas: number;
  rendimentoPct: number;
}): ResultadoBaia {
  const dias = diasDeCocho(p.entrada, p.ref);
  const desde = p.entrada ?? "0000-00-00";
  const consumos = p.consumos.filter((c) => c.data >= desde && c.data <= p.ref);
  const consumoTotalKg = consumos.reduce((s, c) => s + c.kg, 0);
  const temCusto = consumos.length > 0 && consumos.every((c) => c.custo !== null);
  const custoTotal = temCusto ? consumos.reduce((s, c) => s + (c.custo ?? 0), 0) : null;

  const ini7 = addDays(p.ref, -6);
  const kg7 = consumos.filter((c) => c.data >= ini7).reduce((s, c) => s + c.kg, 0);
  const dias7 = Math.min(7, (dias ?? 0) + 1);
  const consumoCabDia7 = p.cabecas > 0 && kg7 > 0 ? kg7 / p.cabecas / dias7 : null;
  const custoCabDia = custoTotal !== null && p.cabecas > 0 && dias !== null ? custoTotal / p.cabecas / (dias + 1) : null;

  const serie = normalizarPesagens(p.serie);
  // Peso de entrada: última pesagem até a entrada; se não houver, a primeira depois.
  let entradaPt: PontoPeso | null = null;
  for (const s of serie) if (s.data <= desde) entradaPt = s;
  if (!entradaPt) entradaPt = serie.find((s) => s.data >= desde) ?? null;
  const ultima = serie.length ? serie[serie.length - 1] : null;
  const gmd = entradaPt && ultima && ultima.data > entradaPt.data ? (ultima.peso - entradaPt.peso) / diasEntre(entradaPt.data, ultima.data) : null;
  const pesoAtual = pesoEstimado(ultima, gmd, p.ref);
  const ganhoCab = entradaPt && pesoAtual !== null ? pesoAtual - entradaPt.peso : null;
  const ganhoTotal = ganhoCab !== null && ganhoCab > 0 ? ganhoCab * p.cabecas : null;
  const conversao = ganhoTotal && consumoTotalKg > 0 ? consumoTotalKg / ganhoTotal : null;
  const arr = arrobas(ganhoTotal, p.rendimentoPct);
  const custoArroba = custoTotal !== null && arr ? custoTotal / arr : null;

  return {
    dias,
    consumoTotalKg,
    consumoCabDia7,
    custoTotal,
    custoCabDia,
    pesoEntrada: entradaPt?.peso ?? null,
    pesoAtual,
    gmd,
    ganhoCab,
    conversao,
    custoArroba,
  };
}
