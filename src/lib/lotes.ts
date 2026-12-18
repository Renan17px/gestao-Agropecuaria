// Indicadores por lote, calculados no navegador a partir das tabelas.
import { useMemo } from "react";
import { supabase } from "./supabase";
import { useFarm } from "@/farm/FarmProvider";
import { pode } from "./permissoes";
import { useDietItems, useFarmQuery, useHeadcounts, useLots, useStockBalance, type Feeding, type Lot, type Transaction } from "./db";
import { custoKgDieta, gmdRecente, serieDoLote, type PontoPeso } from "./pecuaria";
import { addDays, hoje } from "./format";
import { buscarTudo } from "@/lib/buscarTudo";

export interface LotStats {
  cabecas: number;
  identificados: number;
  semBrinco: number;
  pesoMedio: number | null;
  pesoTotal: number | null;
  gmd: number | null;
  serie: Array<PontoPeso & { n: number }>;
  ultimaPesagem: string | null;
}

interface WRow { data: string; animal_id: string | null; lot_id: string | null; peso_kg: number; n_animais: number }
interface ARow { id: string; lot_id: string | null; peso_entrada_kg: number | null; data_entrada: string }

/** Pesagens dos últimos 3 anos e animais ativos, para montar os indicadores dos lotes. */
export function useLotStats() {
  const lots = useLots();
  const heads = useHeadcounts();
  const base = useFarmQuery<{ w: WRow[]; a: ARow[] }>("lot-stats", async (f) => {
    const desde = addDays(hoje(), -365 * 3);
    const [w, a] = await Promise.all([
      buscarTudo("Pesagens", () => supabase.from("weighings").select("data, animal_id, lot_id, peso_kg, n_animais").eq("farm_id", f).gte("data", desde).order("data"), { teto: 50_000 }),
      buscarTudo("Animais", () => supabase.from("animals").select("id, lot_id, peso_entrada_kg, data_entrada").eq("farm_id", f).eq("status", "ativo"), { teto: 20_000 }),
    ]);
    if (w.error || a.error) return { data: null, error: w.error || a.error };
    return { data: { w: (w.data ?? []) as WRow[], a: (a.data ?? []) as ARow[] }, error: null };
  });

  const stats = useMemo(() => {
    const out = new Map<string, LotStats>();
    if (!lots.data || !base.data) return out;
    const animalLot = new Map(base.data.a.map((x) => [x.id, x.lot_id]));
    const ultimoPorAnimal = new Map<string, number>();
    for (const x of base.data.a) if (x.peso_entrada_kg) ultimoPorAnimal.set(x.id, Number(x.peso_entrada_kg));

    const indiv = new Map<string, Array<{ data: string; peso: number }>>();
    const amostras = new Map<string, Array<{ data: string; peso: number; n: number }>>();
    for (const w of base.data.w) {
      if (w.animal_id) {
        const lot = animalLot.get(w.animal_id);
        ultimoPorAnimal.set(w.animal_id, Number(w.peso_kg)); // ordenado por data: fica o último
        if (!lot) continue;
        const arr = indiv.get(lot) ?? [];
        arr.push({ data: w.data, peso: Number(w.peso_kg) });
        indiv.set(lot, arr);
      } else if (w.lot_id) {
        const arr = amostras.get(w.lot_id) ?? [];
        arr.push({ data: w.data, peso: Number(w.peso_kg), n: w.n_animais });
        amostras.set(w.lot_id, arr);
      }
    }

    for (const l of lots.data) {
      const h = heads.data?.find((x) => x.lot_id === l.id);
      const identificados = h?.animais_identificados ?? 0;
      const semBrinco = l.cabecas_sem_brinco;
      const cabecas = identificados + semBrinco;
      const serie = serieDoLote(indiv.get(l.id) ?? [], amostras.get(l.id) ?? []);

      // Peso médio atual: último peso de cada animal identificado + cabeças sem
      // brinco pela última amostra (ou pelo peso médio informado na compra).
      const pesosId = base.data.a.filter((x) => x.lot_id === l.id).map((x) => ultimoPorAnimal.get(x.id)).filter((p): p is number => !!p);
      const ultAmostra = (amostras.get(l.id) ?? []).at(-1);
      const pesoSemBrinco = ultAmostra?.peso ?? (l.peso_medio_sem_brinco_kg ? Number(l.peso_medio_sem_brinco_kg) : null);
      let soma = pesosId.reduce((s, p) => s + p, 0);
      let n = pesosId.length;
      if (semBrinco > 0 && pesoSemBrinco) {
        soma += pesoSemBrinco * semBrinco;
        n += semBrinco;
      }
      // Lote só com amostra (animais com brinco, mas pesados por amostra)
      if (n === 0 && ultAmostra) {
        soma = ultAmostra.peso;
        n = 1;
      }
      const pesoMedio = n > 0 ? soma / n : null;
      out.set(l.id, {
        cabecas,
        identificados,
        semBrinco,
        pesoMedio,
        pesoTotal: pesoMedio !== null && cabecas > 0 ? pesoMedio * cabecas : null,
        gmd: gmdRecente(serie, 3),
        serie,
        ultimaPesagem: serie.at(-1)?.data ?? null,
      });
    }
    return out;
  }, [lots.data, heads.data, base.data]);

  return { stats, isLoading: lots.isLoading || heads.isLoading || base.isLoading, error: lots.error || heads.error || base.error };
}

