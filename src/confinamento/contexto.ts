// Junta, para um dia de referência, o que as abas do confinamento usam.
import { useMemo } from "react";
import { byId, useActiveAnimals, useDietItems, useDiets, useLots, useMembers, useSettings, useStockBalance, DEFAULT_SETTINGS } from "@/lib/db";
import { addDays, hoje } from "@/lib/format";
import { custoKgDieta, serieDoLote, type PontoPeso } from "@/lib/pecuaria";
import { diasDeCocho, faseDoDia, resultadoBaia, type ResultadoBaia } from "./calculos";
import { useBaias, useConfig, useDiasBaia, useLotesResumo, usePesagensDesde, useTarefasConf, useTratosBaia, type Baia, type DiaBaia, type TratoBaia } from "./dados";

export function useConfinamento(ref: string = hoje()) {
  const ontem = addDays(ref, -1);
  const amanha = addDays(ref, 1);
  const cfg = useConfig();
  const baias = useBaias();
  const dias = useDiasBaia(ontem, amanha);
  const tarefas = useTarefasConf(ontem, amanha);
  const lotes = useLotesResumo();
  const lots = useLots(false);
  const diets = useDiets();
  const dietItems = useDietItems();
  const saldo = useStockBalance();
  const membros = useMembers();

  // Tratos desde a entrada mais antiga entre as baias ocupadas (para os resultados).
  const desde = useMemo(() => {
    const ents = (baias.data ?? []).map((b) => b.entrada_data).filter((d): d is string => !!d);
    const min = ents.length ? ents.reduce((a, b) => (a < b ? a : b)) : ontem;
    return min < ontem ? min : ontem;
  }, [baias.data, ontem]);
  const tratos = useTratosBaia(desde);

  const lotMap = useMemo(() => new Map((lotes.data ?? []).map((l) => [l.lot_id, l])), [lotes.data]);
  const dietMap = byId(diets.data);
  const nomes = useMemo(() => new Map((membros.data ?? []).map((m) => [m.user_id, m.full_name ?? "Sem nome"])), [membros.data]);

  /** Custo por kg de cada dieta (custo médio dos ingredientes no estoque). */
  const custoDieta = useMemo(() => {
    const custo = new Map((saldo.data ?? []).map((b) => [b.item_id, b.custo_medio !== null ? Number(b.custo_medio) : null]));
    const por = new Map<string, Array<{ proporcao_pct: number; custo_kg: number | null }>>();
    for (const di of dietItems.data ?? []) {
      const a = por.get(di.diet_id) ?? [];
      a.push({ proporcao_pct: Number(di.proporcao_pct), custo_kg: custo.get(di.item_id) ?? null });
      por.set(di.diet_id, a);
    }
    return new Map([...por.entries()].map(([k, v]) => [k, custoKgDieta(v)]));
  }, [dietItems.data, saldo.data]);

  const ativas = useMemo(() => (baias.data ?? []).filter((b) => b.ativo), [baias.data]);
  const ocupadas = useMemo(() => ativas.filter((b) => b.lot_id), [ativas]);

  const diaDe = useMemo(() => {
    const m = new Map<string, DiaBaia>();
    for (const d of dias.data ?? []) m.set(`${d.pen_id}|${d.data}`, d);
    return (pen: string, data: string) => m.get(`${pen}|${data}`) ?? null;
  }, [dias.data]);

  const tratosDe = useMemo(() => {
    const m = new Map<string, TratoBaia[]>();
    for (const t of tratos.data ?? []) {
      const k = `${t.pen_id}|${t.data}`;
      const a = m.get(k) ?? [];
      a.push(t);
      m.set(k, a);
    }
    return (pen: string, data: string) => m.get(`${pen}|${data}`) ?? [];
  }, [tratos.data]);

  const cabecas = (b: Baia) => (b.lot_id ? lotMap.get(b.lot_id)?.cabecas ?? 0 : 0);
  const dia = (b: Baia) => diasDeCocho(b.entrada_data, ref);
  const fase = (b: Baia) => faseDoDia(cfg.config.fases, dia(b));
  const lotDiet = (b: Baia) => (b.lot_id ? lots.data?.find((l) => l.id === b.lot_id)?.diet_id ?? null : null);

  return {
    ref, ontem, amanha, cfg, baias, ativas, ocupadas, dias, tarefas, tratos, lotes, lotMap, diets, dietMap, dietItems, saldo,
    membros, nomes, custoDieta, diaDe, tratosDe, cabecas, dia, fase, lotDiet,
    carregando: cfg.isLoading || baias.isLoading || dias.isLoading || lotes.isLoading,
    erro: cfg.error || baias.error || dias.error || tarefas.error || tratos.error || lotes.error,
  };
}

export type Confinamento = ReturnType<typeof useConfinamento>;

/** Resultado de cada baia ocupada (pesagens + tratos desde a entrada). */
export function useResultados(c: Confinamento) {
  const settings = useSettings();
  const animais = useActiveAnimals();
  const desdePeso = useMemo(() => {
    const ents = c.ocupadas.map((b) => b.entrada_data).filter((d): d is string => !!d);
    const min = ents.length ? ents.reduce((a, b) => (a < b ? a : b)) : c.ref;
    return addDays(min, -60);
  }, [c.ocupadas, c.ref]);
  const pesagens = usePesagensDesde(desdePeso, c.ocupadas.length > 0);
  const rendimento = Number(settings.data?.rendimento_carcaca_pct ?? DEFAULT_SETTINGS.rendimento_carcaca_pct);

  const resultados = useMemo(() => {
    const out = new Map<string, ResultadoBaia>();
    const loteDoAnimal = new Map((animais.data ?? []).map((a) => [a.id, a.lot_id]));
    for (const b of c.ocupadas) {
      const ind: Array<{ data: string; peso: number }> = [];
      const amo: Array<{ data: string; peso: number; n: number }> = [];
      for (const w of pesagens.data ?? []) {
        if (w.animal_id && loteDoAnimal.get(w.animal_id) === b.lot_id) ind.push({ data: w.data, peso: Number(w.peso_kg) });
        else if (!w.animal_id && w.lot_id === b.lot_id) amo.push({ data: w.data, peso: Number(w.peso_kg), n: w.n_animais || 1 });
      }
      const serie: PontoPeso[] = serieDoLote(ind, amo).map(({ data, peso }) => ({ data, peso }));
      const consumos: Array<{ data: string; kg: number; custo: number | null }> = [];
      for (const t of c.tratos.data ?? []) {
        if (t.pen_id !== b.id) continue;
        const ck = c.custoDieta.get(t.diet_id) ?? null;
        consumos.push({ data: t.data, kg: Number(t.quantidade_kg), custo: ck !== null ? ck * Number(t.quantidade_kg) : null });
      }
      out.set(b.id, resultadoBaia({ entrada: b.entrada_data, ref: c.ref, consumos, serie, cabecas: c.cabecas(b), rendimentoPct: rendimento }));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.ocupadas, c.tratos.data, c.custoDieta, c.lotMap, c.ref, animais.data, pesagens.data, rendimento]);

  return { resultados, rendimento, carregando: pesagens.isLoading || animais.isLoading, erro: pesagens.error || animais.error };
}
