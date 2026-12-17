import { describe, expect, it } from "vitest";
import {
  REGRAS_PADRAO,
  diasPrevistosNoModulo,
  diasRestantes,
  estimarMassa,
  grauConfianca,
  historicoOcupacao,
  leituraModulo,
  planejarRotacao,
  regrasDaFazenda,
  regressaoLinear,
  sugerirModulo,
  uaHaSuportada,
  ultimaSaida,
  type Calibracao,
  type LoteRotacao,
  type ModuloRotacao,
  type Regras,
} from "./calculos";

const R: Regras = { ...REGRAS_PADRAO };
const HOJE = "2026-12-17";

describe("regras por fazenda (rule_config)", () => {
  it("usa o padrão e sobrescreve com o que a fazenda gravou", () => {
    const r = regrasDaFazenda([{ chave: "dias_descanso_min", valor: "35" }, { chave: "consumo_pct_pv", valor: 2 }]);
    expect(r.dias_descanso_min).toBe(35);
    expect(r.consumo_pct_pv).toBe(2);
    expect(r.massa_entrada_kg_ha).toBe(REGRAS_PADRAO.massa_entrada_kg_ha);
  });
  it("ignora chave desconhecida e valor fora da faixa", () => {
    const r = regrasDaFazenda([{ chave: "xyz", valor: 1 }, { chave: "eficiencia_pastejo_pct", valor: 500 }]);
    expect(r.eficiencia_pastejo_pct).toBe(REGRAS_PADRAO.eficiencia_pastejo_pct);
  });
});

describe("regra 1: massa de forragem", () => {
  it("sem calibração usa a reta genérica e marca como genérica", () => {
    const m = estimarMassa(0.6, R)!;
    // 6000 x 0,6 - 900 = 2700, faixa ±30%
    expect(m.massa).toBe(2700);
    expect(m.min).toBe(1890);
    expect(m.max).toBe(3510);
    expect(m.reta).toBe("generica");
  });
  it("usa a reta editada em rule_config", () => {
    const m = estimarMassa(0.5, { ...R, reta_inclinacao: 5000, reta_intercepto: 0, faixa_generica_pct: 10 })!;
    expect(m).toMatchObject({ massa: 2500, min: 2250, max: 2750 });
  });
  it("sem NDVI não estima", () => {
    expect(estimarMassa(null, R)).toBeNull();
    expect(estimarMassa(Number.NaN, R)).toBeNull();
  });
  it("nunca dá massa negativa", () => {
    expect(estimarMassa(0.05, R)!.massa).toBe(0);
  });
  it("com calibração válida usa a reta da fazenda e a faixa de previsão", () => {
    const reg = regressaoLinear([
      { ndvi: 0.4, massa: 1550 },
      { ndvi: 0.5, massa: 1950 },
      { ndvi: 0.6, massa: 2600 },
      { ndvi: 0.7, massa: 2950 },
      { ndvi: 0.8, massa: 3500 },
    ])!;
    const calib: Calibracao = { capim_chave: "mombaça", tipo_capim: "Mombaça", n_amostras: 5, ndvi_min: 0.4, ndvi_max: 0.8, ...reg };
    const m = estimarMassa(0.6, R, calib)!;
    expect(m.reta).toBe("calibrada");
    expect(m.massa).toBeCloseTo(reg.inclinacao * 0.6 + reg.intercepto, -1);
    expect(m.min).toBeLessThan(m.massa);
    expect(m.max).toBeGreaterThan(m.massa);
    expect(m.extrapolada).toBe(false);
    // Longe da média das medições, a faixa abre.
    const longe = estimarMassa(0.95, R, calib)!;
    expect(longe.max - longe.min).toBeGreaterThan(m.max - m.min);
    expect(longe.extrapolada).toBe(true);
  });
  it("calibração com poucos pares ou inclinação negativa cai na genérica", () => {
    const ruim: Calibracao = { capim_chave: "", tipo_capim: null, inclinacao: -100, intercepto: 3000, n_amostras: 9, r2: 0.1, erro_padrao_kg: 300, ndvi_medio: 0.5, ndvi_sxx: 0.1, ndvi_min: 0.3, ndvi_max: 0.7 };
    expect(estimarMassa(0.6, R, ruim)!.reta).toBe("generica");
    expect(estimarMassa(0.6, R, { ...ruim, inclinacao: 5000, n_amostras: 4 })!.reta).toBe("generica");
  });
  it("regressão linear acha a reta exata quando os pontos estão alinhados", () => {
    const reg = regressaoLinear([0.3, 0.5, 0.7].map((x) => ({ ndvi: x, massa: 5000 * x - 500 })))!;
    expect(reg.inclinacao).toBeCloseTo(5000, 6);
    expect(reg.intercepto).toBeCloseTo(-500, 6);
    expect(reg.r2).toBeCloseTo(1, 9);
    expect(reg.erro_padrao_kg).toBeCloseTo(0, 2);
  });
  it("regressão sem variação de NDVI não existe", () => {
    expect(regressaoLinear([{ ndvi: 0.5, massa: 1 }, { ndvi: 0.5, massa: 2 }])).toBeNull();
    expect(regressaoLinear([{ ndvi: 0.5, massa: 1 }])).toBeNull();
  });
});

