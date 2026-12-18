// Financeiro do transporte em regime de caixa: o que entrou e saiu em cada data,
// e o que ainda vai entrar ou sair. Junta o que vem dos fretes com os
// lançamentos feitos à mão.
import { contaFrete, r2 } from "./calculo";
import type { Abastecimento, Frete, GastoCaminhao, Lancamento, TipoLancamento } from "./tipos";

export type Origem = "frete" | "abastecimento" | "gasto" | "lancamento";

/** Onde gravar a confirmação de um movimento: tabela, linha e coluna da data. */
export interface Alvo {
  tabela: "fretes" | "frete_abastecimentos" | "frete_gastos" | "frete_lancamentos";
  id: string;
  campo: "adiantamento_recebido_em" | "saldo_recebido_em" | "comissao_paga_em" | "comissao_saldo_paga_em" | "pago_em";
}

export interface Movimento {
  chave: string;
  origem: Origem;
  tipo: TipoLancamento;
  categoria: string;
  descricao: string;
  valor: number;
  /** Data em que entrou/saiu; se ainda não foi confirmado, a data prevista. */
  data: string;
  /** Só é verdadeiro quando o usuário confirmou o pagamento ou recebimento. */
  pago: boolean;
  caminhao_id: string | null;
  alvo: Alvo;
  frete?: Frete;
  lancamento?: Lancamento;
}

const num = (f: Frete) => (f.numero ? `Frete ${f.numero}` : "Frete sem nº");

/**
 * Movimentos que saem de um frete: adiantamento, saldo e comissão. Seguro e pedágio já vêm descontados do saldo.
 * Cada um fica pendente, previsto para a data do frete, até o usuário confirmar.
 */
export function movimentosDoFrete(f: Frete, motorista?: string): Movimento[] {
  const c = contaFrete(f, [], []);
  const desc = `${num(f)}${f.cliente ? `, ${f.cliente}` : ""}`;
  const mov = (parte: string, tipo: TipoLancamento, categoria: string, descricao: string, valor: number, campo: Alvo["campo"]): Movimento => {
    const em = f[campo as keyof Frete] as string | null;
    return {
      chave: `${f.id}:${parte}`, origem: "frete", tipo, categoria, descricao, valor, data: em ?? f.data, pago: !!em,
      caminhao_id: f.caminhao_id, alvo: { tabela: "fretes", id: f.id, campo }, frete: f,
    };
  };
  const m: Movimento[] = [];
  if (f.adiantamento > 0) m.push(mov("adiant", "entrada", "Adiantamento de frete", desc, f.adiantamento, "adiantamento_recebido_em"));
  if (f.saldo > 0) m.push(mov("saldo", "entrada", "Saldo de frete", desc, f.saldo, "saldo_recebido_em"));
  // A comissão sai em duas partes, cada uma paga e confirmada à parte.
  const quem = motorista ?? "sem motorista";
  if (c.comissaoAdiantamento > 0) m.push(mov("comissao", "saida", `Comissão do adiantamento, ${quem}`, num(f), c.comissaoAdiantamento, "comissao_paga_em"));
  if (c.comissaoSaldo > 0) m.push(mov("comissao-saldo", "saida", `Comissão do saldo, ${quem}`, num(f), c.comissaoSaldo, "comissao_saldo_paga_em"));
  // A comissão fica separada por motorista, para saber quanto cada um recebe.
  return m;
}

export function movimentoAbastecimento(a: Abastecimento, frete?: Frete): Movimento {
  return {
    chave: `ab:${a.id}`, origem: "abastecimento", tipo: "saida", categoria: "Diesel", descricao: [frete && num(frete), a.posto].filter(Boolean).join(", "),
    valor: a.total, data: a.pago_em ?? a.data, pago: !!a.pago_em, caminhao_id: frete?.caminhao_id ?? null,
    alvo: { tabela: "frete_abastecimentos", id: a.id, campo: "pago_em" }, frete,
  };
}

export function movimentoGasto(g: GastoCaminhao, frete?: Frete): Movimento {
  return {
    chave: `ga:${g.id}`, origem: "gasto", tipo: "saida", categoria: g.categoria, descricao: [g.descricao, frete && num(frete)].filter(Boolean).join(", "),
    valor: g.valor, data: g.pago_em ?? g.data, pago: !!g.pago_em, caminhao_id: g.caminhao_id ?? frete?.caminhao_id ?? null,
    alvo: { tabela: "frete_gastos", id: g.id, campo: "pago_em" }, frete,
  };
}

export function movimentoLancamento(l: Lancamento): Movimento {
  const parc = l.parcelas && l.parcelas > 1 ? ` (${l.parcela}/${l.parcelas})` : "";
  return {
    chave: `la:${l.id}`, origem: "lancamento", tipo: l.tipo, categoria: l.categoria, descricao: `${l.descricao}${parc}`.trim(), valor: l.valor,
    data: l.pago_em ?? l.vencimento, pago: !!l.pago_em, caminhao_id: l.caminhao_id,
    alvo: { tabela: "frete_lancamentos", id: l.id, campo: "pago_em" }, lancamento: l,
  };
}

/**
 * O que gravar para confirmar (data) ou desfazer (null) um movimento.
 * O saldo do frete anda junto com a situação "Pago" do frete.
 */
export function confirmacao(m: Movimento, data: string | null): Record<string, unknown> {
  const patch: Record<string, unknown> = { [m.alvo.campo]: data };
  if (m.alvo.campo === "saldo_recebido_em" && m.frete) {
    if (data) patch.status = "pago";
    else if (m.frete.status === "pago") patch.status = "finalizado";
  }
  return patch;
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
