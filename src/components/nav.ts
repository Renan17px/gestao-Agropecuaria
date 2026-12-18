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
  Truck,
  UserCog,
  Warehouse,
  Wallet,
  Wheat,
  type LucideIcon,
} from "lucide-react";
import type { Area } from "@/lib/permissoes";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Só aparece para quem pode ao menos ver esta área. */
  area?: Area;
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
      { to: "/animais", label: "Animais", icon: Beef, area: "rebanho" },
      { to: "/lotes", label: "Lotes", icon: Layers, area: "rebanho" },
      { to: "/manejo", label: "Manejo", icon: Stethoscope, area: "manejo" },
      { to: "/movimentacoes", label: "Movimentações", icon: ArrowLeftRight, area: "rebanho" },
      { to: "/perdas-e-mortes", label: "Perdas e mortes", icon: CircleOff, area: "rebanho" },
    ],
  },
  {
    label: "Pasto",
    items: [
      { to: "/mapa", label: "Pastos", icon: Map, area: "pastos" },
      { to: "/rotacao", label: "Rotação", icon: RefreshCw, area: "pastos" },
    ],
  },
  {
    label: "Nutrição",
    items: [
      { to: "/confinamento", label: "Confinamento", icon: Warehouse, area: "confinamento" },
      { to: "/nutricao", label: "Dietas e trato", icon: Wheat, area: "nutricao" },
      { to: "/estoque", label: "Estoque", icon: Package, area: "estoque" },
    ],
  },
  {
    label: "Gestão",
    items: [
      { to: "/tarefas", label: "Tarefas", icon: ListChecks, area: "tarefas" },
      { to: "/financeiro", label: "Financeiro", icon: Wallet, area: "financeiro" },
      { to: "/notas-fiscais", label: "Notas fiscais", icon: FileText, area: "notas_fiscais" },
      { to: "/parceiros", label: "Parceiros", icon: Handshake, area: "parceiros" },
      { to: "/relatorios", label: "Relatórios", icon: FileBarChart, area: "relatorios" },
    ],
  },
  {
    label: "Transporte",
    items: [{ to: "/frete", label: "Frete", icon: Truck, area: "frete" }],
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
