// Tipos das linhas do banco (parte 2) e ganchos de leitura/escrita por fazenda.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Autoria } from "./autoria";
import { supabase } from "./supabase";
import { invocarComSessao, type DepsFuncao } from "./funcoes";
import { useFarm } from "@/farm/FarmProvider";
import type {
  Categoria,
  MetodoCastracao,
  TipoMovSemen,
  CategoriaEstoque,
  DestinoEstoque,
  TipoUsoPasto,
  CategoriaLanc,
  Sexo,
  Sistema,
  StatusAnimal,
  StatusPiquete,
  TipoDieta,
  TipoConta,
  TipoLanc,
  TipoMov,
  TipoParceiro,
  TipoRepro,
  TipoSanidade,
  Unidade,
} from "./pecuaria";
import { buscarTudo } from "@/lib/buscarTudo";

export interface FarmSettings {
  farm_id: string;
  rendimento_carcaca_pct: number;
  peso_ua_kg: number;
  preco_arroba: number | null;
  dias_alerta_sanidade: number;
}

export interface Partner extends Autoria {
  id: string;
  farm_id: string;
  nome: string;
  tipo: TipoParceiro;
  documento: string | null;
  telefone: string | null;
  email: string | null;
  cidade: string | null;
  uf: string | null;
  observacao: string | null;
  ativo: boolean;
}

/** Piquete (tabela da etapa do mapa). Aqui só lemos estas colunas. */
export interface Paddock {
  id: string;
  farm_id: string;
  nome: string;
  area_ha: number | null;
  tipo_capim: string | null;
  status: StatusPiquete;
}

export interface Lot extends Autoria {
  id: string;
  farm_id: string;
  nome: string;
  categoria: string | null;
  sistema: Sistema;
  paddock_id: string | null;
  paddock_desde: string | null;
  diet_id: string | null;
  cabecas_sem_brinco: number;
  peso_medio_sem_brinco_kg: number | null;
  peso_alvo_kg: number | null;
  data_inicio: string;
  ativo: boolean;
  observacao: string | null;
}

export interface LotHeadcount {
  lot_id: string;
  animais_identificados: number;
  cabecas_sem_brinco: number;
  cabecas: number;
}

export interface Animal extends Autoria {
  id: string;
  farm_id: string;
  brinco: string;
  nome: string | null;
  raca: string | null;
  sexo: Sexo;
  nascimento: string | null;
  categoria: Categoria;
  pelagem: string | null;
  status: StatusAnimal;
  lot_id: string | null;
  /** Pasto onde o animal está; independe do lote. */
  paddock_id: string | null;
  mae_id: string | null;
  pai: string | null;
  origem: "nascido" | "comprado" | "outro" | "transferido";
  data_entrada: string;
  peso_entrada_kg: number | null;
  valor_compra: number | null;
  data_saida: string | null;
  castrado: boolean;
  observacao: string | null;
}

export interface Movement extends Autoria {
  id: string;
  farm_id: string;
  data: string;
  tipo: TipoMov;
  animal_id: string | null;
  lot_id: string | null;
  lot_origem_id: string | null;
  paddock_origem_id: string | null;
  paddock_destino_id: string | null;
  quantidade: number;
  peso_total_kg: number | null;
  valor_total: number | null;
  partner_id: string | null;
  motivo: string | null;
  /** Código da causa na baixa por morte ou perda (ver CAUSAS_MORTE / CAUSAS_PERDA). */
  causa: string | null;
  observacao: string | null;
  created_at: string;
}

export interface Castration extends Autoria {
  id: string;
  farm_id: string;
  animal_id: string;
  data: string;
  metodo: MetodoCastracao;
  responsavel: string | null;
  observacao: string | null;
  categoria_anterior: string | null;
  created_at: string;
}

export interface Semen extends Autoria {
  id: string;
  farm_id: string;
  touro: string;
  raca: string | null;
  registro: string | null;
  partner_id: string | null;
  partida: string | null;
  botijao: string | null;
  caneca: string | null;
  valor_dose: number | null;
  ativo: boolean;
  observacao: string | null;
}

export interface SemenBalance {
  semen_id: string;
  farm_id: string;
  saldo: number;
  entradas: number;
  usadas: number;
  descartadas: number;
  ultimo_uso: string | null;
}

