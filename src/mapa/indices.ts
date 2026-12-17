/**
 * Índices espectrais calculados com as bandas do Sentinel-2 L2A
 * (refletância de superfície, já com escala e deslocamento aplicados).
 *
 * Bandas: B04 vermelho (10 m), B08 infravermelho próximo (10 m),
 * B05 borda do vermelho (20 m), B8A infravermelho estreito (20 m),
 * B11 infravermelho de onda curta (20 m).
 */

export type IndexId = "ndvi" | "ndre" | "msavi" | "reci" | "ndmi";
/** Nome do arquivo (asset) no catálogo STAC Earth Search. */
export type Band = "red" | "nir" | "rededge1" | "nir08" | "swir16";

type Rgb = [number, number, number];

export interface IndexDef {
  id: IndexId;
  /** Sigla mostrada no seletor. */
  label: string;
  /** Nome curto em português. */
  name: string;
  group: "vegetacao" | "umidade";
  /** O que o índice mostra, em linguagem de campo. */
  hint: string;
  bands: Band[];
  /** Valor do índice a partir das refletâncias. */
  calc(b: Record<Band, number>): number;
  /** Faixa mostrada na legenda contínua. */
  min: number;
  max: number;
  /** Marcas numeradas da legenda. */
  ticks: number[];
  /** Pontos da escala de cor (valor, cor). */
  stops: Array<[number, Rgb]>;
  /** Rótulos dos extremos da legenda. */
  low: string;
  high: string;
}

const hex = (h: string): Rgb => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** Cores das classes de vigor, do pior ao melhor (mesmas da legenda do NDVI). */
const VIGOR = ["#9A6B3F", "#D9B95B", "#BFD98A", "#6DAA5B", "#2F6B3E"].map(hex);
/** Umidade: de folha seca (barro) a folha com água (azul). */
const AGUA = ["#9A6B3F", "#D9B95B", "#DDE6D9", "#6FA3BF", "#2F5F86"].map(hex);

const at = (vals: number[], colors: Rgb[]): Array<[number, Rgb]> => vals.map((v, i) => [v, colors[i]]);
const nd = (a: number, b: number) => (a + b <= 0 ? NaN : (a - b) / (a + b));

export const INDICES: Record<IndexId, IndexDef> = {
  ndvi: {
    id: "ndvi",
    label: "NDVI",
    name: "Vigor",
    group: "vegetacao",
    hint: "Vigor geral da folhagem. O índice padrão.",
    bands: ["red", "nir"],
    calc: (b) => nd(b.nir, b.red),
    min: 0.1,
    max: 0.9,
    ticks: [0.3, 0.45, 0.6, 0.75],
    stops: at([0.2, 0.375, 0.525, 0.675, 0.85], VIGOR),
    low: "baixo",
    high: "alto",
  },
  ndre: {
    id: "ndre",
    label: "NDRE",
    name: "Clorofila e nitrogênio",
    group: "vegetacao",
    hint: "Clorofila e nitrogênio. Continua separando o pasto denso quando o NDVI já está no máximo.",
    bands: ["nir08", "rededge1"],
    calc: (b) => nd(b.nir08, b.rededge1),
    min: 0.05,
    max: 0.6,
    ticks: [0.2, 0.3, 0.4, 0.5],
    stops: at([0.1, 0.2, 0.3, 0.4, 0.5], VIGOR),
    low: "baixo",
    high: "alto",
  },
  msavi: {
    id: "msavi",
    label: "MSAVI",
    name: "Vigor sem o solo",
    group: "vegetacao",
    hint: "Vigor descontando o solo exposto. Melhor em pasto ralo, rebrota ou reforma.",
    bands: ["red", "nir"],
    calc: (b) => {
      const n = b.nir;
      const k = 2 * n + 1;
      const d = k * k - 8 * (n - b.red);
      return d < 0 ? NaN : (k - Math.sqrt(d)) / 2;
    },
    min: 0.05,
    max: 0.85,
    ticks: [0.2, 0.35, 0.5, 0.65],
    stops: at([0.15, 0.3, 0.45, 0.6, 0.75], VIGOR),
    low: "baixo",
    high: "alto",
  },
  reci: {
    id: "reci",
    label: "RECI",
    name: "Clorofila da folha",
    group: "vegetacao",
    hint: "Teor de clorofila na folha. Ajuda a ver onde falta nitrogênio.",
    bands: ["nir", "rededge1"],
    calc: (b) => (b.rededge1 <= 0 ? NaN : b.nir / b.rededge1 - 1),
    min: 0,
    max: 4.5,
    ticks: [1, 2, 3, 4],
    stops: at([0.5, 1.25, 2, 2.75, 3.5], VIGOR),
    low: "baixo",
    high: "alto",
  },
  ndmi: {
    id: "ndmi",
    label: "NDMI",
    name: "Umidade da folha",
    group: "umidade",
    hint: "Água nas folhas. Mostra o estresse por falta de chuva antes de o pasto secar.",
    bands: ["nir", "swir16"],
    calc: (b) => nd(b.nir, b.swir16),
    min: -0.2,
    max: 0.6,
    ticks: [0, 0.2, 0.4],
    stops: at([-0.1, 0.05, 0.2, 0.35, 0.5], AGUA),
    low: "seco",
    high: "úmido",
  },
};

export const INDEX_LIST: IndexDef[] = Object.values(INDICES);

/** Cor contínua de um valor do índice. */
export function indexRgb(def: IndexDef, v: number): Rgb {
  const s = def.stops;
  if (v <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) {
    const [b, cb] = s[i];
    if (v <= b) {
      const [a, ca] = s[i - 1];
      const t = (v - a) / (b - a);
      return [0, 1, 2].map((k) => Math.round(ca[k] + (cb[k] - ca[k]) * t)) as Rgb;
    }
  }
  return s[s.length - 1][1];
}

export function indexColor(def: IndexDef, v: number | null | undefined, semDado: string): string {
  if (v == null || Number.isNaN(v)) return semDado;
  return `rgb(${indexRgb(def, v).join(" ")})`;
}

/** Gradiente CSS da legenda, de def.min a def.max. */
export function indexGradient(def: IndexDef): string {
  const stops = def.stops.map(([v, c]) => `rgb(${c.join(" ")}) ${(((v - def.min) / (def.max - def.min)) * 100).toFixed(1)}%`);
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

export function formatIndex(v: number | null | undefined): string {
  return v == null || Number.isNaN(v) ? "—" : v.toFixed(2).replace(".", ",").replace(/^-0,00$/, "0,00");
}
