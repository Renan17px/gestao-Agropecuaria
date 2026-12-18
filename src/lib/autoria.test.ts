import { describe, expect, it } from "vitest";
import { linhasQuemFez, nomeAutor } from "./autoria";

const ANA = "00000000-0000-0000-0000-0000000000a1";
const BRUNO = "00000000-0000-0000-0000-0000000000b1";
const SAIU = "00000000-0000-0000-0000-0000000000c1";
const SEM_NOME = "00000000-0000-0000-0000-0000000000d1";
const nomes = new Map<string, string | null>([
  [ANA, "Ana Souza"],
  [BRUNO, "Bruno Lima"],
  [SEM_NOME, null],
]);
const agora = new Date(2026, 11, 18, 17, 0);

describe("nomeAutor", () => {
  it("usa 'você' para quem está logado", () => {
    expect(nomeAutor(ANA, nomes, ANA)).toBe("você");
  });
  it("usa o nome da equipe", () => {
    expect(nomeAutor(BRUNO, nomes, ANA)).toBe("Bruno Lima");
  });
  it("avisa quando a pessoa saiu da equipe ou não tem nome", () => {
    expect(nomeAutor(SAIU, nomes, ANA)).toBe("ex-membro da equipe");
    expect(nomeAutor(SEM_NOME, nomes, ANA)).toBe("membro sem nome");
  });
});

describe("linhasQuemFez", () => {
  it("só quem lançou", () => {
    expect(linhasQuemFez({ created_by: BRUNO }, nomes, ANA, agora)).toEqual({ lancou: "por Bruno Lima", editou: null });
  });
  it("lançou e editou, com data e hora sem o ano quando é deste ano", () => {
    const iso = new Date(2026, 11, 18, 14, 30).toISOString();
    const r = linhasQuemFez({ created_by: BRUNO, editado_por: ANA, editado_em: iso }, nomes, ANA, agora);
    expect(r.lancou).toBe("por Bruno Lima");
    expect(r.editou).toBe("editado por você · 18/12 14:30");
  });
  it("mostra o ano quando a edição é de outro ano", () => {
    const iso = new Date(2025, 0, 5, 8, 0).toISOString();
    expect(linhasQuemFez({ editado_por: BRUNO, editado_em: iso }, nomes, ANA, agora).editou).toBe("editado por Bruno Lima · 05/01/25 08:00");
  });
  it("registro sem autor não mostra nada", () => {
    expect(linhasQuemFez({}, nomes, ANA, agora)).toEqual({ lancou: null, editou: null });
  });
});