export interface SemenMove extends Autoria {
  id: string;
  farm_id: string;
  semen_id: string;
  data: string;
  tipo: TipoMovSemen;
  doses: number;
  valor_total: number | null;
  repro_event_id: string | null;
  observacao: string | null;
  created_at: string;
}

export interface Weighing extends Autoria {
  id: string;
  farm_id: string;
  data: string;
  animal_id: string | null;
  lot_id: string | null;
  peso_kg: number;
  n_animais: number;
  observacao: string | null;
  created_at: string;
}

export interface HealthEvent extends Autoria {
  id: string;
  farm_id: string;
  data: string;
  tipo: TipoSanidade;
  produto: string;
  dose: string | null;
  animal_id: string | null;
  lot_id: string | null;
  n_animais: number;
  proxima_dose: string | null;
  carencia_dias: number | null;
  item_id: string | null;
  quantidade_usada: number | null;
  responsavel: string | null;
  observacao: string | null;
}

export interface ReproEvent extends Autoria {
  id: string;
  farm_id: string;
  animal_id: string;
  data: string;
  tipo: TipoRepro;
  touro: string | null;
  resultado: "prenhe" | "vazia" | null;
  previsao_parto: string | null;
  bezerro_id: string | null;
  /** Sêmen usado na inseminação (gasta 1 dose do botijão). */
  semen_id: string | null;
  observacao: string | null;
}

export interface StockItem extends Autoria {
  id: string;
  farm_id: string;
  nome: string;
  categoria: CategoriaEstoque;
  destino: DestinoEstoque;
  unidade: Unidade;
  estoque_minimo: number;
  observacao: string | null;
  ativo: boolean;
}

export interface StockBalance {
  item_id: string;
  saldo: number;
  custo_medio: number | null;
  ultima_movimentacao: string | null;
}

export interface StockMove extends Autoria {
  id: string;
  farm_id: string;
  item_id: string;
  data: string;
  tipo: "entrada" | "saida" | "ajuste";
  quantidade: number;
  valor_total: number | null;
  lot_id: string | null;
  partner_id: string | null;
  feeding_id: string | null;
  health_event_id: string | null;
  paddock_application_id?: string | null;
  transfer_id?: string | null;
  observacao: string | null;
  created_at: string;
}

/** Uso de um produto do estoque num Pasto (adubo, calcário, herbicida...). */
export interface PaddockApplication extends Autoria {
  id: string;
  farm_id: string;
  paddock_id: string | null;
  pasto_nome: string;
  item_id: string;
  produto: string;
  data: string;
  tipo: TipoUsoPasto;
  quantidade: number;
  area_ha: number | null;
  responsavel: string | null;
  observacao: string | null;
  created_at: string;
}

export interface Diet extends Autoria {
  id: string;
  farm_id: string;
  nome: string;
  tipo: TipoDieta;
  consumo_kg_cab_dia: number | null;
  observacao: string | null;
  ativo: boolean;
}

export interface DietItem {
  id: string;
  farm_id: string;
  diet_id: string;
  item_id: string;
  proporcao_pct: number;
}

export interface Feeding extends Autoria {
  id: string;
  farm_id: string;
  data: string;
  lot_id: string;
  diet_id: string;
  quantidade_kg: number;
  n_animais: number | null;
  observacao: string | null;
}

export interface Task extends Autoria {
  id: string;
  farm_id: string;
  titulo: string;
  descricao: string | null;
  data_prevista: string | null;
  responsavel_id: string | null;
  prioridade: "baixa" | "normal" | "alta";
  status: "a_fazer" | "fazendo" | "feita";
  lot_id: string | null;
  paddock_id: string | null;
  concluida_em: string | null;
  concluida_por?: string | null;
  created_at: string;
}

export interface Transaction extends Autoria {
  id: string;
  farm_id: string;
  tipo: TipoLanc;
  categoria: CategoriaLanc;
  descricao: string;
  valor: number;
  data: string;
  vencimento: string | null;
  pago: boolean;
  data_pagamento: string | null;
  lot_id: string | null;
  partner_id: string | null;
  stock_move_id: string | null;
  account_id: string | null;
  observacao: string | null;
}

export interface BankAccount extends Autoria {
  id: string;
  farm_id: string;
  nome: string;
  tipo: TipoConta;
  banco: string | null;
  agencia: string | null;
  numero: string | null;
  saldo_inicial: number;
  saldo_inicial_data: string;
  ativo: boolean;
  observacao: string | null;
}

