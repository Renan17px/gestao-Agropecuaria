// Monta o pedido de emissão da NF-e (leiaute 4.00 em JSON, como a Nuvem Fiscal
// recebe) para venda de gado pelo produtor rural pessoa física.

export const UF_IBGE: Record<string, number> = {
  RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28,
  BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53,
};

export interface Configuracao {
  ambiente: "homologacao" | "producao";
  inscricao_estadual: string | null;
  crt: number;
  serie: number;
  natureza_operacao: string;
  cfop_interna: string;
  cfop_interestadual: string;
  ncm: string;
  cst_icms_interna: string;
  aliquota_icms_interna: number;
  cst_icms_interestadual: string;
  aliquota_icms_interestadual: number;
  cst_pis_cofins: string;
  info_complementar: string | null;
}

export interface Emitente {
  cpf: string;
  uf: string;
  codigo_municipio: string;
}

export interface Destinatario {
  nome: string;
  documento: string; // CPF ou CNPJ, só dígitos
  ie?: string | null;
  contribuinte: "1" | "2" | "9"; // 1 contribuinte, 2 isento, 9 não contribuinte
  email?: string | null;
  logradouro: string;
  numero: string;
  complemento?: string | null;
  bairro: string;
  codigo_municipio: string;
  cidade: string;
  uf: string;
  cep?: string | null;
}

export interface Item {
  descricao: string;
  cabecas: number;
  valor: number; // valor total do item em R$
  peso_kg?: number | null;
}

