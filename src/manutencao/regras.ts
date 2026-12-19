// Manutenção de Pastos: tipos, nomes na tela e as regras puras (situação de
// cada Pasto e o histórico juntando tudo o que aconteceu nele).
import { addDays, diasEntre } from "@/lib/format";

export type TipoManutencao =
  | "rocada" | "adubacao" | "calagem" | "invasoras" | "pragas" | "reforma" | "ressemeadura"
  | "cerca" | "agua" | "cocho" | "aceiro" | "conservacao" | "outro";

export const TIPO_LABEL: Record<TipoManutencao, string> = {
  rocada: "Roçada",
  adubacao: "Adubação",
  calagem: "Calagem",
  invasoras: "Controle de invasoras",
  pragas: "Controle de pragas",
  reforma: "Reforma do Pasto",
  ressemeadura: "Ressemeadura",
  cerca: "Cerca",
  agua: "Bebedouro e água",
  cocho: "Cocho",
  aceiro: "Aceiro",
  conservacao: "Curva de nível e erosão",
  outro: "Outro",
};

/** Ordem no seletor: primeiro o capim, depois a estrutura. */
export const TIPOS: TipoManutencao[] = [
  "rocada", "adubacao", "calagem", "invasoras", "pragas", "ressemeadura", "reforma",
  "cerca", "agua", "cocho", "aceiro", "conservacao", "outro",
];

/** Tipos que mexem no capim (podem pedir a área tratada). */
export const TIPOS_DE_AREA = new Set<TipoManutencao>(["rocada", "adubacao", "calagem", "invasoras", "pragas", "ressemeadura", "reforma"]);

/** Intervalo comum, sugerido ao planejar (meses). */
export const REPETIR_SUGERIDO: Partial<Record<TipoManutencao, number>> = {
  rocada: 12,
  adubacao: 12,
  calagem: 24,
  aceiro: 12,
  cerca: 12,
  agua: 6,
};

export interface Manutencao {
  id: string;
  farm_id: string;
  paddock_id: string | null;
  pasto_nome: string;
  tipo: TipoManutencao;
  titulo: string | null;
  status: "a_fazer" | "feita" | "cancelada";
  prioridade: "normal" | "alta";
  data_prevista: string | null;
  data_feita: string | null;
  area_ha: number | null;
  custo: number | null;
  responsavel: string | null;
  observacao: string | null;
  repetir_meses: number | null;
  origem_id: string | null;
  created_by?: string | null;
  created_at?: string;
  editado_por?: string | null;
  editado_em?: string | null;
}

export const nomeManutencao = (m: Pick<Manutencao, "tipo" | "titulo">) =>
  m.titulo ? `${TIPO_LABEL[m.tipo]}: ${m.titulo}` : TIPO_LABEL[m.tipo];

// ---------------------------------------------------------------------------
// Situação de cada Pasto (cor no mapa)
// ---------------------------------------------------------------------------
export type Situacao = "atrasada" | "a_fazer" | "em_dia" | "reforma" | "sem_registro";

export const SITUACAO: Record<Situacao, { label: string; cor: string; texto: string }> = {
  atrasada: { label: "Atrasada", cor: "#C2462E", texto: "Tem manutenção com a data vencida" },
  a_fazer: { label: "A fazer", cor: "#E0A526", texto: "Tem manutenção marcada" },
  em_dia: { label: "Em dia", cor: "#4C9A5B", texto: "Nada pendente e cuidado nos últimos 12 meses" },
  reforma: { label: "Em reforma", cor: "#3F7FB5", texto: "Pasto marcado em reforma" },
  sem_registro: { label: "Sem cuidado no ano", cor: "#A7ADA6", texto: "Nada pendente e nada feito em 12 meses" },
};
export const ORDEM_SITUACAO: Situacao[] = ["atrasada", "a_fazer", "reforma", "em_dia", "sem_registro"];

/** Item pendente (manutenção a fazer ou tarefa ligada ao Pasto). */
export interface Pendente {
  key: string;
  origem: "manutencao" | "tarefa";
  paddockId: string | null;
  pastoNome: string;
  titulo: string;
  tipo?: TipoManutencao;
  data: string | null;
  prioridade: "normal" | "alta";
  responsavel: string | null;
  manutencao?: Manutencao;
}