describe("regra 2: capacidade de lotação", () => {
  it("UA/ha = (massa acima da saída) × eficiência ÷ (consumo por UA × dias)", () => {
    // (2800 - 1500) x 0,5 / (450 x 2,5% x 7) = 650 / 78,75
    expect(uaHaSuportada(2800, 450, R)).toBeCloseTo(650 / 78.75, 6);
  });
  it("respeita peso da UA, consumo e dias editáveis", () => {
    const r = { ...R, consumo_pct_pv: 2, eficiencia_pastejo_pct: 60, massa_saida_kg_ha: 1000 };
    expect(uaHaSuportada(3000, 500, r, 10)).toBeCloseTo((2000 * 0.6) / (10 * 10), 6);
  });
  it("massa abaixo do resíduo suporta zero; sem massa ou dias zero não calcula", () => {
    expect(uaHaSuportada(1200, 450, R)).toBe(0);
    expect(uaHaSuportada(null, 450, R)).toBeNull();
    expect(uaHaSuportada(3000, 450, R, 0)).toBeNull();
    expect(uaHaSuportada(3000, 0, R)).toBeNull();
  });
});

describe("regra 3: dias de ocupação restantes", () => {
  const massa = { massa: 3000, min: 2400, max: 3600, reta: "generica" as const, extrapolada: false };
  it("massa acima da saída × área × eficiência ÷ consumo do lote", () => {
    // 50 bois de 450 kg = 22 500 kg, consumo 2,5% = 562,5 kg MS/dia
    // (3000-1500) x 10 ha x 0,5 = 7500 kg -> 13,3 dias
    const o = diasRestantes({ massa, dataImagem: HOJE, areaHa: 10, entrada: "2026-12-10", pesoTotalKg: 22500, hoje: HOJE }, R)!;
    expect(o.consumoDiaKg).toBeCloseTo(562.5);
    expect(o.dias).toBe(13);
    expect(o.saidaPrevista).toBe("2026-12-30");
    expect(o.diasMin).toBe(8); // (2400-1500)x10x0,5/562,5 = 8
    expect(o.diasMax).toBe(18);
  });
  it("desconta o que o lote comeu desde a imagem", () => {
    const o = diasRestantes({ massa, dataImagem: "2026-12-12", areaHa: 10, entrada: "2026-12-01", pesoTotalKg: 22500, hoje: HOJE }, R)!;
    // 7500 - 5 dias x 562,5 = 4687,5 -> 8 dias
    expect(o.dias).toBe(8);
  });
  it("se o lote entrou depois da imagem, conta só desde a entrada", () => {
    const o = diasRestantes({ massa, dataImagem: "2026-12-01", areaHa: 10, entrada: "2026-12-15", pesoTotalKg: 22500, hoje: HOJE }, R)!;
    expect(o.dias).toBe(11); // 7500 - 2 x 562,5 = 6375 -> 11,3
  });
  it("nunca fica negativo", () => {
    const o = diasRestantes({ massa: { ...massa, massa: 1400, min: 1000, max: 1800 }, dataImagem: HOJE, areaHa: 10, entrada: null, pesoTotalKg: 22500, hoje: HOJE }, R)!;
    expect(o.dias).toBe(0);
    expect(o.saidaPrevista).toBe(HOJE);
  });
  it("lote sem peso ou Pasto sem área: sem cálculo, sem erro", () => {
    expect(diasRestantes({ massa, dataImagem: HOJE, areaHa: 10, entrada: null, pesoTotalKg: 0, hoje: HOJE }, R)).toBeNull();
    expect(diasRestantes({ massa, dataImagem: HOJE, areaHa: 0, entrada: null, pesoTotalKg: 1000, hoje: HOJE }, R)).toBeNull();
  });
  it("dias previstos num Pasto novo para o lote", () => {
    expect(diasPrevistosNoModulo(massa, 10, 22500, R)).toBe(13);
    expect(diasPrevistosNoModulo(massa, 10, 0, R)).toBeNull();
  });
});

