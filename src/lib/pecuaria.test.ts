import { describe, expect, it } from "vitest";
import {
  arrobas,
  categoriaDoSexo,
  categoriaSugerida,
  custoKgDieta,
  expandirBrincos,
  gmdEntre,
  gmdPorPeriodo,
  gmdRecente,
  lotacao,
  previsaoParto,
  projecaoAbate,
  resultadoLote,
  serieDoLote,
  unidadesAnimais,
} from "./pecuaria";
import { parseNum } from "./format";

describe("GMD", () => {
  it("é a diferença de peso dividida pelos dias", () => {
    expect(gmdEntre({ data: "2026-01-01", peso: 300 }, { data: "2026-03-02", peso: 360 })).toBeCloseTo(1, 5);
  });
  it("não divide por zero na mesma data", () => {
    expect(gmdEntre({ data: "2026-01-01", peso: 300 }, { data: "2026-01-01", peso: 310 })).toBeNull();
  });
  it("por período ignora datas repetidas (fica a última)", () => {
    const p = gmdPorPeriodo([
      { data: "2026-01-01", peso: 300 },
      { data: "2026-01-31", peso: 320 },
      { data: "2026-01-31", peso: 330 },
    ]);
    expect(p).toHaveLength(1);
    expect(p[0].gmd).toBeCloseTo(1, 5);
  });
  it("recente usa ganho total / dias das últimas n pesagens", () => {
    const g = gmdRecente(
      [
        { data: "2026-01-01", peso: 200 },
        { data: "2026-02-01", peso: 250 },
        { data: "2026-03-03", peso: 280 },
        { data: "2026-04-02", peso: 310 },
      ],
      3,
    );
    expect(g).toBeCloseTo(60 / 60, 5);
  });
  it("precisa de 2 pesagens", () => {
    expect(gmdRecente([{ data: "2026-01-01", peso: 200 }])).toBeNull();
    expect(gmdRecente([])).toBeNull();
  });
});

describe("projeção de abate", () => {
  it("calcula dias até o peso-alvo", () => {
    expect(projecaoAbate({ data: "2026-01-01", peso: 450 }, 0.9, 540)).toEqual({ data: "2026-04-11", dias: 100 });
  });
  it("já atingido devolve a data da pesagem", () => {
    expect(projecaoAbate({ data: "2026-01-01", peso: 560 }, 0.5, 540)).toEqual({ data: "2026-01-01", dias: 0 });
  });
  it("sem GMD positivo não projeta", () => {
    expect(projecaoAbate({ data: "2026-01-01", peso: 400 }, 0, 540)).toBeNull();
    expect(projecaoAbate({ data: "2026-01-01", peso: 400 }, -0.2, 540)).toBeNull();
    expect(projecaoAbate({ data: "2026-01-01", peso: 400 }, null, 540)).toBeNull();
    expect(projecaoAbate(null, 1, 540)).toBeNull();
    expect(projecaoAbate({ data: "2026-01-01", peso: 400 }, 1, null)).toBeNull();
  });
});

describe("arroba, UA e lotação", () => {
  it("arroba = peso x rendimento / 15", () => {
    expect(arrobas(540, 52)).toBeCloseTo(18.72, 2);
    expect(arrobas(300, 50)).toBe(10);
    expect(arrobas(null, 52)).toBeNull();
    expect(arrobas(0, 52)).toBeNull();
  });
  it("UA = peso total / 450", () => {
    expect(unidadesAnimais(9000)).toBe(20);
    expect(unidadesAnimais(9000, 0)).toBeNull();
  });
  it("lotação sem área é nula", () => {
    expect(lotacao(20, 10)).toBe(2);
    expect(lotacao(20, null)).toBeNull();
    expect(lotacao(20, 0)).toBeNull();
    expect(lotacao(null, 10)).toBeNull();
  });
  it("resultado por cabeça e por arroba sem divisão por zero", () => {
    expect(resultadoLote(100, 40, 0, null)).toEqual({ resultado: 60, porCabeca: null, porArroba: null, custoPorCabeca: null });
    const r = resultadoLote(1000, 400, 10, 30);
    expect(r.porCabeca).toBe(60);
    expect(r.porArroba).toBe(20);
    expect(r.custoPorCabeca).toBe(40);
  });
});

describe("lote", () => {
  it("série pondera amostra pelo nº de animais", () => {
    const s = serieDoLote(
      [
        { data: "2026-01-10", peso: 300 },
        { data: "2026-01-10", peso: 320 },
      ],
      [{ data: "2026-01-10", peso: 330, n: 8 }],
    );
    expect(s).toHaveLength(1);
    expect(s[0].peso).toBeCloseTo((300 + 320 + 330 * 8) / 10, 5);
    expect(s[0].n).toBe(10);
  });
  it("custo da dieta pondera pela proporção e exige custo de todos", () => {
    expect(custoKgDieta([{ proporcao_pct: 90, custo_kg: 1.2 }, { proporcao_pct: 10, custo_kg: 5 }])).toBeCloseTo(1.58, 5);
    expect(custoKgDieta([{ proporcao_pct: 90, custo_kg: 1.2 }, { proporcao_pct: 10, custo_kg: null }])).toBeNull();
    expect(custoKgDieta([])).toBeNull();
  });
});

describe("cadastro", () => {
  it("categoria pela idade e sexo", () => {
    expect(categoriaSugerida("M", "2026-06-01", "2026-12-01")).toBe("bezerro");
    expect(categoriaSugerida("F", "2025-06-01", "2026-12-01")).toBe("novilha");
    expect(categoriaSugerida("M", "2023-06-01", "2026-12-01")).toBe("boi");
    expect(categoriaSugerida("F", null)).toBeNull();
  });
  it("brincos em faixa e lista", () => {
    expect(expandirBrincos("098-101, A7").brincos).toEqual(["098", "099", "100", "101", "A7"]);
    expect(expandirBrincos("A10-A12").brincos).toEqual(["A10", "A11", "A12"]);
    expect(expandirBrincos("10-5").erro).toMatch(/invertida/);
    expect(expandirBrincos("5 5").erro).toMatch(/repetido/);
    expect(expandirBrincos("1-600").erro).toMatch(/máximo/);
  });
  it("previsão de parto em 290 dias", () => {
    expect(previsaoParto("2026-01-01")).toBe("2026-10-18");
  });
  it("lê número em pt-BR", () => {
    expect(parseNum("1.234,5")).toBe(1234.5);
    expect(parseNum("12.5")).toBe(12.5);
    expect(parseNum("")).toBeNull();
    expect(parseNum("abc")).toBeNull();
  });
});

describe("categoriaDoSexo", () => {
  it("mantém a categoria quando o sexo já combina", () => {
    expect(categoriaDoSexo("vaca", "F")).toBe("vaca");
    expect(categoriaDoSexo("cavalo", "M")).toBe("cavalo");
  });
  it("troca cavalo por égua e vice-versa", () => {
    expect(categoriaDoSexo("cavalo", "F")).toBe("egua");
    expect(categoriaDoSexo("egua", "M")).toBe("cavalo");
  });
  it("bovino segue a idade, ou o padrão sem nascimento", () => {
    expect(categoriaDoSexo("boi", "F", "2025-06-01")).not.toBe("boi");
    expect(categoriaDoSexo("garrote", "F")).toBe("novilha");
  });
});
