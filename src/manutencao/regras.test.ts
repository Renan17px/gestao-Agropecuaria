import { describe, expect, it } from "vitest";
import { ordenarEventos, ordenarPendentes, situacaoDoPasto, ultimaPorTipo, ultimoCuidadoPorPasto, tempoDesde, type Evento, type Pendente } from "./regras";


const pend = (data: string | null, extra: Partial<Pendente> = {}): Pendente => ({
  key: `k-${data}-${extra.pastoNome ?? ""}`, origem: "manutencao", paddockId: "p1", pastoNome: "A", titulo: "Roçada",
  data, prioridade: "normal", responsavel: null, ...extra,
});
const ev = (tipo: Evento["tipo"], data: string, extra: Partial<Evento> = {}): Evento => ({
  key: `${tipo}-${data}-${extra.paddockId ?? "p1"}`, tipo, data, paddockId: "p1", pastoNome: "A", titulo: "x", ...extra,
});

describe("situação do Pasto", () => {
  const H = "2026-12-19";
  it("atrasada vence tudo, até reforma", () => {
    expect(situacaoDoPasto({ status: "em_reforma" }, [pend("2026-12-18")], null, H)).toBe("atrasada");
  });
  it("reforma quando nada vencido", () => {
    expect(situacaoDoPasto({ status: "em_reforma" }, [pend("2026-12-25")], null, H)).toBe("reforma");
  });
  it("a fazer com data futura ou sem data", () => {
    expect(situacaoDoPasto({ status: "ativo" }, [pend(null)], null, H)).toBe("a_fazer");
    expect(situacaoDoPasto({ status: "ativo" }, [pend("2026-12-19")], null, H)).toBe("a_fazer");
  });
  it("em dia com cuidado no último ano, senão sem registro", () => {
    expect(situacaoDoPasto({ status: "ativo" }, [], "2026-01-10", H)).toBe("em_dia");
    expect(situacaoDoPasto({ status: "ativo" }, [], "2025-12-01", H)).toBe("sem_registro");
    expect(situacaoDoPasto({ status: "ativo" }, [], null, H)).toBe("sem_registro");
  });
});

describe("ordens", () => {
  it("pendentes: data mais cedo primeiro, sem data no fim, alta antes no mesmo dia", () => {
    const r = ordenarPendentes([pend(null), pend("2026-12-20", { pastoNome: "B" }), pend("2026-12-20", { pastoNome: "C", prioridade: "alta" }), pend("2026-11-01")]);
    expect(r.map((p) => [p.data, p.pastoNome])).toEqual([["2026-11-01", "A"], ["2026-12-20", "C"], ["2026-12-20", "B"], [null, "A"]]);
  });
  it("eventos: mais novo primeiro", () => {
    expect(ordenarEventos([ev("produto", "2026-01-01"), ev("entrada", "2026-05-01")]).map((e) => e.data)).toEqual(["2026-05-01", "2026-01-01"]);
  });
});

describe("últimos cuidados", () => {
  const eventos = [
    ev("manutencao", "2026-03-01", { tipoManut: "rocada" }),
    ev("manutencao", "2026-08-01", { tipoManut: "rocada" }),
    ev("produto", "2026-09-10", { tipoManut: "adubacao" }),
    ev("entrada", "2026-11-01"),
    ev("manutencao", "2026-10-01", { tipoManut: "cerca", paddockId: "p2" }),
  ];
  it("gado entrando não conta como cuidado", () => {
    const m = ultimoCuidadoPorPasto(eventos);
    expect(m.get("p1")).toBe("2026-09-10");
    expect(m.get("p2")).toBe("2026-10-01");
  });
  it("última vez por tipo junta manutenção e produto", () => {
    expect(ultimaPorTipo(eventos, "p1")).toEqual({ rocada: "2026-08-01", adubacao: "2026-09-10" });
  });
});

describe("tempoDesde", () => {
  it("escreve do jeito da fazenda", () => {
    expect(tempoDesde("2026-12-19", "2026-12-19")).toBe("hoje");
    expect(tempoDesde("2026-12-09", "2026-12-19")).toBe("há 10 dias");
    expect(tempoDesde("2026-06-19", "2026-12-19")).toBe("há 6 meses");
    expect(tempoDesde("2025-10-19", "2026-12-19")).toBe("há 1 ano e 2 meses");
  });
});
