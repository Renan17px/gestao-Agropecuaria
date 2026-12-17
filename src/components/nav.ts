import { Home, Map, RefreshCw, Layers, Beef, Wallet, Settings, type LucideIcon } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Início", icon: Home },
  { to: "/mapa", label: "Mapa", icon: Map },
  { to: "/rotacao", label: "Rotação", icon: RefreshCw },
  { to: "/lotes", label: "Lotes", icon: Layers },
  { to: "/animais", label: "Animais", icon: Beef },
  { to: "/financeiro", label: "Financeiro", icon: Wallet },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
];
