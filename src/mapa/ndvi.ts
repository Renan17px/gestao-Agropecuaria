/** Escala de vigor (NDVI), do pior ao melhor. Classes fixas para a legenda bater com o mapa. */
export const NDVI_CLASSES = [
  { max: 0.3, color: "#9A6B3F", label: "Muito baixo", range: "abaixo de 0,30" },
  { max: 0.45, color: "#D9B95B", label: "Baixo", range: "0,30 a 0,45" },
  { max: 0.6, color: "#BFD98A", label: "Médio", range: "0,45 a 0,60" },
  { max: 0.75, color: "#6DAA5B", label: "Bom", range: "0,60 a 0,75" },
  { max: Infinity, color: "#2F6B3E", label: "Alto", range: "acima de 0,75" },
] as const;

/** Cor para piquete sem medida (nuvem). */
export const NDVI_SEM_DADO = "#C9CFC6";

export function ndviClass(v: number) {
  return NDVI_CLASSES.find((c) => v < c.max) ?? NDVI_CLASSES[NDVI_CLASSES.length - 1];
}

export function ndviColor(v: number | null | undefined): string {
  return v == null ? NDVI_SEM_DADO : ndviClass(v).color;
}

export function formatNdvi(v: number | null | undefined): string {
  return v == null ? "—" : v.toFixed(2).replace(".", ",");
}

/**
 * Massa de forragem estimada a partir do NDVI. Relação linear GENÉRICA
 * (não calibrada para capim, solo ou região), com faixa de ±15 %.
 * Arredonda para 100 kg.
 */
export function estimateMass(ndvi: number | null | undefined): { min: number; max: number } | null {
  if (ndvi == null) return null;
  const mid = Math.max(300, 6000 * ndvi - 900);
  const r = (n: number) => Math.round(n / 100) * 100;
  return { min: r(mid * 0.85), max: r(mid * 1.15) };
}

/** Milhar com espaço fino inseparável: "2 400". */
export function formatThousands(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, "\u202F");
}

export function formatHa(n: number): string {
  return `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ha`;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function formatSceneDate(iso: string, withYear = false): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} de ${MESES[m - 1]}${withYear ? ` de ${y}` : ""}`;
}

export function daysBetween(isoA: string, isoB: string): number {
  return Math.round((Date.parse(`${isoB}T00:00:00Z`) - Date.parse(`${isoA}T00:00:00Z`)) / 86_400_000);
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Imagem "limpa" o bastante para decidir. */
export const CLEAN_PCT = 60;

/** Massa (kg de MS por ha) no meio da faixa estimada, para um ponto. */
export function massPoint(ndvi: number): number {
  return Math.round(Math.max(300, 6000 * ndvi - 900) / 100) * 100;
}
