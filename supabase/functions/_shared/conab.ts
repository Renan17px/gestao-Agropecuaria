// Preço do boi gordo da Conab (pesquisa semanal de preços recebidos pelo produtor, por UF).
// Arquivo público: https://portaldeinformacoes.conab.gov.br/downloads/arquivos/PrecosSemanalUF.txt
// Colunas: produto;classificao_produto;id_produto;uf;regiao;ano;mes;data_inicial_final_semana;semana;
//          dsc_nivel_comercializacao;valor_produto_kg
// O valor do boi gordo vem em R$/kg de carcaça; 1 @ = 15 kg de carcaça (= 30 kg vivos a 50%).
// Sem dependências do Deno: o mesmo código é testado pelo vitest do app.

export const URL_CONAB_UF = "https://portaldeinformacoes.conab.gov.br/downloads/arquivos/PrecosSemanalUF.txt";
export const KG_CARCACA_POR_ARROBA = 15;

export interface SemanaUF {
  uf: string;
  semana_inicio: string; // AAAA-MM-DD
  semana_fim: string;
  valor_kg: number;
}

const dataBR = (s: string) => {
  const m = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

/** Lê uma linha do arquivo; devolve só as do boi gordo, preço recebido pelo produtor. */
export function lerLinhaBoi(linha: string): SemanaUF | null {
  if (!linha.startsWith("BOI ")) return null;
  const c = linha.split(";").map((x) => x.trim());
  if (c.length < 11 || c[0] !== "BOI" || c[1] !== "GORDO") return null;
  if (!/RECEBIDO/i.test(c[9])) return null;
  const [ini, fim] = c[7].split(/\s+-\s+/).map((x) => dataBR(x.trim()));
  const valor = Number(c[10].replace(/\./g, "").replace(",", "."));
  if (!ini || !fim || !/^[A-Z]{2}$/.test(c[3]) || !(valor > 0)) return null;
  return { uf: c[3], semana_inicio: ini, semana_fim: fim, valor_kg: valor };
}

export function lerArquivoBoi(texto: string): SemanaUF[] {
  const out: SemanaUF[] = [];
  for (const l of texto.split(/\r?\n/)) {
    const r = lerLinhaBoi(l);
    if (r) out.push(r);
  }
  return out;
}

/** Distância em km entre dois pontos (fórmula de haversine). */
export function distanciaKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Tira acentos e caixa, para achar o município pelo nome. */
export function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
