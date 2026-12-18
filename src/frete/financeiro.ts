// Financeiro do transporte em regime de caixa: o que entrou e saiu em cada data,
// e o que ainda vai entrar ou sair. Junta o que vem dos fretes com os
// lançamentos feitos à mão.
import { contaFrete, r2 } from "./calculo";
import type { Abastecimento, Frete, GastoCaminhao, Lancamento, TipoLancamento } from "./tipos";

export type Origem = "frete" | "abastecimento" | "gasto" | "lancamento";

export interface Movimento {
  chave: string;
  origem: Origem;
  tipo: TipoLancamento;
  categoria: string;
  descricao: string;
  valor: number;
  /** Data em que entrou/saiu; se ainda não foi pago, a data prevista. */
  data: string;
  pago: boolean;
  caminhao_id: string | null;
  frete?: Frete;
  lancamento?: Lancamento;
}

const num = (f: Frete) => (f.numero ? `Frete ${f.numero}` : "Frete sem nº");

/** Movimentos que saem de um frete: adiantamento, saldo, seguro, pedágio e comissão. */
export function movimentosDoFrete(f: Frete): Movimento[] {
  const c = contaFrete(f, [], []);
  const base = { origem: "frete" as const, data: f.data, caminhao_id: f.caminhao_id, frete: f };
  const m: Movimento[] = [];
  if (f.adiantamento > 0) m.push({ ...base, chave: `${f.id}:adiant`, tipo: "entrada", categoria: "Adiantamento de frete", descricao: `${num(f)}${f.cliente ? `, ${f.cliente}` : ""}`, valor: f.adiantamento, pago: true });
  if (f.saldo > 0) m.push({ ...base, chave: `${f.id}:saldo`, tipo: "entrada", categoria: "Saldo de frete", descricao: `${num(f)}${f.cliente ? `, ${f.cliente}` : ""}`, valor: f.saldo, pago: f.status === "pago" });
  if (f.seguro > 0) m.push({ ...base, chave: `${f.id}:seguro`, tipo: "saida", categoria: "Seguro da carga", descricao: num(f), valor: f.seguro, pago: true });
  if (f.pedagio > 0) m.push({ ...base, chave: `${f.id}:pedagio`, tipo: "saida", categoria: "Pedágio", descricao: num(f), valor: f.pedagio, pago: true });
  if (c.comissao > 0) m.push({ ...base, chave: `${f.id}:comissao`, tipo: "saida", categoria: "Comissão do motorista", descricao: num(f), valor: c.comissao, pago: true });
  return m;
}

export function movimentoAbastecimento(a: Abastecimento, frete?: Frete): Movimento {
  return { chave: `ab:${a.id}`, origem: "abastecimento", tipo: "saida", categoria: "Diesel", descricao: [frete && num(frete), a.posto].filter(Boolean).join(", "), valor: a.total, data: a.data, pago: true, caminhao_id: frete?.caminhao_id ?? null, frete };
}

export function movimentoGasto(g: GastoCaminhao, frete?: Frete): Movimento {
  return { chave: `ga:${g.id}`, origem: "gasto", tipo: "saida", categoria: g.categoria, descricao: [g.descricao, frete && num(frete)].filter(Boolean).join(", "), valor: g.valor, data: g.data, pago: true, caminhao_id: g.caminhao_id ?? frete?.caminhao_id ?? null, frete };
}

export function movimentoLancamento(l: Lancamento): Movimento {
  const parc = l.parcelas && l.parcelas > 1 ? ` (${l.parcela}/${l.parcelas})` : "";
  return { chave: `la:${l.id}`, origem: "lancamento", tipo: l.tipo, categoria: l.categoria, descricao: `${l.descricao}${parc}`.trim(), valor: l.valor, data: l.pago_em ?? l.vencimento, pago: !!l.pago_em, caminhao_id: l.caminhao_id, lancamento: l };
}

export interface Totais {
  entradas: number;
  saidas: number;
  saldo: number;
  aReceber: number;
  aPagar: number;
  previsao: number;
}

/** Totais de um mês: o realizado e o que está previsto para ele. */
export function totaisDoMes(movs: Movimento[], de: string, ate: string): Totais {
  let entradas = 0, saidas = 0, aReceber = 0, aPagar = 0;
  for (const m of movs) {
    if (m.data < de || m.data > ate) continue;
    if (m.pago) m.tipo === "entrada" ? (entradas += m.valor) : (saidas += m.valor);
    else m.tipo === "entrada" ? (aReceber += m.valor) : (aPagar += m.valor);
  }
  const saldo = r2(entradas - saidas);
  return { entradas: r2(entradas), saidas: r2(saidas), saldo, aReceber: r2(aReceber), aPagar: r2(aPagar), previsao: r2(saldo + aReceber - aPagar) };
}

/** Soma por categoria, do maior para o menor. */
export function porCategoria(movs: Movimento[], tipo: TipoLancamento) {
  const m = new Map<string, number>();
  for (const x of movs) if (x.tipo === tipo) m.set(x.categoria, (m.get(x.categoria) ?? 0) + x.valor);
  return [...m].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value);
}

/** Datas mensais a partir de um vencimento, mantendo o dia (ou o último dia do mês). */
export function vencimentosMensais(primeiro: string, n: number): string[] {
  const [a, m, d] = primeiro.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const ano = a + Math.floor((m - 1 + i) / 12);
    const mes = ((m - 1 + i) % 12) + 1;
    const ultimo = new Date(ano, mes, 0).getDate();
    return `${ano}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
  });
}
