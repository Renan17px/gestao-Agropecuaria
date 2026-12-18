import type { FarmRole } from "./types";

/**
 * Permissões por área. A mesma regra está no banco (public.nivel_permissao);
 * o banco é quem manda, a tela só esconde o que a pessoa não pode usar.
 */
export type Area =
  | "rebanho"
  | "manejo"
  | "pastos"
  | "nutricao"
  | "confinamento"
  | "estoque"
  | "tarefas"
  | "financeiro"
  | "notas_fiscais"
  | "parceiros"
  | "relatorios"
  | "frete";

export type Nivel = "nenhum" | "ver" | "editar";
export type Permissoes = Partial<Record<Area, Nivel>>;

export interface AreaInfo {
  id: Area;
  label: string;
  descricao: string;
  /** Só dono e gerente podem ter (guarda chave de API e dados dos donos). */
  soGestor?: boolean;
}

export const AREAS: AreaInfo[] = [
  { id: "rebanho", label: "Rebanho", descricao: "Animais, lotes, pesagens, compras, vendas, perdas e mortes" },
  { id: "manejo", label: "Manejo", descricao: "Sanidade, reprodução, castração e sêmen" },
  { id: "pastos", label: "Pastos e rotação", descricao: "Mapa dos Pastos, rotação e medições de massa" },
  { id: "nutricao", label: "Nutrição", descricao: "Dietas e trato" },
  { id: "confinamento", label: "Confinamento", descricao: "Baias, leitura de cocho e trato do confinamento" },
  { id: "estoque", label: "Estoque", descricao: "Itens, entradas e saídas" },
  { id: "tarefas", label: "Tarefas", descricao: "Tarefas da equipe" },
  { id: "financeiro", label: "Financeiro", descricao: "Receitas, despesas, contas bancárias e resultado por lote" },
  { id: "notas_fiscais", label: "Notas fiscais", descricao: "Notas dos donos (só dono e gerente)", soGestor: true },
  { id: "parceiros", label: "Parceiros", descricao: "Compradores, fornecedores e prestadores" },
  { id: "relatorios", label: "Relatórios", descricao: "Relatórios e exportações" },
  { id: "frete", label: "Frete", descricao: "Caminhões, motoristas, fretes, diesel, comissões e gastos do caminhão" },
];

export const NIVEL_LABEL: Record<Nivel, string> = {
  nenhum: "Não vê",
  ver: "Só vê",
  editar: "Vê e mexe",
};

const PESO: Record<Nivel, number> = { nenhum: 0, ver: 1, editar: 2 };

/** Nível de uma pessoa numa área. Igual a public.nivel_permissao no banco. */
export function nivelArea(role: FarmRole | undefined, permissoes: Permissoes | null | undefined, area: Area): Nivel {
  if (!role) return "nenhum";
  if (role === "dono") return "editar";
  if (area === "notas_fiscais" && role !== "gerente") return "nenhum";
  const escolhido = permissoes?.[area];
  if (escolhido) return escolhido;
  if (role === "gerente") return "editar";
  if (area === "financeiro" || area === "notas_fiscais" || area === "frete") return "nenhum";
  return "editar";
}

export function pode(role: FarmRole | undefined, permissoes: Permissoes | null | undefined, area: Area, nivel: Exclude<Nivel, "nenhum">) {
  return PESO[nivelArea(role, permissoes, area)] >= PESO[nivel];
}

/** Permissões completas (todas as áreas) que valem hoje para o papel, para preencher a tela. */
export function permissoesEfetivas(role: FarmRole, permissoes: Permissoes | null | undefined): Record<Area, Nivel> {
  return Object.fromEntries(AREAS.map((a) => [a.id, nivelArea(role, permissoes, a.id)])) as Record<Area, Nivel>;
}

/** Modelos prontos para começar a escolha. */
export const MODELOS: { id: string; label: string; permissoes: Record<Area, Nivel> }[] = [
  {
    id: "vaqueiro",
    label: "Vaqueiro (lança no campo)",
    permissoes: {
      rebanho: "editar",
      manejo: "editar",
      pastos: "ver",
      nutricao: "editar",
      confinamento: "editar",
      estoque: "ver",
      tarefas: "editar",
      financeiro: "nenhum",
      notas_fiscais: "nenhum",
      parceiros: "nenhum",
      relatorios: "nenhum",
      frete: "nenhum",
    },
  },
  {
    id: "consulta",
    label: "Só consulta (vê tudo do campo, não mexe)",
    permissoes: {
      rebanho: "ver",
      manejo: "ver",
      pastos: "ver",
      nutricao: "ver",
      confinamento: "ver",
      estoque: "ver",
      tarefas: "ver",
      financeiro: "nenhum",
      notas_fiscais: "nenhum",
      parceiros: "ver",
      relatorios: "ver",
      frete: "nenhum",
    },
  },
  {
    id: "tudo",
    label: "Tudo, menos notas fiscais",
    permissoes: {
      rebanho: "editar",
      manejo: "editar",
      pastos: "editar",
      nutricao: "editar",
      confinamento: "editar",
      estoque: "editar",
      tarefas: "editar",
      financeiro: "editar",
      notas_fiscais: "nenhum",
      parceiros: "editar",
      relatorios: "ver",
      frete: "editar",
    },
  },
];
