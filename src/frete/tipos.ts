import type { Autoria } from "@/lib/autoria";

export interface Cidade {
  codigo: number;
  nome: string;
  uf: string;
}

export interface Caminhao extends Autoria {
  id: string;
  farm_id: string;
  placa: string;
  modelo: string;
  ano: number | null;
  capacidade_t: number | null;
  km_atual: number | null;
  ativo: boolean;
}

export interface Motorista extends Autoria {
  id: string;
  farm_id: string;
  nome: string;
  cpf: string;
  telefone: string;
  cnh: string;
  cnh_validade: string | null;
  comissao_pct: number;
  ativo: boolean;
}

export type StatusFrete = "em_andamento" | "finalizado" | "pago";

export interface Frete extends Autoria {
  id: string;
  farm_id: string;
  numero: string;
  data: string;
  cliente: string;
  produto: string;
  origem: Cidade | null;
  destino: Cidade | null;
  distancia_km: number | null;
  caminhao_id: string | null;
  motorista_id: string | null;
  peso_t: number;
  tarifa: number;
  adiantamento: number;
  saldo: number;
  seguro: number;
  pedagio: number;
  comissao_pct: number;
  km_inicial: number | null;
  km_final: number | null;
  status: StatusFrete;
  observacao: string;
}

export interface Abastecimento extends Autoria {
  id: string;
  farm_id: string;
  frete_id: string;
  data: string;
  posto: string;
  litros: number;
  total: number;
}

export interface GastoCaminhao extends Autoria {
  id: string;
  farm_id: string;
  caminhao_id: string | null;
  frete_id: string | null;
  data: string;
  categoria: string;
  descricao: string;
  valor: number;
}

export const STATUS_LABEL: Record<StatusFrete, string> = { em_andamento: "Em andamento", finalizado: "Finalizado", pago: "Pago" };

export const CATEGORIAS_GASTO = [
  "Pedágio",
  "Manutenção",
  "Pneus",
  "Lavagem",
  "Alimentação e estadia",
  "Documentação (IPVA, licenciamento, ANTT)",
  "Seguro do caminhão",
  "Parcela do financiamento",
  "Outros",
] as const;

export type TipoLancamento = "entrada" | "saida";

/** Lançamento manual do financeiro. Sem pago_em, é conta futura (a pagar ou a receber). */
export interface Lancamento extends Autoria {
  id: string;
  farm_id: string;
  tipo: TipoLancamento;
  categoria: string;
  descricao: string;
  valor: number;
  vencimento: string;
  pago_em: string | null;
  caminhao_id: string | null;
  motorista_id: string | null;
  grupo: string | null;
  parcela: number | null;
  parcelas: number | null;
}

export const CATEGORIAS_SAIDA = [
  "Parcela do financiamento",
  "Seguro do caminhão",
  "Documentação (IPVA, licenciamento, ANTT)",
  "Salários e encargos",
  "Adiantamento ao motorista",
  "Manutenção",
  "Pneus",
  "Impostos",
  "Escritório e contas",
  "Outros",
] as const;

export const CATEGORIAS_ENTRADA = [
  "Frete avulso",
  "Reembolso",
  "Venda de bem",
  "Dinheiro do dono",
  "Outros",
] as const;
