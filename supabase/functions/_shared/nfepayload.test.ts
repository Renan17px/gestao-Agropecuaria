import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { type Configuracao, dataHoraBrasilia, montarNfe } from "./nfepayload.ts";
import { lerStatus } from "./notaas.ts";

const cfg: Configuracao = {
  serie: 920, natureza_operacao: "Venda de produção do estabelecimento",
  cfop_interna: "5101", cfop_interestadual: "6101", ncm: "01022990", cst_icms_interna: "41", aliquota_icms_interna: 0,
  cst_icms_interestadual: "00", aliquota_icms_interestadual: 12, cst_pis_cofins: "08", info_complementar: null,
};
const dest = { nome: "Frigorífico X", documento: "11222333000181", contribuinte: "1" as const, ie: "999", logradouro: "Rod. BR 163", numero: "km 10", bairro: "Zona Rural", codigo_municipio: "5002704", cidade: "Campo Grande", uf: "MS" };

Deno.test("venda dentro do estado: CFOP 5101, ICMS 41, GTA", () => {
  const { body, totais } = montarNfe(cfg, { uf: "MS" }, {
    data: new Date("2026-12-17T15:00:00Z"), destinatario: dest, frete: 1, pagamento: "18",
    itens: [{ descricao: "Bovinos machos para abate", cabecas: 30, valor: 105000, peso_kg: 15000 }],
    gta: { numero: "123456", serie: "A", uf: "" },
  }) as any;
  assertEquals(body.modelo, 55);
  assertEquals(body.serie, 920);
  assertEquals(body.destinoOperacao, 1);
  assertEquals(body.items[0].cfop, "5101");
  assertEquals(body.items[0].cst, "41");
  assertEquals(body.items[0].aliquotaIcms, undefined);
  assertEquals(body.items[0].valorUnitario, 3500);
  assertEquals(body.dest.cnpj, "11222333000181");
  assertEquals(body.dest.ie, "999");
  assertEquals(body.dest.endereco.codigoMunicipio, "5002704");
  assertEquals(body.agropecuario, { guiaTransito: { tpGuia: 1, UFGuia: "MS", nGuia: "123456", serieGuia: "A" } });
  assertEquals(body.pagamentos, [{ tipoPagamento: "18", valor: 105000 }]);
  assertEquals(body.infCpl, "30 cabeças. Peso vivo total 15.000 kg (500 @ a 30 kg). GTA A-123456/MS");
  assertEquals(body.dataEmissao, "2026-12-17T12:00:00-03:00");
  assertEquals(totais, { valor: 105000, cabecas: 30, peso_kg: 15000 });
});

Deno.test("venda para outro estado: CFOP 6101 e ICMS 12%", () => {
  const { body } = montarNfe(cfg, { uf: "MT" }, {
    data: new Date(), destinatario: { ...dest, contribuinte: "9", documento: "52998224725" }, frete: 0, pagamento: "90",
    itens: [{ descricao: "Bezerros", cabecas: 3, valor: 10000 }],
  }) as any;
  assertEquals(body.destinoOperacao, 2);
  assertEquals(body.consumidorFinal, 1);
  assertEquals(body.items[0].cfop, "6101");
  assertEquals(body.items[0].aliquotaIcms, 12);
  assertEquals(body.dest.cpf, "52998224725");
  assertEquals(body.dest.ie, undefined);
  assertEquals(body.pagamentos, [{ tipoPagamento: "90", valor: 0 }]);
  assertEquals(body.items[0].valorUnitario, 3333.3333333333);
  assertEquals(body.agropecuario, undefined);
});

Deno.test("CSOSN do Simples não serve para produtor rural", () => {
  assertThrows(() => montarNfe({ ...cfg, cst_icms_interna: "102" }, { uf: "MS" }, {
    data: new Date(), destinatario: dest, frete: 1, pagamento: "18", itens: [{ descricao: "Boi", cabecas: 1, valor: 1 }],
  }));
});

Deno.test("hora de Brasília", () => {
  assertEquals(dataHoraBrasilia(new Date("2026-12-17T15:00:00Z")), "2026-12-17T12:00:00-03:00");
});

Deno.test("status da Notaas", () => {
  const ok = lerStatus({ status: "issued", chaveAcesso: "5".repeat(44), numero: 12, serie: 920, protocolo: "150260000000001", danfeUrl: "https://x/danfe" });
  assertEquals([ok.status, ok.numero, ok.serie, ok.chave?.length, ok.danfeUrl], ["autorizado", 12, 920, 44, "https://x/danfe"]);
  assertEquals(lerStatus({ status: "processing" }).status, "pendente");
  assertEquals(lerStatus({ status: "cancelled" }).status, "cancelado");
  const rej = lerStatus({ status: "error", errorCode: "539", errorMessage: "Duplicidade de NF-e" });
  assertEquals([rej.status, rej.mensagem], ["rejeitado", "539 - Duplicidade de NF-e"]);
  assertEquals(lerStatus({ data: { status: "issued" } }).status, "autorizado");
});
