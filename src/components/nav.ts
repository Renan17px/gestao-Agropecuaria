import {
  ArrowLeftRight,
  Beef,
  CircleOff,
  FileBarChart,
  FileText,
  Handshake,
  Home,
  Layers,
  ListChecks,
  Map,
  Package,
  RefreshCw,
  Settings,
  Stethoscope,
  UserCog,
  Wallet,
  Wheat,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Só aparece para dono e gerente. */
  gestor?: boolean;
  /** Só aparece para o administrador da plataforma. */
  admin?: boolean;
  breve?: boolean;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  { items: [{ to: "/", label: "Painel", icon: Home }] },
  {
    label: "Rebanho",
    items: [
      { to: "/animais", label: "Animais", icon: Beef },
      { to: "/lotes", label: "Lotes", icon: Layers },
      { to: "/manejo", label: "Manejo", icon: Stethoscope },
      { to: "/movimentacoes", label: "Movimentações", icon: ArrowLeftRight },
      { to: "/perdas-e-mortes", label: "Perdas e mortes", icon: CircleOff },
    ],
  },
  {
    label: "Pasto",
    items: [
      { to: "/mapa", label: "Pastos", icon: Map },
      { to: "/rotacao", label: "Rotação", icon: RefreshCw },
    ],
  },
  {
    label: "Nutrição",
    items: [
      { to: "/nutricao", label: "Dietas e trato", icon: Wheat },
      { to: "/estoque", label: "Estoque", icon: Package },
    ],
  },
  {
    label: "Gestão",
    items: [
      { to: "/tarefas", label: "Tarefas", icon: ListChecks },
      { to: "/financeiro", label: "Financeiro", icon: Wallet, gestor: true },
      { to: "/notas-fiscais", label: "Notas fiscais", icon: FileText, gestor: true },
      { to: "/parceiros", label: "Parceiros", icon: Handshake },
      { to: "/relatorios", label: "Relatórios", icon: FileBarChart },
    ],
  },
  {
    items: [
      { to: "/configuracoes", label: "Configurações", icon: Settings },
      { to: "/usuarios", label: "Usuários", icon: UserCog, admin: true },
    ],
  },
];

// Mantido para quem importava a lista plana.
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