const est = (massa: number, dataImagem = "2026-12-12", validPct = 95) => ({
  massa: { massa, min: massa * 0.7, max: massa * 1.3, reta: "generica" as const, extrapolada: false },
  ndvi: (massa + 900) / 6000,
  dataImagem,
  validPct,
});
const mod = (id: string, extra: Partial<ModuloRotacao> = {}): ModuloRotacao => ({
  id,
  nome: `M${id}`,
  areaHa: 10,
  status: "ativo",
  ocupadoPor: null,
  reservadoPara: null,
  ultimaSaida: "2026-11-01",
  estimativa: est(3000),
  ...extra,
});
const ctx = { entrada: HOJE, hoje: HOJE, pesoTotalKg: 22500, moduloAtual: "atual" };

describe("regra 4: sugestão do próximo pasto", () => {
  it("escolhe o de maior massa acima do alvo de entrada com descanso suficiente", () => {
    const s = sugerirModulo([mod("1", { estimativa: est(3000) }), mod("2", { estimativa: est(3600) }), mod("3", { estimativa: est(3200) })], ctx, R);
    expect(s.escolhido?.modulo.id).toBe("2");
    expect(s.candidatos.map((c) => c.modulo.id)).toEqual(["2", "3", "1"]);
    expect(s.saida).toBe("2027-01-04"); // 18 dias depois da entrada
    expect(s.escolhido?.diasPrevistos).toBe(Math.floor(((3600 - 1500) * 10 * 0.5) / 562.5));
  });
  it("exclui com motivo: descanso curto, massa baixa, ocupado, reforma, imagem velha, sem imagem, reservado", () => {
    const s = sugerirModulo(
      [
        mod("curto", { ultimaSaida: "2026-12-01", estimativa: est(5000) }),
        mod("baixa", { estimativa: est(2000) }),
        mod("ocup", { ocupadoPor: "Lote B", estimativa: est(5000) }),
        mod("ref", { status: "em_reforma", estimativa: est(5000) }),
        mod("velha", { estimativa: est(5000, "2026-11-01") }),
        mod("nuvem", { estimativa: null }),
        mod("res", { reservadoPara: "Lote C", estimativa: est(5000) }),
        mod("atual", { estimativa: est(5000) }),
      ],
      ctx,
      R,
    );
    expect(s.escolhido).toBeNull();
    const motivo = Object.fromEntries(s.candidatos.map((c) => [c.modulo.id, c.motivo]));
    expect(motivo).toEqual({ curto: "descanso", baixa: "massa", ocup: "ocupado", ref: "status", velha: "imagem_velha", nuvem: "sem_imagem", res: "reservado", atual: "atual" });
  });
  it("descanso é contado até a data de entrada prevista", () => {
    const m = mod("1", { ultimaSaida: "2026-11-25" }); // 22 dias hoje
    expect(sugerirModulo([m], ctx, R).escolhido).toBeNull();
    expect(sugerirModulo([m], { ...ctx, entrada: "2026-12-23" }, R).escolhido?.modulo.id).toBe("1");
  });
  it("pasto novo (sem histórico) é aceito com confiança rebaixada", () => {
    const s = sugerirModulo([mod("novo", { ultimaSaida: null })], ctx, R);
    expect(s.escolhido?.modulo.id).toBe("novo");
    expect(s.escolhido?.confianca).toBe("baixa"); // genérica (média) - sem histórico
    expect(s.escolhido?.motivosConfianca.join()).toMatch(/sem histórico/);
  });
  it("empate de massa: o que descansou mais", () => {
    const s = sugerirModulo([mod("a", { ultimaSaida: "2026-11-10" }), mod("b", { ultimaSaida: "2026-10-01" })], ctx, R);
    expect(s.escolhido?.modulo.id).toBe("b");
  });
  it("respeita os limites editados em rule_config", () => {
    const r = { ...R, massa_entrada_kg_ha: 3500, dias_descanso_min: 10 };
    const s = sugerirModulo([mod("1", { estimativa: est(3200) }), mod("2", { ultimaSaida: "2026-12-05", estimativa: est(3600) })], ctx, r);
    expect(s.escolhido?.modulo.id).toBe("2");
  });
});

