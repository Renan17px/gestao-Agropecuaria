import type { Abastecimento, Frete, GastoCaminhao } from "./tipos";

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface ContaFrete {
  bruto: number;
  liquido: number;
  porTonelada: number;
  comissaoAdiantamento: number;
  comissaoSaldo: number;
  comissao: number;
  diesel: number;
  litros: number;
  pedagio: number;
  outrosGastos: number;
  despesas: number;
  sobra: number;
  saldoPrevisto: number;
  kmRodado: number | null;
  consumo: number | null;
  custoPorKm: number | null;
}

type Valores = Pick<Frete, "peso_t" | "tarifa" | "adiantamento" | "saldo" | "seguro" | "pedagio" | "comissao_pct" | "km_inicial" | "km_final">;

/**
 * Regras confirmadas com o dono (planilha do frete 514183):
 * quem contrata já desconta seguro e pedágio do saldo (saldo = bruto − adiantamento − seguro − pedágio),
 * então eles não saem de novo: frete líquido = adiantamento + saldo;
 * comissão = % do adiantamento + % do saldo, cada parte arredondada em centavos;
 * sobra = líquido − (diesel + comissão + outros gastos do frete).
 */
export function contaFrete(f: Valores, abast: Pick<Abastecimento, "litros" | "total">[] = [], gastos: Pick<GastoCaminhao, "valor">[] = []): ContaFrete {
  const pc = (f.comissao_pct || 0) / 100;
  const bruto = r2(f.peso_t * f.tarifa);
  const liquido = r2(f.adiantamento + f.saldo);
  const comissaoAdiantamento = r2(f.adiantamento * pc);
  const comissaoSaldo = r2(f.saldo * pc);
  const comissao = r2(comissaoAdiantamento + comissaoSaldo);
  const diesel = r2(abast.reduce((s, a) => s + a.total, 0));
  const litros = abast.reduce((s, a) => s + a.litros, 0);
  const outrosGastos = r2(gastos.reduce((s, g) => s + g.valor, 0));
  const pedagio = r2(f.pedagio || 0);
  const despesas = r2(diesel + comissao + outrosGastos);
  const kmRodado = f.km_inicial != null && f.km_final != null && f.km_final > f.km_inicial ? f.km_final - f.km_inicial : null;
  return {
    bruto,
    liquido,
    porTonelada: f.peso_t ? r2(liquido / f.peso_t) : 0,
    comissaoAdiantamento,
    comissaoSaldo,
    comissao,
    diesel,
    litros,
    pedagio,
    outrosGastos,
    despesas,
    sobra: r2(liquido - despesas),
    saldoPrevisto: r2(bruto - f.adiantamento - f.seguro - f.pedagio),
    kmRodado,
    consumo: kmRodado && litros ? r2(kmRodado / litros) : null,
    custoPorKm: kmRodado ? r2(despesas / kmRodado) : null,
  };
}

export interface LinhaCaminhao {
  caminhao_id: string | null;
  fretes: number;
  toneladas: number;
  receita: number;
  diesel: number;
  comissao: number;
  pedagioOutros: number;
  gastosCaminhao: number;
  resultado: number;
}

/**
 * Resumo de um período. Os fretes entram pela data de carregamento; os gastos
 * do caminhão sem frete, pela data do gasto. Recebe só as linhas do período.
 */
export function resumoPeriodo(fretes: Frete[], abast: Abastecimento[], gastos: GastoCaminhao[]): { linhas: LinhaCaminhao[]; total: LinhaCaminhao } {
  const mapa = new Map<string, LinhaCaminhao>();
  const linha = (id: string | null) => {
    const k = id ?? "";
    let l = mapa.get(k);
    if (!l) {
      l = { caminhao_id: id, fretes: 0, toneladas: 0, receita: 0, diesel: 0, comissao: 0, pedagioOutros: 0, gastosCaminhao: 0, resultado: 0 };
      mapa.set(k, l);
    }
    return l;
  };
  for (const f of fretes) {
    const c = contaFrete(f, abast.filter((a) => a.frete_id === f.id), gastos.filter((g) => g.frete_id === f.id));
    const l = linha(f.caminhao_id);
    l.fretes += 1;
    l.toneladas += f.peso_t;
    l.receita += c.liquido;
    l.diesel += c.diesel;
    l.comissao += c.comissao;
    l.pedagioOutros += c.outrosGastos;
  }
  for (const g of gastos) {
    if (g.frete_id) continue;
    linha(g.caminhao_id).gastosCaminhao += g.valor;
  }
  const linhas = [...mapa.values()].map((l) => ({
    ...l,
    toneladas: r2(l.toneladas),
    receita: r2(l.receita),
    diesel: r2(l.diesel),
    comissao: r2(l.comissao),
    pedagioOutros: r2(l.pedagioOutros),
    gastosCaminhao: r2(l.gastosCaminhao),
    resultado: r2(l.receita - l.diesel - l.comissao - l.pedagioOutros - l.gastosCaminhao),
  }));
  const soma = (k: keyof Omit<LinhaCaminhao, "caminhao_id">) => r2(linhas.reduce((s, l) => s + l[k], 0));
  return {
    linhas: linhas.sort((a, b) => b.resultado - a.resultado),
    total: {
      caminhao_id: null,
      fretes: linhas.reduce((s, l) => s + l.fretes, 0),
      toneladas: soma("toneladas"),
      receita: soma("receita"),
      diesel: soma("diesel"),
      comissao: soma("comissao"),
      pedagioOutros: soma("pedagioOutros"),
      gastosCaminhao: soma("gastosCaminhao"),
      resultado: soma("resultado"),
    },
  };
}
