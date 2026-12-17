// Leitura simples dos campos que o app mostra, a partir do XML da NF-e (procNFe).
function bloco(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${tag}[\\s>][\\s\\S]*?</(?:\\w+:)?${tag}>`));
  return m ? m[0] : "";
}

function campo(xml: string, tag: string): string | null {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${tag}>([^<]*)</(?:\\w+:)?${tag}>`));
  return m ? decode(m[1].trim()) : null;
}

function decode(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

export interface NfeResumo {
  numero: string | null;
  serie: string | null;
  natureza_operacao: string | null;
  data_emissao: string | null;
  tipo_nfe: number | null;
  emitente_cpf_cnpj: string | null;
  emitente_nome: string | null;
  emitente_ie: string | null;
  valor: number | null;
}

export function lerNfe(xml: string): NfeResumo {
  const ide = bloco(xml, "ide");
  const emit = bloco(xml, "emit");
  const tot = bloco(xml, "ICMSTot");
  const tp = campo(ide, "tpNF");
  const v = campo(tot, "vNF");
  return {
    numero: campo(ide, "nNF"),
    serie: campo(ide, "serie"),
    natureza_operacao: campo(ide, "natOp"),
    data_emissao: campo(ide, "dhEmi") ?? campo(ide, "dEmi"),
    tipo_nfe: tp === null ? null : Number(tp),
    emitente_cpf_cnpj: campo(emit, "CNPJ") ?? campo(emit, "CPF"),
    emitente_nome: campo(emit, "xNome"),
    emitente_ie: campo(emit, "IE"),
    valor: v === null ? null : Number(v),
  };
}

/** compra: o titular recebeu; venda: nota de entrada emitida pelo comprador; emitida: o titular emitiu. */
export function direcao(cpfTitular: string, emitente: string | null | undefined, tipoNfe: number | null | undefined): "compra" | "venda" | "emitida" {
  if (emitente && emitente.replace(/\D/g, "") === cpfTitular) return "emitida";
  return tipoNfe === 0 ? "venda" : "compra";
}
