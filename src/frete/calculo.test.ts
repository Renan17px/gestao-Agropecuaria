import { describe, expect, it } from "vitest";
import { contaFrete, resumoPeriodo } from "./calculo";
import type { Abastecimento, Frete, GastoCaminhao } from "./tipos";

const frete: Frete = {
  id: "f1", farm_id: "x", numero: "514183", data: "2026-09-10", cliente: "Rezende", produto: "",
  origem: null, destino: null, distancia_km: null, caminhao_id: "c1", motorista_id: null,
  peso_t: 48.92, tarifa: 370, adiantamento: 12600, saldo: 4733.28, seguro: 48.92, pedagio: 0,
  comissao_pct: 12, km_inicial: null, km_final: null, status: "pago", observacao: "",
  adiantamento_recebido_em: null, saldo_recebido_em: null, comissao_paga_em: null, comissao_saldo_paga_em: null,
};
const ab = (litros: number, total: number): Abastecimento => ({ id: String(total), farm_id: "x", frete_id: "f1", data: "2026-09-12", posto: "", litros, total, pago_em: null });
const abast = [ab(200, 1318), ab(100, 665.97), ab(500, 3345), ab(520.659, 3707.08)];

describe("frete 514183 da planilha", () => {
  const c = contaFrete(frete, abast);
  it("valor bruto", () => expect(c.bruto).toBe(18100.4));
  it("frete líquido é adiantamento + saldo (seguro e pedágio já saíram do saldo)", () => expect(c.liquido).toBe(17333.28));
  it("valor final por tonelada", () => expect(c.porTonelada).toBe(354.32));
  it("comissão de 12% em cada parte", () => {
    expect(c.comissaoAdiantamento).toBe(1512);
    expect(c.comissaoSaldo).toBe(567.99);
    expect(c.comissao).toBe(2079.99);
  });
  it("diesel", () => expect(c.diesel).toBe(9036.05));
  it("despesas e sobra", () => {
    expect(c.despesas).toBe(11116.04);
    expect(c.sobra).toBe(6217.24); // igual à planilha
  });
  it("sem KM não calcula consumo", () => expect(c.consumo).toBeNull());
});

describe("resumo do mês", () => {
  it("soma gasto do caminhão fora de viagem no caminhão e não no frete", () => {
    const pneu: GastoCaminhao = { id: "g1", farm_id: "x", caminhao_id: "c1", frete_id: null, data: "2026-09-18", categoria: "Pneus", descricao: "", valor: 3400 , pago_em: null };
    const r = resumoPeriodo([frete], abast, [pneu]);
    expect(r.total.receita).toBe(17333.28);
    expect(r.total.gastosCaminhao).toBe(3400);
    expect(r.total.resultado).toBe(2817.24);
  });
});

describe("saldo sugerido", () => {
  it("desconta adiantamento, seguro e pedágio do bruto", () => {
    expect(contaFrete({ ...frete, pedagio: 0 }).saldoPrevisto).toBe(5451.48);
    expect(contaFrete({ ...frete, pedagio: 712.8 }).saldoPrevisto).toBe(4738.68);
  });
  it("pedágio não sai de novo da sobra", () => {
    expect(contaFrete({ ...frete, pedagio: 712.8 }, abast).sobra).toBe(contaFrete(frete, abast).sobra);
  });
});