describe("confiança", () => {
  it("calibrada e imagem boa = alta; genérica = média; problemas rebaixam", () => {
    expect(grauConfianca({ reta: "calibrada", idadeImagemDias: 2, validPct: 95, areaHa: 10 }, R).grau).toBe("alta");
    expect(grauConfianca({ reta: "generica", idadeImagemDias: 2, validPct: 95, areaHa: 10 }, R).grau).toBe("media");
    expect(grauConfianca({ reta: "generica", idadeImagemDias: 15, validPct: 95, areaHa: 10 }, R).grau).toBe("baixa");
    expect(grauConfianca({ reta: "calibrada", idadeImagemDias: 2, validPct: 70, areaHa: 1 }, R).grau).toBe("baixa");
  });
});

describe("histórico de ocupação", () => {
  it("monta períodos e a última saída de cada pasto", () => {
    const occ = historicoOcupacao(
      [
        { data: "2026-10-01", lot_id: "L1", paddock_origem_id: null, paddock_destino_id: "A" },
        { data: "2026-10-20", lot_id: "L1", paddock_origem_id: "A", paddock_destino_id: "B" },
        { data: "2026-11-15", lot_id: "L1", paddock_origem_id: "B", paddock_destino_id: "C" },
        { data: "2026-11-01", lot_id: "L2", paddock_origem_id: "D", paddock_destino_id: null },
      ],
      [
        { id: "L1", paddock_id: "C", paddock_desde: "2026-11-15" },
        { id: "L2", paddock_id: null, paddock_desde: null },
        { id: "L3", paddock_id: "E", paddock_desde: "2026-12-01" },
      ],
    );
    expect(occ).toContainEqual({ paddockId: "A", lotId: "L1", inicio: "2026-10-01", fim: "2026-10-20" });
    expect(occ).toContainEqual({ paddockId: "C", lotId: "L1", inicio: "2026-11-15", fim: null });
    expect(occ).toContainEqual({ paddockId: "D", lotId: "L2", inicio: null, fim: "2026-11-01" });
    expect(occ).toContainEqual({ paddockId: "E", lotId: "L3", inicio: "2026-12-01", fim: null });
    const saida = ultimaSaida(occ);
    expect(saida.get("B")).toBe("2026-11-15");
    expect(saida.get("C")).toBeUndefined();
  });
});