export interface BankAccountBalance {
  account_id: string;
  saldo: number;
  entradas: number;
  saidas: number;
  ultimo_movimento: string | null;
}

// ---------------------------------------------------------------------------
// Ganchos
// ---------------------------------------------------------------------------
type Result<T> = PromiseLike<{ data: T | null; error: unknown }>;

/** Consulta presa à fazenda atual. A chave começa pelo nome dado e pelo id da fazenda. */
export function useFarmQuery<T>(name: string, build: (farmId: string) => Result<T>, extra: unknown[] = [], enabled = true) {
  const { current } = useFarm();
  const farmId = current?.id;
  return useQuery({
    queryKey: [name, farmId, ...extra],
    enabled: !!farmId && enabled,
    queryFn: async () => {
      const { data, error } = await build(farmId!);
      if (error) throw error;
      return data as T;
    },
  });
}

/** Escrita: ao terminar, recarrega todos os dados da fazenda (as telas se cruzam muito). */
export function useFarmMutation<V, R = unknown>(fn: (vars: V, farmId: string) => Promise<R>, onDone?: (r: R) => void) {
  const { current } = useFarm();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: V) => fn(vars, current!.id),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "my-farms" });
      onDone?.(r);
    },
  });
}

/** Lança o erro do Supabase, se houver; devolve os dados. */
export async function run<T = unknown>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw error;
  return data as T;
}

// Listas usadas em vários lugares -------------------------------------------
export const useLots = (soAtivos = true) =>
  useFarmQuery<Lot[]>("lots", (f) => {
    let q = supabase.from("lots").select("*").eq("farm_id", f).order("nome");
    if (soAtivos) q = q.eq("ativo", true);
    return q;
  }, [soAtivos]);

export const useHeadcounts = () =>
  useFarmQuery<LotHeadcount[]>("lot_headcount", (f) =>
    supabase.from("lot_headcount").select("lot_id, animais_identificados, cabecas_sem_brinco, cabecas").eq("farm_id", f),
  );

export const usePaddocks = () =>
  useFarmQuery<Paddock[]>("paddocks", (f) => supabase.from("paddocks").select("id, farm_id, nome, area_ha, tipo_capim, status").eq("farm_id", f).order("nome"));

export const useBankAccounts = (enabled = true) =>
  useFarmQuery<BankAccount[]>("bank_accounts", (f) => supabase.from("bank_accounts").select("*").eq("farm_id", f).order("nome"), [], enabled);

export const useBankBalances = (enabled = true) =>
  useFarmQuery<BankAccountBalance[]>("bank_account_balance", (f) =>
    supabase.from("bank_account_balance").select("account_id, saldo, entradas, saidas, ultimo_movimento").eq("farm_id", f), [], enabled);

export const usePartners = () =>
  useFarmQuery<Partner[]>("partners", (f) => supabase.from("partners").select("*").eq("farm_id", f).order("nome"));

export const useStockItems = () =>
  useFarmQuery<StockItem[]>("stock_items", (f) => supabase.from("stock_items").select("*").eq("farm_id", f).order("nome"));

export const useStockBalance = () =>
  useFarmQuery<StockBalance[]>("stock_balance", (f) =>
    supabase.from("stock_balance").select("item_id, saldo, custo_medio, ultima_movimentacao").eq("farm_id", f),
  );

/** Sêmen cadastrado com o saldo de doses. */
export const useSemen = () =>
  useFarmQuery<Array<Semen & { saldo: number; entradas: number; usadas: number; descartadas: number; ultimo_uso: string | null }>>("semen", async (f) => {
    const [s, b] = await Promise.all([
      supabase.from("semen").select("*").eq("farm_id", f).order("touro"),
      supabase.from("semen_balance").select("semen_id, saldo, entradas, usadas, descartadas, ultimo_uso").eq("farm_id", f),
    ]);
    const error = s.error || b.error;
    if (error) return { data: null, error };
    const bal = new Map((b.data as SemenBalance[]).map((x) => [x.semen_id, x]));
    return {
      data: (s.data as Semen[]).map((x) => {
        const k = bal.get(x.id);
        return { ...x, saldo: k?.saldo ?? 0, entradas: k?.entradas ?? 0, usadas: k?.usadas ?? 0, descartadas: k?.descartadas ?? 0, ultimo_uso: k?.ultimo_uso ?? null };
      }),
      error: null,
    };
  });

