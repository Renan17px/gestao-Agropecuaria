import { describe, expect, it } from "vitest";
import { CONFIG_PADRAO, ajusteDoEscore, diasDeCocho, dividirTratos, faseDoDia, necessidadeIngredientes, resultadoBaia, sugestaoTrato } from "./calculos";

const escala = CONFIG_PADRAO.escala;

describe("fases e dias de cocho", () => {
  it("conta o dia da entrada como dia 0", () => {
    expect(diasDeCocho("2026-12-01", "2026-12-01")).toBe(0);
    expect(diasDeCocho("2026-12-01", "2026-12-18")).toBe(17);
    expect(diasDeCocho(null, "2026-12-18")).toBeNull();
  });
  it("acha a fase pela faixa de dias", () => {
    expect(faseDoDia(CONFIG_PADRAO.fases, 0)?.fase.nome).toBe("Adaptação");
    expect(faseDoDia(CONFIG_PADRAO.fases, 22)?.fase.nome).toBe("Crescimento");
    expect(faseDoDia(CONFIG_PADRAO.fases, 300)?.fase.nome).toBe("Terminação");
  });
  it("depois da última fase com fim, fica na última", () => {
    expect(faseDoDia([{ de: 0, ate: 20, nome: "A" }, { de: 21, ate: 80, nome: "B" }], 95)?.fase.nome).toBe("B");
  });
});

describe("escore e sugestão", () => {
  it("usa a nota mais próxima", () => {
    expect(ajusteDoEscore(escala, 0)).toBe(10);
    expect(ajusteDoEscore(escala, 2.4)).toBe(-5);
    expect(ajusteDoEscore(escala, null)).toBeNull();
  });
  it("aplica o ajuste da nota ao trato de hoje", () => {
    const s = sugestaoTrato({ programadoHoje: 1000, fornecidoHoje: 950, escore: 0, escala, cabecas: 100, consumoCabDia: 10 });
    expect(s).toEqual({ kg: 1100, motivo: "escore", ajuste_pct: 10 });
  });
  it("sem programado usa o fornecido", () => {
    expect(sugestaoTrato({ programadoHoje: null, fornecidoHoje: 800, escore: 3, escala, cabecas: 100, consumoCabDia: 10 }).kg).toBe(720);
  });
  it("sem escore repete o trato", () => {
    expect(sugestaoTrato({ programadoHoje: 1000, fornecidoHoje: null, escore: null, escala, cabecas: 100, consumoCabDia: 10 })).toMatchObject({ kg: 1000, motivo: "sem_escore" });
  });
  it("sem histórico usa cabeças x consumo da dieta", () => {
    expect(sugestaoTrato({ programadoHoje: null, fornecidoHoje: null, escore: null, escala, cabecas: 40, consumoCabDia: 9.5 })).toMatchObject({ kg: 380, motivo: "consumo_dieta" });
    expect(sugestaoTrato({ programadoHoje: null, fornecidoHoje: null, escore: 1, escala, cabecas: 40, consumoCabDia: null }).motivo).toBe("sem_base");
  });
});

describe("divisão nos tratos", () => {
  it("soma exatamente o total, como o banco", () => {
    expect(dividirTratos(500, [60, 40])).toEqual([300, 200]);
    const t = dividirTratos(1001, [34, 33, 33]);
    expect(t).toEqual([340, 330, 331]);
    expect(t.reduce((a, b) => a + b, 0)).toBe(1001);
  });
});

describe("ingredientes", () => {
  it("soma por item e mostra o que falta", () => {
    const r = necessidadeIngredientes(
      [{ diet_id: "d1", kg: 1000 }, { diet_id: "d2", kg: 500 }],
      [
        { diet_id: "d1", item_id: "milho", proporcao_pct: 70 },
        { diet_id: "d1", item_id: "nucleo", proporcao_pct: 30 },
        { diet_id: "d2", item_id: "milho", proporcao_pct: 100 },
      ],
      new Map([["milho", 1000], ["nucleo", 500]]),
    );
    expect(r[0]).toEqual({ item_id: "milho", kg: 1200, saldo: 1000, falta: 200 });
    expect(r[1]).toEqual({ item_id: "nucleo", kg: 300, saldo: 500, falta: 0 });
  });
});

describe("resultado da baia", () => {
  it("calcula ganho, conversão e custo da arroba", () => {
    const r = resultadoBaia({
      entrada: "2026-11-01",
      ref: "2026-12-01",
      consumos: Array.from({ length: 31 }, (_, i) => ({ data: `2026-11-${String(i + 1).padStart(2, "0")}`.replace("2026-11-31", "2026-12-01"), kg: 1000, custo: 1000 })),
      serie: [{ data: "2026-10-30", peso: 400 }, { data: "2026-12-01", peso: 448 }],
      cabecas: 100,
      rendimentoPct: 50,
    });
    expect(r.dias).toBe(30);
    expect(r.pesoEntrada).toBe(400);
    expect(r.gmd).toBeCloseTo(1.5, 5);
    expect(r.ganhoCab).toBe(48);
    expect(r.consumoTotalKg).toBe(31000);
    expect(r.consumoCabDia7).toBeCloseTo(10, 5);
    expect(r.conversao).toBeCloseTo(31000 / 4800, 5);
    // 4800 kg vivos a 50% = 160 @
    expect(r.custoArroba).toBeCloseTo(31000 / 160, 5);
  });
  it("sem pesagem não inventa ganho", () => {
    const r = resultadoBaia({ entrada: "2026-11-01", ref: "2026-11-10", consumos: [{ data: "2026-11-05", kg: 500, custo: null }], serie: [], cabecas: 50, rendimentoPct: 50 });
    expect(r.gmd).toBeNull();
    expect(r.conversao).toBeNull();
    expect(r.custoTotal).toBeNull();
  });
});
