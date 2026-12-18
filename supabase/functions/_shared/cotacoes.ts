// Leitura das tabelas de cotação do boi publicadas no Notícias Agrícolas.
// Sem dependências do Deno: o mesmo código é testado pelo vitest do app.
//
// Duas tabelas:
//  - Mercado físico por praça (Scot Consultoria): "SP Barretos | 389,00 | 393,00 | 368,50"
//    (boi gordo à vista, boi gordo a prazo 30 dias, vaca gorda à vista; R$/@).
//  - Indicador do Boi Gordo Cepea/Esalq (B3), São Paulo, à vista: "17/12/2026 | 394,20 | +0,35 | ...".

export interface PracaCotacao {
  uf: string;
  praca: string;
  boi_vista: number | null;
  boi_prazo: number | null;
  vaca_vista: number | null;
  /** "@" (R$ por arroba) ou "kg" (algumas praças do Sul cotam por kg). */
  unidade: "@" | "kg";
}

export interface CotacaoPracas {
  data: string | null; // AAAA-MM-DD
  pracas: PracaCotacao[];
}

export interface CotacaoIndicador {
  data: string | null; // AAAA-MM-DD
  valor: number;
  variacao_pct: number | null;
}

const ENTIDADES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  aacute: "á", agrave: "à", acirc: "â", atilde: "ã", eacute: "é", ecirc: "ê", iacute: "í",
  oacute: "ó", ocirc: "ô", otilde: "õ", uacute: "ú", ccedil: "ç",
  Aacute: "Á", Acirc: "Â", Atilde: "Ã", Eacute: "É", Ecirc: "Ê", Iacute: "Í", Oacute: "Ó", Ocirc: "Ô", Otilde: "Õ", Uacute: "Ú", Ccedil: "Ç",
};

export function textoLimpo(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

/** Tira acentos e caixa, para comparar nomes. */
export function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** "1.234,56" → 1234.56; traço, vazio ou texto → null. */
export function numeroBR(s: string): number | null {
  const t = s.replace(/[R$\s%]/g, "").replace(/^\+/, "");
  if (!/^-?[\d.]*\d(,\d+)?$/.test(t)) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** "16/12/2026" → "2026-12-16". */
export function dataBR(s: string | undefined | null): string | null {
  const m = s?.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

interface Tabela {
  inicio: number;
  linhas: string[][];
}

export function tabelas(html: string): Tabela[] {
  const out: Tabela[] = [];
  for (const t of html.matchAll(/<table[\s\S]*?<\/table>/gi)) {
    const linhas: string[][] = [];
    for (const tr of t[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
      const cels = [...tr[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => textoLimpo(c[1]));
      if (cels.length) linhas.push(cels);
    }
    out.push({ inicio: t.index ?? 0, linhas });
  }
  return out;
}

/** A data de "Fechamento: dd/mm/aaaa" mais próxima antes da tabela (ou a primeira da página). */
function dataAntes(html: string, pos: number): string | null {
  const antes = textoLimpo(html.slice(Math.max(0, pos - 4000), pos));
  const todas = [...antes.matchAll(/(?:Fechamento|Data)\s*:?\s*(\d{2}\/\d{2}\/\d{4})/gi)];
  if (todas.length) return dataBR(todas[todas.length - 1][1]);
  const pag = textoLimpo(html).match(/Fechamento\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i);
  return dataBR(pag?.[1]);
}

const UFS = new Set("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" "));

export function lerPracas(html: string): CotacaoPracas {
  for (const t of tabelas(html)) {
    const cab = t.linhas[0]?.map(normalizar) ?? [];
    if (!cab.some((c) => c.includes("municipio") || c.includes("praca"))) continue;
    const pracas: PracaCotacao[] = [];
    for (const l of t.linhas.slice(1)) {
      const m = l[0]?.match(/^([A-Z]{2})[\s\-–/]+(.+)$/);
      if (!m || !UFS.has(m[1])) continue;
      const [boi_vista, boi_prazo, vaca_vista] = [l[1], l[2], l[3]].map((v) => (v ? numeroBR(v) : null));
      if (boi_vista === null && vaca_vista === null) continue;
      const ref = boi_vista ?? vaca_vista ?? 0;
      pracas.push({ uf: m[1], praca: m[2].trim(), boi_vista, boi_prazo, vaca_vista, unidade: ref < 60 ? "kg" : "@" });
    }
    if (pracas.length) return { data: dataAntes(html, t.inicio), pracas };
  }
  throw new Error("tabela de praças não encontrada");
}

export function lerIndicador(html: string): CotacaoIndicador {
  for (const t of tabelas(html)) {
    for (const l of t.linhas) {
      const data = dataBR(l[0]);
      const valor = l[1] ? numeroBR(l[1]) : null;
      if (data && valor !== null && valor > 50) {
        return { data, valor, variacao_pct: l[2] ? numeroBR(l[2]) : null };
      }
    }
  }
  throw new Error("indicador não encontrado");
}