export const useDiets = () =>
  useFarmQuery<Diet[]>("diets", (f) => supabase.from("diets").select("*").eq("farm_id", f).order("nome"));

export const useDietItems = () =>
  useFarmQuery<DietItem[]>("diet_items", (f) => supabase.from("diet_items").select("*").eq("farm_id", f));

export const useSettings = () =>
  useFarmQuery<FarmSettings | null>("farm_settings", (f) =>
    supabase.from("farm_settings").select("*").eq("farm_id", f).maybeSingle(),
  );

export const DEFAULT_SETTINGS: Omit<FarmSettings, "farm_id"> = {
  rendimento_carcaca_pct: 50,
  peso_ua_kg: 450,
  preco_arroba: null,
  dias_alerta_sanidade: 15,
};

/** Animais ativos (só as colunas que as listas usam). */
export const useActiveAnimals = () =>
  useFarmQuery<Pick<Animal, "id" | "brinco" | "nome" | "sexo" | "categoria" | "lot_id" | "raca" | "nascimento" | "castrado">[]>(
    "animals-ativos",
    (f) =>
      buscarTudo("Animais", () => supabase
        .from("animals")
        .select("id, brinco, nome, sexo, categoria, lot_id, raca, nascimento, castrado")
        .eq("farm_id", f)
        .eq("status", "ativo")
        .order("brinco"), { teto: 5000 }),
  );

export interface Member {
  user_id: string;
  role: string;
  full_name: string | null;
}

export const useMembers = () =>
  useFarmQuery<Member[]>("members", async (f) => {
    const { data, error } = await supabase.from("farm_members").select("user_id, role").eq("farm_id", f);
    if (error) return { data: null, error };
    const ids = (data ?? []).map((m) => m.user_id as string);
    const { data: profiles, error: pErr } = await supabase.from("profiles").select("id, full_name").in("id", ids);
    if (pErr) return { data: null, error: pErr };
    const nomes = new Map((profiles ?? []).map((p) => [p.id as string, p.full_name as string | null]));
    return {
      data: (data ?? []).map((m) => ({ user_id: m.user_id as string, role: m.role as string, full_name: nomes.get(m.user_id as string) ?? null })),
      error: null,
    };
  });

/** Mapa id -> item, para mostrar nomes em listas. */
export function byId<T extends { id: string }>(rows: T[] | undefined): Map<string, T> {
  return new Map((rows ?? []).map((r) => [r.id, r]));
}

// ---------------------------------------------------------------------------
// Notas fiscais dos donos (NF-e via Notaas)
// ---------------------------------------------------------------------------
export interface FiscalOwner {
  id: string;
  farm_id: string;
  nome: string;
  cpf: string;
  uf: string | null;
  status: "pendente" | "ativo" | "erro";
  ultima_busca: string | null;
  ultimo_erro: string | null;
}

export interface FiscalInvoice {
  id: string;
  owner_id: string;
  chave_acesso: string;
  direcao: "compra" | "venda" | "emitida";
  numero: string | null;
  serie: string | null;
  natureza_operacao: string | null;
  emitente_cpf_cnpj: string | null;
  emitente_nome: string | null;
  valor: number | null;
  data_emissao: string | null;
  resumo: boolean;
  situacao: "autorizada" | "cancelada";
}

export const useFiscalOwners = (enabled = true) =>
  useFarmQuery<FiscalOwner[]>(
    "fiscal_owners",
    (f) => supabase.from("fiscal_owners").select("id, farm_id, nome, cpf, uf, status, ultima_busca, ultimo_erro").eq("farm_id", f).order("nome"),
    [],
    enabled,
  );

/** Quais titulares têm chave da Notaas salva (só o final da chave, nunca ela inteira). */
export const useFiscalOwnerKeys = (enabled = true) =>
  useFarmQuery<Array<{ owner_id: string; sufixo: string; updated_at: string }>>(
    "fiscal_owners_keys",
    (f) => supabase.rpc("fiscal_owner_key_info", { p_farm_id: f }),
    [],
    enabled,
  );