describe("leitura do pasto", () => {
  it("segue a tabela do satélite à decisão", () => {
    expect(leituraModulo({ ocupado: false, massa: 3000, ndvi: 0.65, ndviAnterior: 0.64, diasDescanso: 40 }, R)).toBe("pronto");
    expect(leituraModulo({ ocupado: true, massa: 1600, ndvi: 0.4, ndviAnterior: 0.5, diasDescanso: null }, R)).toBe("saida");
    expect(leituraModulo({ ocupado: false, massa: 2000, ndvi: 0.48, ndviAnterior: 0.4, diasDescanso: 15 }, R)).toBe("rebrota");
    expect(leituraModulo({ ocupado: false, massa: 1200, ndvi: 0.35, ndviAnterior: 0.36, diasDescanso: 60 }, R)).toBe("degradacao");
    expect(leituraModulo({ ocupado: false, massa: null, ndvi: null, ndviAnterior: null, diasDescanso: 60 }, R)).toBe("sem_imagem");
  });
});

describe("planejamento entre lotes", () => {
  const lote = (id: string, extra: Partial<LoteRotacao> = {}): LoteRotacao => ({
    id,
    nome: `Lote ${id}`,
    sistema: "pasto",
    paddockId: null,
    paddockDesde: null,
    cabecas: 50,
    pesoTotalKg: 22500,
    planoAbertoModulo: null,
    ...extra,
  });

  it("trata lote sem Pasto, confinado, sem peso e sem animais como casos explícitos", () => {
    const p = planejarRotacao(
      [lote("a"), lote("b", { sistema: "confinamento" }), lote("c", { paddockId: "x", pesoTotalKg: null }), lote("d", { cabecas: 0 })],
      [mod("x", { ocupadoPor: "Lote c" }), mod("y")],
      R,
      HOJE,
    );
    expect(p.map((x) => x.situacao)).toEqual(["sem_modulo", "confinamento", "sem_peso", "sem_animais"]);
    expect(p[0].hora).toBe(true);
    expect(p[0].sugestao?.escolhido?.modulo.id).toBe("y");
  });

  it("dois lotes com saída próxima não recebem o mesmo pasto", () => {
    const p = planejarRotacao(
      [
        lote("a", { paddockId: "pa", paddockDesde: "2026-12-01" }),
        lote("b", { paddockId: "pb", paddockDesde: "2026-12-01" }),
      ],
      [
        mod("pa", { ocupadoPor: "Lote a", estimativa: est(1700, HOJE) }),
        mod("pb", { ocupadoPor: "Lote b", estimativa: est(1600, HOJE) }),
        mod("m1", { estimativa: est(4000) }),
        mod("m2", { estimativa: est(3500) }),
      ],
      R,
      HOJE,
    );
    expect(p.every((x) => x.hora)).toBe(true);
    const escolhidos = p.map((x) => x.sugestao?.escolhido?.modulo.id);
    expect(new Set(escolhidos).size).toBe(2);
    // b sai primeiro (menos massa), então escolhe primeiro o melhor
    expect(p.find((x) => x.lote.id === "b")!.sugestao!.escolhido!.modulo.id).toBe("m1");
  });

  it("lote com plano em aberto reserva o Pasto e não recebe nova sugestão", () => {
    const p = planejarRotacao(
      [lote("a", { planoAbertoModulo: "m1" }), lote("b")],
      [mod("m1", { estimativa: est(4000) }), mod("m2", { estimativa: est(3000) })],
      R,
      HOJE,
    );
    expect(p[0].sugestao).toBeNull();
    expect(p[1].sugestao?.escolhido?.modulo.id).toBe("m2");
  });

  it("lote com Pasto sem imagem válida não quebra", () => {
    const p = planejarRotacao([lote("a", { paddockId: "x" })], [mod("x", { estimativa: null, ocupadoPor: "Lote a" })], R, HOJE);
    expect(p[0].situacao).toBe("sem_imagem");
    expect(p[0].ocupacao).toBeNull();
  });
});
