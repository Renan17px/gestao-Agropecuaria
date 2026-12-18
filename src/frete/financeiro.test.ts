import { describe, expect, it } from "vitest";
import { confirmacao, movimentoAbastecimento, movimentoGasto, movimentoLancamento, movimentosDoFrete, porCategoria, totaisDoMes, vencimentosMensais } from "./financeiro";
import type { Frete, Lancamento } from "./tipos";

const frete: Frete = {
  id: "f1", farm_id: "x", numero: "514183", data: "2026-09-10", cliente: "Rezende", produto: "",
  origem: null, destino: null, distancia_km: null, caminhao_id: "c1", motorista_id: null,
  peso_t: 48.92, tarifa: 370, adiantamento: 12600, saldo: 4733.28, seguro: 48.92, pedagio: 0,
  comissao_pct: 12, km_inicial: null, km_final: null, status: "finalizado", observacao: "",
  adiantamento_recebido_em: null, saldo_recebido_em: null, comissao_paga_em: null,
};
const lanc = (o: Partial<Lancamento>): Lancamento => ({
  id: "l1", farm_id: "x", tipo: "saida", categoria: "Parcela do financiamento", descricao: "Scania", valor: 8000,
  vencimento: "2026-09-20", pago_em: null, caminhao_id: "c1", motorista_id: null, grupo: null, parcela: null, parcelas: null, ...o,
});

describe("financeiro do transporte", () => {
  it("nada do frete conta como pago sem confirmação", () => {
    const m = movimentosDoFrete(frete, "João");
    expect(m.map((x) => [x.categoria, x.valor, x.pago, x.data])).toEqual([
      ["Adiantamento de frete", 12600, false, "2026-09-10"],
      ["Saldo de frete", 4733.28, false, "2026-09-10"],
      ["Comissão de João (frete 514183)", 2079.99, false, "2026-09-10"],
    ]);
  });
  it("a confirmação guarda a data em que o dinheiro entrou ou saiu", () => {
    const m = movimentosDoFrete({ ...frete, adiantamento_recebido_em: "2026-10-02", comissao_paga_em: "2026-09-20" });
    expect(m.map((x) => [x.pago, x.data])).toEqual([[true, "2026-10-02"], [false, "2026-09-10"], [true, "2026-09-20"]]);
    expect(m[2].categoria).toBe("Comissão sem motorista (frete 514183)");
    const a = movimentoAbastecimento({ id: "a", farm_id: "x", frete_id: "f1", data: "2026-09-11", posto: "", litros: 1, total: 7, pago_em: "2026-09-30" }, frete);
    expect([a.pago, a.data, a.alvo]).toEqual([true, "2026-09-30", { tabela: "frete_abastecimentos", id: "a", campo: "pago_em" }]);
  });
  it("confirmar o saldo marca o frete como pago, e desfazer volta", () => {
    const saldo = movimentosDoFrete(frete)[1];
    expect(confirmacao(saldo, "2026-12-18")).toEqual({ saldo_recebido_em: "2026-12-18", status: "pago" });
    const pago = movimentosDoFrete({ ...frete, status: "pago", saldo_recebido_em: "2026-12-18" })[1];
    expect(confirmacao(pago, null)).toEqual({ saldo_recebido_em: null, status: "finalizado" });
    expect(confirmacao(movimentosDoFrete(frete)[0], "2026-12-18")).toEqual({ adiantamento_recebido_em: "2026-12-18" });
  });
  it("comissões ficam separadas por frete, mesmo com o mesmo motorista", () => {
    const movs = [
      ...movimentosDoFrete({ ...frete, comissao_paga_em: "2026-09-20" }, "Gabriel"),
      ...movimentosDoFrete({ ...frete, id: "f2", numero: "514200", comissao_paga_em: "2026-09-21" }, "Gabriel"),
    ].filter((m) => m.pago);
    expect(porCategoria(movs, "saida")).toEqual([
      { label: "Comissão de Gabriel (frete 514183)", value: 2079.99 },
      { label: "Comissão de Gabriel (frete 514200)", value: 2079.99 },
    ]);
  });
  it("totais do mês: só o confirmado entra no saldo, o resto fica previsto", () => {
    const movs = [
      ...movimentosDoFrete(frete),
      movimentoAbastecimento({ id: "a", farm_id: "x", frete_id: "f1", data: "2026-09-11", posto: "", litros: 1320, total: 9036.05, pago_em: null }, frete),
      movimentoGasto({ id: "g", farm_id: "x", caminhao_id: "c1", frete_id: null, data: "2026-09-15", categoria: "Pneus", descricao: "", valor: 3400, pago_em: null }),
      movimentoLancamento(lanc({})),
      movimentoLancamento(lanc({ id: "l2", vencimento: "2026-10-20" })),
      movimentoLancamento(lanc({ id: "l3", tipo: "entrada", categoria: "Reembolso", valor: 500, pago_em: "2026-09-05" })),
    ];
    const t = totaisDoMes(movs, "2026-09-01", "2026-09-30");
    expect(t.entradas).toBe(500);
    expect(t.saidas).toBe(0);
    expect(t.saldo).toBe(500);
    expect(t.aReceber).toBe(17333.28);
    expect(t.aPagar).toBe(22516.04);
    expect(t.previsao).toBe(-4682.76);
    expect(porCategoria(movs, "saida")[0]).toEqual({ label: "Parcela do financiamento", value: 16000 });
  });
  it("parcelas mensais mantêm o dia ou usam o último dia do mês", () => {
    expect(vencimentosMensais("2026-11-30", 4)).toEqual(["2026-11-30", "2026-12-30", "2027-01-30", "2027-02-28"]);
  });
  it("parcela aparece na descrição", () => {
    expect(movimentoLancamento(lanc({ parcela: 3, parcelas: 12 })).descricao).toBe("Scania (3/12)");
  });
});