export const useFiscalInvoices = (desde: string, ate: string, enabled = true) =>
  useFarmQuery<FiscalInvoice[]>(
    "fiscal_invoices",
    (f) =>
      buscarTudo("Notas fiscais", () => supabase
        .from("fiscal_invoices")
        .select("id, owner_id, chave_acesso, direcao, numero, serie, natureza_operacao, emitente_cpf_cnpj, emitente_nome, valor, data_emissao, resumo, situacao")
        .eq("farm_id", f)
        .gte("data_emissao", desde)
        .lt("data_emissao", ate)
        .order("data_emissao", { ascending: false }), { teto: 2000 }),
    [desde, ate],
    enabled,
  );

/** Dependências reais de invocarComSessao (Supabase + navegação para /entrar). */
export const depsFuncao: DepsFuncao = {
  invoke: (nome, body) => supabase.functions.invoke(nome, { body }),
  refreshSession: () => supabase.auth.refreshSession(),
  irParaEntrar: async () => {
    // Sessão local apagada: o AuthProvider limpa o cache ao receber SIGNED_OUT.
    await supabase.auth.signOut({ scope: "local" });
    window.location.assign("/entrar");
  },
};

/**
 * Chama uma Edge Function e devolve a mensagem de erro em português, se houver.
 * Sessão vencida: renova uma vez e repete; se não der, vai para /entrar.
 */
export async function callFunction<T = unknown>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await invocarComSessao(name, body, depsFuncao);
  if (error) {
    let msg = (error as Error).message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const j = await ctx.json();
        if (j?.error) msg = j.error;
      } catch { /* sem corpo */ }
    }
    throw new Error(msg);
  }
  return data as T;
}

export interface FiscalSettings {
  owner_id: string;
  ambiente: "homologacao" | "producao";
  inscricao_estadual: string | null;
  serie: number;
  natureza_operacao: string;
  cfop_interna: string;
  cfop_interestadual: string;
  ncm: string;
  cst_icms_interna: string;
  aliquota_icms_interna: number;
  cst_icms_interestadual: string;
  aliquota_icms_interestadual: number;
  cst_pis_cofins: string;
  info_complementar: string | null;
  revisado_contador: boolean;
}

export interface NfeDestinatario {
  nome: string;
  documento: string;
  ie: string | null;
  contribuinte: "1" | "2" | "9";
  email: string | null;
  logradouro: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  codigo_municipio: string;
  cidade: string;
  uf: string;
  cep: string | null;
}

export interface NfeItem {
  descricao: string;
  cabecas: number;
  valor: number;
  peso_kg: number | null;
}

export interface FiscalEmission extends Autoria {
  id: string;
  owner_id: string;
  partner_id: string | null;
  transaction_id: string | null;
  ambiente: "homologacao" | "producao";
  status: "pendente" | "autorizado" | "rejeitado" | "denegado" | "cancelado" | "erro";
  serie: number | null;
  numero: number | null;
  chave_acesso: string | null;
  data_emissao: string;
  valor: number;
  cabecas: number | null;
  peso_kg: number | null;
  destinatario: NfeDestinatario;
  itens: NfeItem[];
  gta: string | null;
  mensagem: string | null;
}

export const useFiscalSettings = (enabled = true) =>
  useFarmQuery<FiscalSettings[]>("fiscal_emission_settings", (f) => supabase.from("fiscal_emission_settings").select("*").eq("farm_id", f), [], enabled);

export const useFiscalEmissions = (enabled = true) =>
  useFarmQuery<FiscalEmission[]>(
    "fiscal_emissions",
    (f) => supabase.from("fiscal_emissions").select("*").eq("farm_id", f).order("data_emissao", { ascending: false }).limit(500),
    [],
    enabled,
  );

/** Baixa um arquivo que veio em base64 de uma Edge Function. */
export function baixarBase64(nome: string, base64: string, tipo: string) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Usos de produtos nos Pastos (mais recentes primeiro). */
export const usePaddockApplications = (dias = 365) =>
  useFarmQuery<PaddockApplication[]>("paddock_applications", (f) => {
    const desde = new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);
    return buscarTudo("Usos nos Pastos", () =>
      supabase.from("paddock_applications").select("*").eq("farm_id", f).gte("data", desde)
        .order("data", { ascending: false }).order("created_at", { ascending: false }), { teto: 5000 });
  }, [dias]);
