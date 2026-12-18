import { describe, expect, it } from "vitest";
import { distanciaKm, lerArquivoBoi, lerLinhaBoi } from "../../supabase/functions/_shared/conab";

const ARQ = [
  "produto;classificao_produto;id_produto;uf;regiao;ano;mes;data_inicial_final_semana;semana;dsc_nivel_comercializacao;valor_produto_kg",
  "00-18-18                 ;NÃO INFORMADO       ;10224;MT        ;CENTRO-OESTE             ;2026;3;16-03-2026 - 20-03-2026  ;3;PREÇO PAGO PELO PROD;2,41",
  "BOI                      ;GORDO               ;4193;SP        ;SUDESTE                  ;2026;12;07-12-2026 - 11-12-2026  ;2;PREÇO RECEBIDO P/ PR;26,07",
  "BOI                      ;GORDO               ;4193;MS        ;CENTRO-OESTE             ;2026;12;30-11-2026 - 04-12-2026  ;1;PREÇO RECEBIDO P/ PR;25,7",
  "BOI                      ;MAGRO               ;4194;MS        ;CENTRO-OESTE             ;2026;12;30-11-2026 - 04-12-2026  ;1;PREÇO RECEBIDO P/ PR;20,1",
].join("\r\n");

describe("arquivo semanal da Conab", () => {
  it("pega só o boi gordo, preço recebido pelo produtor", () => {
    expect(lerArquivoBoi(ARQ)).toEqual([
      { uf: "SP", semana_inicio: "2026-12-07", semana_fim: "2026-12-11", valor_kg: 26.07 },
      { uf: "MS", semana_inicio: "2026-11-30", semana_fim: "2026-12-04", valor_kg: 25.7 },
    ]);
  });
  it("ignora linhas quebradas", () => {
    expect(lerLinhaBoi("BOI ;GORDO;4193;SP")).toBeNull();
    expect(lerLinhaBoi("")).toBeNull();
  });
  it("distância entre Campo Grande e Cuiabá ≈ 560 km", () => {
    const d = distanciaKm({ lat: -20.46, lon: -54.62 }, { lat: -15.6, lon: -56.1 });
    expect(d).toBeGreaterThan(540);
    expect(d).toBeLessThan(580);
  });
});