export interface Venda {
  numero: number;
  data: Date;
  destinatario: Destinatario;
  itens: Item[];
  frete: 0 | 1 | 2 | 9;
  pagamento: "17" | "18" | "15" | "99" | "90";
  gta?: { numero: string; serie?: string | null; uf?: string | null } | null;
  observacao?: string | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Data e hora no fuso de Brasília (sem horário de verão desde 2019). */
export function dataHoraBrasilia(d: Date): string {
  const local = new Date(d.getTime() - 3 * 3600_000);
  return local.toISOString().slice(0, 19) + "-03:00";
}

function icms(cst: string, aliquota: number, vProd: number) {
  if (cst === "00") {
    const vICMS = r2((vProd * aliquota) / 100);
    return { grupo: { ICMS00: { orig: 0, CST: "00", modBC: 3, vBC: vProd, pICMS: aliquota, vICMS } }, vBC: vProd, vICMS };
  }
  if (cst === "51") return { grupo: { ICMS51: { orig: 0, CST: "51" } }, vBC: 0, vICMS: 0 };
  if (cst === "90") return { grupo: { ICMS90: { orig: 0, CST: "90" } }, vBC: 0, vICMS: 0 };
  if (["40", "41", "50"].includes(cst)) return { grupo: { ICMS40: { orig: 0, CST: cst } }, vBC: 0, vICMS: 0 };
  // Simples Nacional (CSOSN)
  if (["102", "103", "300", "400"].includes(cst)) return { grupo: { ICMSSN102: { orig: 0, CSOSN: cst } }, vBC: 0, vICMS: 0 };
  throw new Error(`CST de ICMS ${cst} não suportado.`);
}

export function montarNfe(cfg: Configuracao, emit: Emitente, v: Venda) {
  const d = v.destinatario;
  const interna = d.uf.toUpperCase() === emit.uf.toUpperCase();
  const cfop = interna ? cfg.cfop_interna : cfg.cfop_interestadual;
  const cst = interna ? cfg.cst_icms_interna : cfg.cst_icms_interestadual;
  const aliq = Number(interna ? cfg.aliquota_icms_interna : cfg.aliquota_icms_interestadual);
  const homolog = cfg.ambiente === "homologacao";

  let tBC = 0, tICMS = 0, tProd = 0, tCab = 0, tPeso = 0;
  const det = v.itens.map((it, i) => {
    const vProd = r2(it.valor);
    const ic = icms(cst, aliq, vProd);
    tBC += ic.vBC; tICMS += ic.vICMS; tProd += vProd; tCab += it.cabecas; tPeso += it.peso_kg ?? 0;
    const vUn = Number((vProd / it.cabecas).toFixed(10));
    return {
      nItem: i + 1,
      prod: {
        cProd: `BOV${i + 1}`,
        cEAN: "SEM GTIN",
        xProd: it.descricao.slice(0, 120),
        NCM: cfg.ncm,
        CFOP: cfop,
        uCom: "CB",
        qCom: it.cabecas,
        vUnCom: vUn,
        vProd,
        cEANTrib: "SEM GTIN",
        uTrib: "CB",
        qTrib: it.cabecas,
        vUnTrib: vUn,
        indTot: 1,
      },
      imposto: {
        ICMS: ic.grupo,
        PIS: { PISNT: { CST: cfg.cst_pis_cofins } },
        COFINS: { COFINSNT: { CST: cfg.cst_pis_cofins } },
      },
      ...(it.peso_kg ? { infAdProd: `Peso vivo ${it.peso_kg.toLocaleString("pt-BR")} kg (${(it.peso_kg / 30).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} @ a 30 kg)` } : {}),
    };
  });
  tProd = r2(tProd); tICMS = r2(tICMS); tBC = r2(tBC);

  const doc = d.documento.replace(/\D/g, "");
  const infCpl = [
    v.gta ? `GTA ${v.gta.serie ? v.gta.serie + "-" : ""}${v.gta.numero}${v.gta.uf ? "/" + v.gta.uf : ""}` : null,
    cfg.info_complementar,
    v.observacao,
  ].filter(Boolean).join(". ");

  const infNFe: Record<string, unknown> = {
    versao: "4.00",
    ide: {
      cUF: UF_IBGE[emit.uf.toUpperCase()],
      natOp: cfg.natureza_operacao.slice(0, 60),
      mod: 55,
      serie: cfg.serie,
      nNF: v.numero,
      dhEmi: dataHoraBrasilia(v.data),
      dhSaiEnt: dataHoraBrasilia(v.data),
      tpNF: 1,
      idDest: interna ? 1 : 2,
      cMunFG: emit.codigo_municipio,
      tpImp: 1,
      tpEmis: 1,
      finNFe: 1,
      indFinal: d.contribuinte === "9" ? 1 : 0,
      indPres: 1,
      procEmi: 0,
      verProc: "KN3 Agropecuaria 1.0",
    },
    emit: {
      CPF: emit.cpf,
      ...(cfg.inscricao_estadual ? { IE: cfg.inscricao_estadual.replace(/\D/g, "") } : {}),
      CRT: cfg.crt,
    },
    dest: {
      ...(doc.length === 14 ? { CNPJ: doc } : { CPF: doc }),
      xNome: homolog ? "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL" : d.nome.slice(0, 60),
      enderDest: {
        xLgr: d.logradouro,
        nro: d.numero || "S/N",
        ...(d.complemento ? { xCpl: d.complemento } : {}),
        xBairro: d.bairro,
        cMun: d.codigo_municipio,
        xMun: d.cidade,
        UF: d.uf.toUpperCase(),
        ...(d.cep ? { CEP: d.cep.replace(/\D/g, "") } : {}),
        cPais: "1058",
        xPais: "Brasil",
      },
      indIEDest: Number(d.contribuinte),
      ...(d.contribuinte === "1" && d.ie ? { IE: d.ie.replace(/\D/g, "") } : {}),
      ...(d.email ? { email: d.email } : {}),
    },
    det,
    total: {
      ICMSTot: {
        vBC: tBC, vICMS: tICMS, vICMSDeson: 0, vFCP: 0, vBCST: 0, vST: 0, vFCPST: 0, vFCPSTRet: 0,
        vProd: tProd, vFrete: 0, vSeg: 0, vDesc: 0, vII: 0, vIPI: 0, vIPIDevol: 0, vPIS: 0, vCOFINS: 0, vOutro: 0, vNF: tProd,
      },
    },
    transp: {
      modFrete: v.frete,
      vol: [{ qVol: tCab, esp: "CABECAS", ...(tPeso ? { pesoL: r2(tPeso), pesoB: r2(tPeso) } : {}) }],
    },
    pag: {
      detPag: [v.pagamento === "90"
        ? { tPag: "90", vPag: 0 }
        : { tPag: v.pagamento, vPag: tProd, ...(v.pagamento === "99" ? { xPag: "A combinar" } : {}) }],
    },
    ...(infCpl ? { infAdic: { infCpl: infCpl.slice(0, 5000) } } : {}),
    ...(v.gta ? { agropecuario: { guiaTransito: { tpGuia: 1, nGuia: v.gta.numero, ...(v.gta.serie ? { serieGuia: v.gta.serie } : {}), ...(v.gta.uf ? { UFGuia: v.gta.uf } : {}) } } } : {}),
  };

  return { infNFe, ambiente: cfg.ambiente, totais: { valor: tProd, cabecas: tCab, peso_kg: tPeso || null } };
}
