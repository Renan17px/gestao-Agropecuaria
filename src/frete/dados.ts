// Leitura e escrita do módulo de frete, sempre na fazenda (empresa) escolhida.
import { supabase } from "@/lib/supabase";
import { run, useFarmMutation, useFarmQuery } from "@/lib/db";
import { buscarTudo } from "@/lib/buscarTudo";
import type { Abastecimento, Caminhao, Frete, GastoCaminhao, Lancamento, Motorista } from "./tipos";

// O Postgres devolve numeric como texto: converte para número aqui, uma vez só.
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const n0 = (v: unknown) => Number(v ?? 0);

const normCaminhao = (r: Caminhao): Caminhao => ({ ...r, capacidade_t: n(r.capacidade_t), km_atual: n(r.km_atual), ano: n(r.ano) });
const normMotorista = (r: Motorista): Motorista => ({ ...r, comissao_pct: n0(r.comissao_pct) });
const normFrete = (r: Frete): Frete => ({
  ...r,
  produto: r.produto ?? "",
  distancia_km: n(r.distancia_km),
  peso_t: n0(r.peso_t),
  tarifa: n0(r.tarifa),
  adiantamento: n0(r.adiantamento),
  saldo: n0(r.saldo),
  seguro: n0(r.seguro),
  pedagio: n0(r.pedagio),
  comissao_pct: n0(r.comissao_pct),
  km_inicial: n(r.km_inicial),
  km_final: n(r.km_final),
});
const normAbast = (r: Abastecimento): Abastecimento => ({ ...r, litros: n0(r.litros), total: n0(r.total) });
const normGasto = (r: GastoCaminhao): GastoCaminhao => ({ ...r, valor: n0(r.valor) });
const normLanc = (r: Lancamento): Lancamento => ({ ...r, valor: n0(r.valor), parcela: n(r.parcela), parcelas: n(r.parcelas) });

async function mapear<T>(p: PromiseLike<{ data: unknown; error: unknown }>, f: (r: T) => T) {
  const { data, error } = await p;
  return { data: error ? null : ((data as T[]) ?? []).map(f), error };
}

export const useCaminhoes = () =>
  useFarmQuery<Caminhao[]>("frete_caminhoes", (f) => mapear(supabase.from("frete_caminhoes").select("*").eq("farm_id", f).order("placa"), normCaminhao));

export const useMotoristas = () =>
  useFarmQuery<Motorista[]>("frete_motoristas", (f) => mapear(supabase.from("frete_motoristas").select("*").eq("farm_id", f).order("nome"), normMotorista));

/** Fretes do período [de, ate] (datas inclusivas). Sem período, todos. */
export const useFretes = (de?: string, ate?: string) =>
  useFarmQuery<Frete[]>("fretes", async (f) => {
    const r = await buscarTudo<Frete>("Fretes", () => {
      let q = supabase.from("fretes").select("*").eq("farm_id", f);
      if (de) q = q.gte("data", de);
      if (ate) q = q.lte("data", ate);
      return q.order("data", { ascending: false });
    }, { teto: 20_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normFrete), error: null };
  }, [de, ate]);

/** Data do frete mais recente (para achar fretes fora do mês olhado). */
export const useUltimoFrete = () =>
  useFarmQuery<string | null>("fretes", async (f) => {
    const { data, error } = await supabase.from("fretes").select("data").eq("farm_id", f).order("data", { ascending: false }).limit(1).maybeSingle();
    return { data: (data as { data: string } | null)?.data ?? null, error };
  }, ["ultimo"]);

export const useFrete = (id: string | undefined) =>
  useFarmQuery<Frete | null>("frete", async (f) => {
    const { data, error } = await supabase.from("fretes").select("*").eq("farm_id", f).eq("id", id!).maybeSingle();
    return { data: data ? normFrete(data as Frete) : null, error };
  }, [id], !!id);

/** Abastecimentos de uma lista de fretes. */
export const useAbastecimentos = (freteIds: string[] | undefined) =>
  useFarmQuery<Abastecimento[]>("frete_abastecimentos", async (f) => {
    if (!freteIds?.length) return { data: [], error: null };
    const r = await buscarTudo<Abastecimento>("Abastecimentos", () =>
      supabase.from("frete_abastecimentos").select("*").eq("farm_id", f).in("frete_id", freteIds).order("data"), { teto: 50_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normAbast), error: null };
  }, [freteIds?.join(",")], freteIds !== undefined);

