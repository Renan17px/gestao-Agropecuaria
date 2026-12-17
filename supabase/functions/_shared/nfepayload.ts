// Monta o pedido de emissão da NF-e no formato da Notaas (POST /api/v1/nfe/emitir)
// para venda de gado pelo produtor rural pessoa física (CPF, CRT 3, série 920 a 969).
// O emitente (CPF, IE, endereço, certificado) vem do projeto do titular na Notaas;
// o número da nota a Notaas dá sozinha.

export const UF_IBGE: Record<string, number> = {
  RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28,
  BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53,
};

/** CSTs de ICMS aceitos para quem está no Regime Normal (produtor rural com CPF). */
export const CSTS_ICMS = ["00", "40", "41", "50", "51", "90"];

export interface Configuracao {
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
  uf: string;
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
  data: Date;
  destinatario: Destinatario;
  itens: Item[];
  frete: 0 | 1 | 2 | 9;
  pagamento: "17" | "18" | "15" | "99" | "90";
  gta?: { numero: string; serie?: string | null; uf?: string | null } | null;
  observacao?: string | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number, casas = 2) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas });

/** Data e hora no fuso de Brasília (sem horário de verão desde 2019). */
export function dataHoraBrasilia(d: Date): string {
  const local = new Date(d.getTime() - 3 * 3600_000);
  return local.toISOString().slice(0, 19) + "-03:00";
}

export function montarNfe(cfg: Configuracao, emit: Emitente, v: Venda) {
  const d = v.destinatario;
  const interna = d.uf.toUpperCase() === emit.uf.toUpperCase();
  const cfop = interna ? cfg.cfop_interna : cfg.cfop_interestadual;
  const cst = interna ? cfg.cst_icms_interna : cfg.cst_icms_interestadual;
  if (!CSTS_ICMS.includes(cst)) throw new Error(`CST de ICMS ${cst} não serve para produtor rural (Regime Normal).`);
  const aliq = cst === "00" ? Number(interna ? cfg.aliquota_icms_interna : cfg.aliquota_icms_interestadual) : 0;

  let tProd = 0, tCab = 0, tPeso = 0;
  const items = v.itens.map((it, i) => {
    const valorTotal = r2(it.valor);
    tProd += valorTotal; tCab += it.cabecas; tPeso += it.peso_kg ?? 0;
    return {
      codigo: `BOV${i + 1}`,
      descricao: it.descricao.slice(0, 120),
      ncm: cfg.ncm,
      cfop,
      unidade: "CB",
      quantidade: it.cabecas,
      valorUnitario: Number((valorTotal / it.cabecas).toFixed(10)),
      valorTotal,
      origem: 0,
      cst,
      ...(cst === "00" ? { aliquotaIcms: aliq } : {}),
      cstPis: cfg.cst_pis_cofins,
      cstCofins: cfg.cst_pis_cofins,
    };
  });
  tProd = r2(tProd);

  const doc = d.documento.replace(/\D/g, "");
  const ufGuia = (v.gta?.uf || emit.uf).toUpperCase();
  const pesoTxt = tPeso ? `Peso vivo total ${fmt(tPeso)} kg (${fmt(tPeso / 30)} @ a 30 kg)` : null;
  const infCpl = [
    `${tCab} cabeça${tCab === 1 ? "" : "s"}`,
    pesoTxt,
    v.gta ? `GTA ${v.gta.serie ? v.gta.serie + "-" : ""}${v.gta.numero}/${ufGuia}` : null,
    cfg.info_complementar,
    v.observacao,
  ].filter(Boolean).join(". ");

  const body: Record<string, unknown> = {
    modelo: 55,
    serie: cfg.serie,
    naturezaOperacao: cfg.natureza_operacao.slice(0, 60),
    dataEmissao: dataHoraBrasilia(v.data),
    dataSaida: dataHoraBrasilia(v.data),
    finalidade: 1,
    destinoOperacao: interna ? 1 : 2,
    consumidorFinal: d.contribuinte === "9" ? 1 : 0,
    presencaComprador: 1,
    dest: {
      ...(doc.length === 14 ? { cnpj: doc } : { cpf: doc }),
      nome: d.nome.slice(0, 60),
      indicadorIE: Number(d.contribuinte),
      ...(d.contribuinte === "1" && d.ie ? { ie: d.ie.replace(/\D/g, "") } : {}),
      ...(d.email ? { email: d.email } : {}),
      endereco: {
        logradouro: d.logradouro,
        numero: d.numero || "S/N",
        ...(d.complemento ? { complemento: d.complemento } : {}),
        bairro: d.bairro,
        codigoMunicipio: d.codigo_municipio,
        cidade: d.cidade,
        uf: d.uf.toUpperCase(),
        ...(d.cep ? { cep: d.cep.replace(/\D/g, "") } : {}),
      },
    },
    items,
    pagamentos: [v.pagamento === "90" ? { tipoPagamento: "90", valor: 0 } : { tipoPagamento: v.pagamento, valor: tProd }],
    transporte: { modalidadeFrete: v.frete },
    ...(infCpl ? { infCpl: infCpl.slice(0, 5000) } : {}),
    ...(v.gta
      ? { agropecuario: { guiaTransito: { tpGuia: 1, UFGuia: ufGuia, nGuia: v.gta.numero, ...(v.gta.serie ? { serieGuia: v.gta.serie } : {}) } } }
      : {}),
  };

  return { body, totais: { valor: tProd, cabecas: tCab, peso_kg: tPeso || null } };
}
