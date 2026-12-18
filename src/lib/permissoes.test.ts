import { describe, expect, it } from "vitest";
import { nivelArea, pode, permissoesEfetivas } from "./permissoes";

describe("permissões por área (igual a public.nivel_permissao)", () => {
  it("dono vê e mexe em tudo, mesmo com permissões gravadas", () => {
    expect(nivelArea("dono", { financeiro: "nenhum" }, "financeiro")).toBe("editar");
  });
  it("sem escolha: vaqueiro como hoje (tudo menos financeiro e notas)", () => {
    expect(nivelArea("vaqueiro", null, "manejo")).toBe("editar");
    expect(nivelArea("vaqueiro", null, "financeiro")).toBe("nenhum");
    expect(nivelArea("vaqueiro", null, "notas_fiscais")).toBe("nenhum");
    expect(nivelArea("vaqueiro", null, "frete")).toBe("nenhum");
    expect(nivelArea("gerente", null, "financeiro")).toBe("editar");
    expect(nivelArea("gerente", null, "frete")).toBe("editar");
  });
  it("respeita o que o dono escolheu", () => {
    const p = { manejo: "ver", financeiro: "ver" } as const;
    expect(pode("vaqueiro", p, "manejo", "ver")).toBe(true);
    expect(pode("vaqueiro", p, "manejo", "editar")).toBe(false);
    expect(pode("vaqueiro", p, "financeiro", "ver")).toBe(true);
    expect(pode("vaqueiro", p, "rebanho", "editar")).toBe(true);
  });
  it("vaqueiro nunca recebe notas fiscais; gerente pode perder", () => {
    expect(nivelArea("vaqueiro", { notas_fiscais: "editar" }, "notas_fiscais")).toBe("nenhum");
    expect(nivelArea("gerente", { notas_fiscais: "nenhum" }, "notas_fiscais")).toBe("nenhum");
  });
  it("efetivas cobre todas as áreas", () => {
    expect(Object.keys(permissoesEfetivas("vaqueiro", null))).toHaveLength(12);
  });
});
