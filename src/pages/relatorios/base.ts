// Dados e contas compartilhados pelos relatórios.
import { useMemo } from "react";
import { supabase } from "@/lib/supabase";
import { useFarmQuery, type Animal, type HealthEvent, type Movement, type ReproEvent, type Transaction, type Weighing } from "@/lib/db";
import { diasEntre, hoje, parseDate } from "@/lib/format";
import { gmdRecente, normalizarPesagens, type PontoPeso } from "@/lib/pecuaria";
import { buscarTudo } from "@/lib/buscarTudo";

export interface RelBase {
  animais: Animal[];
  pesagens: Weighing[];
  movs: Movement[];
  repro: ReproEvent[];
  sanidade: HealthEvent[];
}

/** Tudo o que os relatórios do rebanho usam, numa leitura só (fica em cache entre um relatório e outro). */
export function useRelBase() {
  return useFarmQuery<RelBase>("rel-base", async (f) => {
    const [a, w, m, r, h] = await Promise.all([
      buscarTudo("Animais", () => supabase.from("animals").select("*").eq("farm_id", f), { teto: 50_000 }),
      buscarTudo("Pesagens", () => supabase.from("weighings").select("*").eq("farm_id", f).order("data"), { teto: 100_000 }),
      buscarTudo("Movimentações", () => supabase.from("movements").select("*").eq("farm_id", f).order("data"), { teto: 100_000 }),
      buscarTudo("Reprodução", () => supabase.from("repro_events").select("*").eq("farm_id", f).order("data"), { teto: 50_000 }),
      buscarTudo("Sanidade", () => supabase.from("health_events").select("*").eq("farm_id", f).order("data"), { teto: 50_000 }),
    ]);
    const error = a.error || w.error || m.error || r.error || h.error;
    if (error) return { data: null, error };
    return {
      data: {
        animais: (a.data ?? []) as Animal[],
        pesagens: (w.data ?? []) as Weighing[],
        movs: (m.data ?? []) as Movement[],
        repro: (r.data ?? []) as ReproEvent[],
        sanidade: (h.data ?? []) as HealthEvent[],
      },
      error: null,
    };
  });
}

export function useLancamentos(enabled: boolean) {
  return useFarmQuery<Transaction[]>("rel-lanc", (f) => buscarTudo("Lançamentos financeiros", () => supabase.from("transactions").select("*").eq("farm_id", f).order("data"), { teto: 100_000 }), [], enabled);
}

/** Série de peso de cada animal: peso de entrada + pesagens individuais. */
export function useSeries(base: RelBase | undefined) {
  return useMemo(() => {
    const out = new Map<string, PontoPeso[]>();
    if (!base) return out;
    for (const a of base.animais) if (a.peso_entrada_kg) out.set(a.id, [{ data: a.data_entrada, peso: Number(a.peso_entrada_kg) }]);
    for (const w of base.pesagens) {
      if (!w.animal_id) continue;
      const arr = out.get(w.animal_id) ?? [];
      arr.push({ data: w.data, peso: Number(w.peso_kg) });
      out.set(w.animal_id, arr);
    }
    for (const [k, v] of out) out.set(k, normalizarPesagens(v));
    return out;
  }, [base]);
}

export const ultimoPeso = (s: PontoPeso[] | undefined) => (s && s.length ? s[s.length - 1] : null);
export const gmdAnimal = (s: PontoPeso[] | undefined) => (s && s.length > 1 ? gmdRecente(s) : null);

export function idadeMeses(nascimento: string | null, ref = hoje()): number | null {
  if (!nascimento) return null;
  const m = Math.floor(diasEntre(nascimento, ref) / 30.4375);
  return m >= 0 ? m : null;
}

export const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const mesDe = (data: string) => parseDate(data).getMonth();
export const anoDe = (data: string) => parseDate(data).getFullYear();

export const media = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
export const soma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/**
 * Reparte o ganho de peso entre os meses do ano pedido.
 * Cada intervalo entre duas pesagens tem GMD constante; os dias de cada mês recebem esse GMD.
 * Devolve, por mês, os kg ganhos e os animais-dia observados (para o GMD médio do mês).
 */
export function ganhoPorMes(series: Iterable<{ pontos: PontoPeso[]; cabecas: number }>, ano: number) {
  const kg = Array(12).fill(0) as number[];
  const animalDias = Array(12).fill(0) as number[];
  const inicioAno = Date.UTC(ano, 0, 1);
  const fimAno = Date.UTC(ano + 1, 0, 1);
  const DIA = 86400000;
  for (const { pontos, cabecas } of series) {
    for (let i = 1; i < pontos.length; i++) {
      const a = pontos[i - 1];
      const b = pontos[i];
      const t0 = Date.parse(a.data + "T00:00:00Z");
      const t1 = Date.parse(b.data + "T00:00:00Z");
      const dias = (t1 - t0) / DIA;
      if (dias <= 0) continue;
      const gmd = (b.peso - a.peso) / dias;
      let t = Math.max(t0, inicioAno);
      const fim = Math.min(t1, fimAno);
      while (t < fim) {
        const d = new Date(t);
        const proxMes = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
        const ate = Math.min(proxMes, fim);
        const n = (ate - t) / DIA;
        kg[d.getUTCMonth()] += gmd * n * cabecas;
        animalDias[d.getUTCMonth()] += n * cabecas;
        t = ate;
      }
    }
  }
  return kg.map((k, i) => ({ mes: i, kg: k, animalDias: animalDias[i], gmd: animalDias[i] > 0 ? k / animalDias[i] : null }));
}

/** Anos que aparecem nos dados, do mais recente para o mais antigo (sempre inclui o atual). */
export function anosDisponiveis(datas: string[]): number[] {
  const s = new Set<number>([anoDe(hoje())]);
  for (const d of datas) s.add(anoDe(d));
  return [...s].sort((a, b) => b - a);
}
