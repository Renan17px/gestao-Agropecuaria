import { describe, expect, it } from "vitest";
import { lerIndicador, lerPracas, numeroBR } from "../../supabase/functions/_shared/cotacoes";
import { escolherPraca } from "./cotacao";

const PRACAS_HTML = `
<div class="cotacao"><div class="info"><div class="fechamento">Fechamento: 16/12/2026</div></div>
<div class="table-content"><table class="cot-fisicas">
<thead><tr><th>Munic&iacute;pio</th><th>Boi Gordo - (R$/@ - &agrave; vista)</th><th>Boi Gordo - (R$/@ - prazo 30 dias)</th><th>Vaca Gorda (R$/@ - &agrave; vista)</th></tr></thead>
<tbody>
<tr><td>SP Barretos</td><td>389,00</td><td>393,00</td><td>368,50</td></tr>
<tr><td>MG B.Horizonte</td><td>385,00</td><td>389,00</td><td>366,50</td></tr>
<tr><td>MS C. Grande</td><td>385,00</td><td>389,00</td><td>364,50</td></tr>
<tr><td>MS Dourados</td><td>384,00</td><td>388,00</td><td>364,50</td></tr>
<tr><td>RS Oeste</td><td>13,20</td><td>13,40</td><td>12,10</td></tr>
<tr><td>MT Cuiab&aacute;</td><td>-</td><td>-</td><td>350,00</td></tr>
</tbody></table></div></div>`;

const INDICADOR_HTML = `
<table class="cot-fisicas"><thead><tr><th>Data</th><th>Valor R$</th><th>Varia&ccedil;&atilde;o (%)</th><th>Valor US$</th></tr></thead>
<tbody><tr><td>17/12/2026</td><td>394,20</td><td>+0,35</td><td>71,10</td></tr>
<tr><td>16/12/2026</td><td>392,85</td><td>-0,10</td><td>70,90</td></tr></tbody></table>`;

describe("leitura das cotações", () => {
  it("lê praças, UF, data e unidade", () => {
    const r = lerPracas(PRACAS_HTML);
    expect(r.data).toBe("2026-12-16");
    expect(r.pracas).toHaveLength(6);
    expect(r.pracas[0]).toEqual({ uf: "SP", praca: "Barretos", boi_vista: 389, boi_prazo: 393, vaca_vista: 368.5, unidade: "@" });
    expect(r.pracas.find((p) => p.uf === "RS")?.unidade).toBe("kg");
    expect(r.pracas.find((p) => p.uf === "MT")).toMatchObject({ praca: "Cuiabá", boi_vista: null, vaca_vista: 350 });
  });

  it("lê o indicador mais recente", () => {
    expect(lerIndicador(INDICADOR_HTML)).toEqual({ data: "2026-12-17", valor: 394.2, variacao_pct: 0.35 });
  });

  it("falha claro quando a página muda", () => {
    expect(() => lerPracas("<html>nada</html>")).toThrow();
    expect(() => lerIndicador("<table><tr><td>x</td></tr></table>")).toThrow();
  });

  it("números em pt-BR", () => {
    expect(numeroBR("1.234,56")).toBe(1234.56);
    expect(numeroBR("-0,10")).toBe(-0.1);
    expect(numeroBR("-")).toBeNull();
  });
});

describe("praça da fazenda", () => {
  const { pracas } = lerPracas(PRACAS_HTML);
  it("casa pela cidade, mesmo abreviada", () => {
    expect(escolherPraca(pracas, "Campo Grande", "MS")?.praca).toBe("C. Grande");
    expect(escolherPraca(pracas, "Belo Horizonte", "mg")?.praca).toBe("B.Horizonte");
  });
  it("sem a cidade, fica com a primeira do estado", () => {
    expect(escolherPraca(pracas, "Bonito", "MS")?.praca).toBe("C. Grande");
  });
  it("a escolha salva vence", () => {
    expect(escolherPraca(pracas, "Campo Grande", "MS", "MS Dourados")?.praca).toBe("Dourados");
  });
  it("sem estado conhecido, nenhuma", () => {
    expect(escolherPraca(pracas, null, null)).toBeNull();
    expect(escolherPraca(pracas, "Palmas", "TO")).toBeNull();
  });
});