export interface LotFinance {
  despesas: number;
  receitas: number;
  trato: number;
  tratoKg: number;
}

/** Custos e receitas por lote: lançamentos do financeiro + custo estimado do trato. */
export function useLotFinance() {
  const { current } = useFarm();
  // Valores do financeiro só para quem pode ver o financeiro.
  const gestor = pode(current?.role, current?.permissoes, "financeiro", "ver");
  const dietItems = useDietItems();
  const balance = useStockBalance();
  const tx = useFarmQuery<Pick<Transaction, "lot_id" | "tipo" | "valor">[]>(
    "tx-lotes",
    (f) => buscarTudo("Lançamentos financeiros", () => supabase.from("transactions").select("lot_id, tipo, valor").eq("farm_id", f).not("lot_id", "is", null), { teto: 50_000 }),
    [],
    gestor,
  );
  const feeds = useFarmQuery<Pick<Feeding, "lot_id" | "diet_id" | "quantidade_kg">[]>("feedings-lotes", (f) =>
    buscarTudo("Tratos", () => supabase.from("feedings").select("lot_id, diet_id, quantidade_kg").eq("farm_id", f), { teto: 50_000 }),
  );

  const custoDieta = useMemo(() => {
    const custo = new Map((balance.data ?? []).map((b) => [b.item_id, b.custo_medio !== null ? Number(b.custo_medio) : null]));
    const porDieta = new Map<string, Array<{ proporcao_pct: number; custo_kg: number | null }>>();
    for (const di of dietItems.data ?? []) {
      const arr = porDieta.get(di.diet_id) ?? [];
      arr.push({ proporcao_pct: Number(di.proporcao_pct), custo_kg: custo.get(di.item_id) ?? null });
      porDieta.set(di.diet_id, arr);
    }
    return new Map([...porDieta.entries()].map(([k, v]) => [k, custoKgDieta(v)]));
  }, [dietItems.data, balance.data]);

  const fin = useMemo(() => {
    const out = new Map<string, LotFinance>();
    const get = (id: string) => {
      let x = out.get(id);
      if (!x) out.set(id, (x = { despesas: 0, receitas: 0, trato: 0, tratoKg: 0 }));
      return x;
    };
    for (const t of tx.data ?? []) {
      if (!t.lot_id) continue;
      if (t.tipo === "despesa") get(t.lot_id).despesas += Number(t.valor);
      else get(t.lot_id).receitas += Number(t.valor);
    }
    for (const f of feeds.data ?? []) {
      const x = get(f.lot_id);
      x.tratoKg += Number(f.quantidade_kg);
      x.trato += Number(f.quantidade_kg) * (custoDieta.get(f.diet_id) ?? 0);
    }
    return out;
  }, [tx.data, feeds.data, custoDieta]);

  return { fin, custoDieta, gestor, isLoading: tx.isLoading || feeds.isLoading };
}

export const lotLabel = (l: Lot | undefined | null) => l?.nome ?? "—";
