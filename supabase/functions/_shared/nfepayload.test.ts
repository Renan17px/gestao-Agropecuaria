import { assertEquals } from "jsr:@std/assert@1";
import { dataHoraBrasilia, montarNfe, type Configuracao } from "./nfepayload.ts";

const cfg: Configuracao = {
  ambiente: "homologacao", inscricao_estadual: "123456789", crt: 3, serie: 1, natureza_operacao: "Venda de produção do estabelecimento",
  cfop_interna: "5101", cfop_interestadual: "6101", ncm: "01022990", cst_icms_interna: "41", aliquota_icms_interna: 0,
  cst_icms_interestadual: "00", aliquota_icms_interestadual: 12, cst_pis_cofins: "08", info_complementar: null,
};
const dest = { nome: "Frigorífico X", documento: "11222333000181", contribuinte: "1" as const, ie: "999", logradouro: "Rod. BR 163", numero: "km 10", bairro: "Zona Rural", codigo_municipio: "5002704", cidade: "Campo Grande", uf: "MS" };

Deno.test("venda dentro do estado: CFOP 5101, ICMS 41, sem imposto", () => {
  const { infNFe, totais } = montarNfe(cfg, { cpf: "52998224725", uf: "MS", codigo_municipio: "5002704" }, {
    numero: 7, data: new Date("2026-12-17T15:00:00Z"), destinatario: dest, frete: 1, pagamento: "18",
    itens: [{ descricao: "Bovinos machos para abate", cabecas: 30, valor: 105000, peso_kg: 15000 }],
    gta: { numero: "123456", serie: "A", uf: "MS" },
  }) as any;
  assertEquals(infNFe.ide.idDest, 1);
  assertEquals(infNFe.ide.cUF, 50);
  assertEquals(infNFe.det[0].prod.CFOP, "5101");
  assertEquals(infNFe.det[0].prod.vUnCom, 3500);
  assertEquals(infNFe.det[0].imposto.ICMS, { ICMS40: { orig: 0, CST: "41" } });
  assertEquals(infNFe.total.ICMSTot.vNF, 105000);
  assertEquals(infNFe.total.ICMSTot.vICMS, 0);
  assertEquals(infNFe.dest.xNome, "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL");
  assertEquals(infNFe.dest.IE, "999");
  assertEquals(infNFe.agropecuario.guiaTransito.nGuia, "123456");
  assertEquals(infNFe.transp.vol[0].qVol, 30);
  assertEquals(totais, { valor: 105000, cabecas: 30, peso_kg: 15000 });
});

Deno.test("venda para outro estado: CFOP 6101 e ICMS 12%", () => {
  const { infNFe } = montarNfe({ ...cfg, ambiente: "producao" }, { cpf: "52998224725", uf: "MT", codigo_municipio: "5103403" }, {
    numero: 8, data: new Date(), destinatario: dest, frete: 0, pagamento: "90",
    itens: [{ descricao: "Bezerros", cabecas: 3, valor: 10000 }],
  }) as any;
  assertEquals(infNFe.ide.idDest, 2);
  assertEquals(infNFe.det[0].prod.CFOP, "6101");
  assertEquals(infNFe.det[0].imposto.ICMS.ICMS00.vICMS, 1200);
  assertEquals(infNFe.total.ICMSTot.vBC, 10000);
  assertEquals(infNFe.dest.xNome, "Frigorífico X");
  assertEquals(infNFe.pag.detPag[0], { tPag: "90", vPag: 0 });
  assertEquals(infNFe.det[0].prod.vUnCom, 3333.3333333333);
});

Deno.test("hora de Brasília", () => {
  assertEquals(dataHoraBrasilia(new Date("2026-12-17T15:00:00Z")), "2026-12-17T12:00:00-03:00");
});