/** Gastos do período (com ou sem frete) e os gastos dos fretes dados, mesmo fora do período. */
export const useGastos = (de?: string, ate?: string, freteIds?: string[]) =>
  useFarmQuery<GastoCaminhao[]>("frete_gastos", async (f) => {
    const r = await buscarTudo<GastoCaminhao>("Gastos do caminhão", () => {
      let q = supabase.from("frete_gastos").select("*").eq("farm_id", f);
      if (de) q = q.gte("data", de);
      if (ate) q = q.lte("data", ate);
      return q.order("data", { ascending: false });
    }, { teto: 50_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    let rows = r.data;
    if (freteIds?.length && (de || ate)) {
      const extra = await supabase.from("frete_gastos").select("*").eq("farm_id", f).in("frete_id", freteIds);
      if (extra.error) return { data: null, error: extra.error };
      const ids = new Set(rows.map((g) => g.id));
      rows = [...rows, ...((extra.data as GastoCaminhao[]) ?? []).filter((g) => !ids.has(g.id))];
    }
    return { data: rows.map(normGasto), error: null };
  }, [de, ate, freteIds?.join(",")]);

export type Tabela = "frete_caminhoes" | "frete_motoristas" | "fretes" | "frete_abastecimentos" | "frete_gastos" | "frete_lancamentos";

/** Grava (insere ou atualiza pelo id) e devolve a linha. */
export function useSalvar<T extends { id?: string }>(tabela: Tabela, onDone?: (r: { id: string }) => void) {
  return useFarmMutation<T, { id: string }>(async (row, farmId) => {
    const { id, ...resto } = row as T & Record<string, unknown>;
    // Colunas que o banco preenche não voltam na escrita.
    for (const k of ["created_at", "updated_at", "created_by", "editado_por", "editado_em", "farm_id"]) delete (resto as Record<string, unknown>)[k];
    if (id) return run(supabase.from(tabela).update(resto).eq("id", id).eq("farm_id", farmId).select("id").single());
    return run(supabase.from(tabela).insert({ ...resto, farm_id: farmId }).select("id").single());
  }, onDone);
}

export function useApagar(tabela: Tabela, onDone?: () => void) {
  return useFarmMutation<string, unknown>((id, farmId) => run(supabase.from(tabela).delete().eq("id", id).eq("farm_id", farmId)), onDone);
}

export const useGastosDoFrete = (freteId: string | undefined) =>
  useFarmQuery<GastoCaminhao[]>("frete_gastos", async (f) =>
    mapear(supabase.from("frete_gastos").select("*").eq("farm_id", f).eq("frete_id", freteId!).order("data"), normGasto), ["frete", freteId], !!freteId);

// ---------------------------------------------------------------------------
// Financeiro
// ---------------------------------------------------------------------------

/** Filtro do mês no regime de caixa: confirmado no mês, ou pendente com data prevista no mês. */
const doMes = (campoData: string, campoPago: string, de: string, ate: string) =>
  `and(${campoPago}.gte.${de},${campoPago}.lte.${ate}),and(${campoPago}.is.null,${campoData}.gte.${de},${campoData}.lte.${ate})`;

/** Abastecimentos pagos no mês, ou ainda pendentes com data no mês. */
export const useAbastecimentosPeriodo = (de: string, ate: string) =>
  useFarmQuery<Abastecimento[]>("frete_abastecimentos", async (f) => {
    const r = await buscarTudo<Abastecimento>("Abastecimentos", () =>
      supabase.from("frete_abastecimentos").select("*").eq("farm_id", f).or(doMes("data", "pago_em", de, ate)).order("data"), { teto: 50_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normAbast), error: null };
  }, ["periodo", de, ate]);

/** Gastos do caminhão pagos no mês, ou ainda pendentes com data no mês. */
export const useGastosCaixa = (de: string, ate: string) =>
  useFarmQuery<GastoCaminhao[]>("frete_gastos", async (f) => {
    const r = await buscarTudo<GastoCaminhao>("Gastos do caminhão", () =>
      supabase.from("frete_gastos").select("*").eq("farm_id", f).or(doMes("data", "pago_em", de, ate)).order("data"), { teto: 50_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normGasto), error: null };
  }, ["caixa", de, ate]);

/** Fretes com algum dinheiro (adiantamento, saldo ou comissão) confirmado no mês ou previsto para ele. */
export const useFretesCaixa = (de: string, ate: string) =>
  useFarmQuery<Frete[]>("fretes", async (f) => {
    const r = await buscarTudo<Frete>("Fretes", () =>
      supabase.from("fretes").select("*").eq("farm_id", f)
        .or([
          `and(data.gte.${de},data.lte.${ate})`,
          `and(adiantamento_recebido_em.gte.${de},adiantamento_recebido_em.lte.${ate})`,
          `and(saldo_recebido_em.gte.${de},saldo_recebido_em.lte.${ate})`,
          `and(comissao_paga_em.gte.${de},comissao_paga_em.lte.${ate})`,
          `and(comissao_saldo_paga_em.gte.${de},comissao_saldo_paga_em.lte.${ate})`,
        ].join(","))
        .order("data"), { teto: 20_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normFrete), error: null };
  }, ["caixa", de, ate]);

/** Abastecimentos e gastos do caminhão ainda não confirmados como pagos, de qualquer mês. */
export const useAbastecimentosAbertos = () =>
  useFarmQuery<Abastecimento[]>("frete_abastecimentos", async (f) => {
    const r = await buscarTudo<Abastecimento>("Diesel a pagar", () =>
      supabase.from("frete_abastecimentos").select("*").eq("farm_id", f).is("pago_em", null).order("data"), { teto: 50_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normAbast), error: null };
  }, ["abertos"]);

export const useGastosAbertos = () =>
  useFarmQuery<GastoCaminhao[]>("frete_gastos", async (f) => {
    const r = await buscarTudo<GastoCaminhao>("Gastos a pagar", () =>
      supabase.from("frete_gastos").select("*").eq("farm_id", f).is("pago_em", null).order("data"), { teto: 50_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normGasto), error: null };
  }, ["abertos"]);

/** Lançamentos do mês: pagos no mês, ou ainda abertos com vencimento no mês. */
export const useLancamentos = (de: string, ate: string) =>
  useFarmQuery<Lancamento[]>("frete_lancamentos", async (f) => {
    const r = await buscarTudo<Lancamento>("Lançamentos", () =>
      supabase.from("frete_lancamentos").select("*").eq("farm_id", f)
        .or(`and(pago_em.gte.${de},pago_em.lte.${ate}),and(pago_em.is.null,vencimento.gte.${de},vencimento.lte.${ate})`)
        .order("vencimento"), { teto: 50_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normLanc), error: null };
  }, [de, ate]);

/** Todas as contas ainda abertas (a pagar e a receber), de qualquer mês. */
export const useLancamentosAbertos = () =>
  useFarmQuery<Lancamento[]>("frete_lancamentos", async (f) => {
    const r = await buscarTudo<Lancamento>("Contas abertas", () =>
      supabase.from("frete_lancamentos").select("*").eq("farm_id", f).is("pago_em", null).order("vencimento"), { teto: 50_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normLanc), error: null };
  }, ["abertos"]);

/** Fretes com adiantamento, saldo ou comissão ainda não confirmados. */
export const useFretesPendentes = () =>
  useFarmQuery<Frete[]>("fretes", async (f) => {
    const r = await buscarTudo<Frete>("Fretes pendentes", () =>
      supabase.from("fretes").select("*").eq("farm_id", f)
        .or("and(adiantamento.gt.0,adiantamento_recebido_em.is.null),and(saldo.gt.0,saldo_recebido_em.is.null),comissao_paga_em.is.null,comissao_saldo_paga_em.is.null")
        .order("data"), { teto: 20_000 });
    if (r.error || !r.data) return { data: null, error: r.error };
    return { data: r.data.map(normFrete), error: null };
  }, ["pendentes"]);

type NovoLancamento = Omit<Lancamento, "id" | "farm_id">;

/** Grava várias linhas de uma vez (parcelas). */
export function useInserirLancamentos(onDone?: () => void) {
  return useFarmMutation<NovoLancamento[], unknown>((linhas, farmId) =>
    run(supabase.from("frete_lancamentos").insert(linhas.map((l) => ({ ...l, farm_id: farmId })))), onDone);
}