/** Atraso em dias (positivo = vencida). */
export function atraso(p: { data: string | null }, ref: string): number | null {
  return p.data ? diasEntre(p.data, ref) : null;
}

export function situacaoDoPasto(
  pasto: { status: string },
  pendentes: Pendente[],
  ultimoCuidado: string | null,
  ref: string,
): Situacao {
  if (pendentes.some((p) => p.data && p.data < ref)) return "atrasada";
  if (pasto.status === "em_reforma") return "reforma";
  if (pendentes.length) return "a_fazer";
  if (ultimoCuidado && ultimoCuidado >= addDays(ref, -365)) return "em_dia";
  return "sem_registro";
}

/** Pendentes por ordem: vencidos primeiro, depois por data (sem data no fim), prioridade alta antes. */
export function ordenarPendentes(lista: Pendente[]): Pendente[] {
  return [...lista].sort((a, b) => {
    if (a.data !== b.data) {
      if (!a.data) return 1;
      if (!b.data) return -1;
      return a.data.localeCompare(b.data);
    }
    if (a.prioridade !== b.prioridade) return a.prioridade === "alta" ? -1 : 1;
    return a.pastoNome.localeCompare(b.pastoNome, "pt-BR");
  });
}

// ---------------------------------------------------------------------------
// Histórico: tudo o que aconteceu num Pasto, do mais novo para o mais velho
// ---------------------------------------------------------------------------
export type TipoEvento = "manutencao" | "produto" | "entrada" | "saida" | "medicao" | "tarefa";

export const EVENTO_LABEL: Record<TipoEvento, string> = {
  manutencao: "Manutenções",
  produto: "Produtos",
  entrada: "Entradas de lote",
  saida: "Saídas de lote",
  medicao: "Medições de capim",
  tarefa: "Tarefas",
};

export interface Evento {
  key: string;
  tipo: TipoEvento;
  data: string;
  paddockId: string | null;
  pastoNome: string;
  titulo: string;
  detalhe?: string;
  custo?: number | null;
  /** Manutenção feita, ou o equivalente do uso de produto (adubação, calagem...). */
  tipoManut?: TipoManutencao;
  /** Para editar (manutenção ou uso de produto). */
  ref?: unknown;
  autoria?: { created_by?: string | null; created_at?: string; editado_por?: string | null; editado_em?: string | null };
}

export function ordenarEventos(lista: Evento[]): Evento[] {
  return [...lista].sort((a, b) => b.data.localeCompare(a.data) || a.key.localeCompare(b.key));
}

/** Data do último cuidado (manutenção feita ou produto) de cada Pasto. */
export function ultimoCuidadoPorPasto(eventos: Evento[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of eventos) {
    if (!e.paddockId || (e.tipo !== "manutencao" && e.tipo !== "produto")) continue;
    const d = m.get(e.paddockId);
    if (!d || e.data > d) m.set(e.paddockId, e.data);
  }
  return m;
}

/** Uso de produto no Pasto conta como a manutenção equivalente. */
export const MANUT_DO_USO: Record<string, TipoManutencao> = {
  adubacao: "adubacao",
  calagem: "calagem",
  herbicida: "invasoras",
  inseticida: "pragas",
  semeadura: "ressemeadura",
  outro: "outro",
};

/** Última vez que cada tipo de manutenção foi feito no Pasto (manutenção ou produto). */
export function ultimaPorTipo(eventos: Evento[], paddockId: string): Partial<Record<TipoManutencao, string>> {
  const r: Partial<Record<TipoManutencao, string>> = {};
  for (const e of eventos) {
    if (e.paddockId !== paddockId || !e.tipoManut) continue;
    if (!r[e.tipoManut] || e.data > r[e.tipoManut]!) r[e.tipoManut] = e.data;
  }
  return r;
}

/** "há 3 meses", "há 12 dias", "há 1 ano e 2 meses". */
export function tempoDesde(d: string, ref: string): string {
  const dias = diasEntre(d, ref);
  if (dias <= 0) return "hoje";
  if (dias < 45) return `há ${dias} dia${dias > 1 ? "s" : ""}`;
  const meses = Math.round(dias / 30.44);
  if (meses < 12) return `há ${meses} meses`;
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  return `há ${anos} ano${anos > 1 ? "s" : ""}${resto ? ` e ${resto} ${resto > 1 ? "meses" : "mês"}` : ""}`;
}
