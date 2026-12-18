import { describe, expect, it } from "vitest";
import { movimentoAbastecimento, movimentoGasto, movimentoLancamento, movimentosDoFrete, porCategoria, totaisDoMes, vencimentosMensais } from "./financeiro";
import type { Frete, Lancamento } from "./tipos";

const frete: Frete = {
  id: "f1", farm_id: "x", numero: "514183", data: "2026-09-10", cliente: "Rezende", produto: "",
  origem: null, destino: null, distancia_km: null, caminhao_id: "c1", motorista_id: null,
  peso_t: 48.92, tarifa: 370, adiantamento: 12600, saldo: 4733.28, seguro: 48.92, pedagio: 0,
  comissao_pct: 12, km_inicial: null, km_final: null, status: "finalizado", observacao: "",
};
const lanc = (o: Partial<Lancamento>): Lancamento => ({
  id: "l1", farm_id: "x", tipo: "saida", categoria: "Parcela do financiamento", descricao: "Scania", valor: 8000,
  vencimento: "2026-09-20", pago_em: null, caminhao_id: "c1", motorista_id: null, grupo: null, parcela: null, parcelas: null, ...o,
});

describe("financeiro do transporte", () => {
  it("frete vira adiantamento recebido, saldo a receber, seguro e comissão pagos", () => {
    const m = movimentosDoFrete(frete);
    expect(m.map((x) => [x.categoria, x.valor, x.pago])).toEqual([
      ["Adiantamento de frete", 12600, true],
      ["Saldo de frete", 4733.28, false],
      ["Seguro da carga", 48.92, true],
      ["Comissão do motorista", 2079.99, true],
    ]);
  });
  it("frete pago conta o saldo como recebido", () => {
    expect(movimentosDoFrete({ ...frete, status: "pago" }).find((x) => x.categoria === "Saldo de frete")?.pago).toBe(true);
  });
  it("totais do mês separam realizado e previsto", () => {
    const movs = [
      ...movimentosDoFrete(frete),
      movimentoAbastecimento({ id: "a", farm_id: "x", frete_id: "f1", data: "2026-09-11", posto: "", litros: 1320, total: 9036.05 }, frete),
      movimentoGasto({ id: "g", farm_id: "x", caminhao_id: "c1", frete_id: null, data: "2026-09-15", categoria: "Pneus", descricao: "", valor: 3400 }),
      movimentoLancamento(lanc({})),
      movimentoLancamento(lanc({ id: "l2", vencimento: "2026-10-20" })),
      movimentoLancamento(lanc({ id: "l3", tipo: "entrada", categoria: "Reembolso", valor: 500, pago_em: "2026-09-05" })),
    ];
    const t = totaisDoMes(movs, "2026-09-01", "2026-09-30");
    expect(t.entradas).toBe(13100);
    expect(t.saidas).toBe(14564.96);
    expect(t.saldo).toBe(-1464.96);
    expect(t.aReceber).toBe(4733.28);
    expect(t.aPagar).toBe(8000);
    expect(t.previsao).toBe(-4731.68);
    expect(porCategoria(movs, "saida")[0]).toEqual({ label: "Parcela do financiamento", value: 16000 });
  });
  it("parcelas mensais mantêm o dia ou usam o último dia do mês", () => {
    expect(vencimentosMensais("2026-11-30", 4)).toEqual(["2026-11-30", "2026-12-30", "2027-01-30", "2027-02-28"]);
  });
  it("parcela aparece na descrição", () => {
    expect(movimentoLancamento(lanc({ parcela: 3, parcelas: 12 })).descricao).toBe("Scania (3/12)");
  });
});
