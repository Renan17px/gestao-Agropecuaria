const nf = (min: number, max: number) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: min, maximumFractionDigits: max });
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const nf0 = nf(0, 0);
const nf1 = nf(0, 1);
const nf2 = nf(0, 2);
const nf3 = nf(0, 3);

const ok = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);

export const fmtInt = (v: number | null | undefined) => (ok(v) ? nf0.format(v) : "—");
export const fmtNum = (v: number | null | undefined, casas = 1) =>
  ok(v) ? (casas === 0 ? nf0 : casas === 1 ? nf1 : casas === 2 ? nf2 : nf3).format(v) : "—";
export const fmtKg = (v: number | null | undefined, casas = 1) => (ok(v) ? `${fmtNum(v, casas)} kg` : "—");
export const fmtBRL = (v: number | null | undefined) => (ok(v) ? brl.format(v) : "—");
export const fmtPct = (v: number | null | undefined, casas = 0) => (ok(v) ? `${fmtNum(v, casas)}%` : "—");

/** Data de hoje no fuso do navegador, no formato do banco (AAAA-MM-DD). */
export function hoje(): string {
  return isoDate(new Date());
}

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Converte "AAAA-MM-DD" em Date local (sem o deslocamento de fuso do Date.parse). */
export function parseDate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: string, dias: number): string {
  const d = parseDate(s);
  d.setDate(d.getDate() + dias);
  return isoDate(d);
}

/** Dias corridos de a até b (b - a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86_400_000);
}

export function fmtData(s: string | null | undefined): string {
  if (!s) return "—";
  return parseDate(s).toLocaleDateString("pt-BR");
}

export function fmtDataCurta(s: string | null | undefined): string {
  if (!s) return "—";
  return parseDate(s).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
}

export function fmtMes(s: string): string {
  const t = parseDate(s).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** "há 3 dias", "hoje", "em 5 dias" */
export function relativo(s: string, ref = hoje()): string {
  const d = diasEntre(ref, s);
  if (d === 0) return "hoje";
  if (d === 1) return "amanhã";
  if (d === -1) return "ontem";
  return d > 0 ? `em ${d} dias` : `há ${-d} dias`;
}

/** Lê número digitado em pt-BR ("1.234,5" ou "1234.5"). Vazio vira null. */
export function parseNum(s: string | number | null | undefined): number | null {
  if (s === null || s === undefined) return null;
  if (typeof s === "number") return Number.isFinite(s) ? s : null;
  const t = s.trim();
  if (!t) return null;
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

export function idade(nascimento: string | null, ref = hoje()): string {
  if (!nascimento) return "—";
  const meses = Math.floor(diasEntre(nascimento, ref) / 30.4375);
  if (meses < 0) return "—";
  if (meses < 24) return `${meses} ${meses === 1 ? "mês" : "meses"}`;
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  return resto ? `${anos} a ${resto} m` : `${anos} anos`;
}
