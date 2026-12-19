// Navegação do Transportes no celular: barra cor de asfalto embaixo, ao alcance
// do polegar. No meio, "Lançar" como uma placa amarela (a ação mais usada).
// O resto (caminhões, motoristas, gastos, trocar de site, sair) fica no Menu.
import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { CalendarRange, LayoutGrid, LogOut, Plus, Route as Rota, Wallet, X, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/Logo";

export type ItemTransporte = { to: string; label: string; icon: LucideIcon; end?: boolean };

const ATALHOS: ItemTransporte[] = [
  { to: "/transportes", label: "Resumo", icon: CalendarRange, end: true },
  { to: "/transportes/fretes", label: "Fretes", icon: Rota },
];
const ATALHOS_DIREITA: ItemTransporte[] = [{ to: "/transportes/financeiro", label: "Financeiro", icon: Wallet }];

export function BarraTransportes({
  itens,
  podeLancar,
  menuAberto,
  setMenuAberto,
  email,
  sair,
}: {
  itens: ItemTransporte[];
  podeLancar: boolean;
  menuAberto: boolean;
  setMenuAberto: (v: boolean) => void;
  email?: string;
  sair: () => void;
}) {
  const { pathname } = useLocation();
  useEffect(() => setMenuAberto(false), [pathname, setMenuAberto]);

  // "Fretes" não acende quando a tela é o formulário de lançar (a placa acende).
  const lancando = pathname === "/transportes/fretes/novo";
  const noMenu = !lancando && ![...ATALHOS, ...ATALHOS_DIREITA].some((a) =>
    a.end ? pathname === a.to : pathname.startsWith(a.to),
  );

  const link = ({ to, label, icon: Icon, end }: ItemTransporte) => (
    <li key={to} className="flex-1">
      <NavLink
        to={to}
        end={end}
        className={({ isActive }) => `barra-estrada ${isActive && !(lancando && to === "/transportes/fretes") ? "ativo" : ""}`}
      >
        <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
        <span>{label}</span>
      </NavLink>
    </li>
  );

  return (
    <>
      <nav aria-label="Atalhos" className="barra-celular barra-transportes fixed inset-x-0 bottom-0 z-30 md:hidden print:hidden">
        <ul className="mx-auto flex max-w-md items-stretch">
          {ATALHOS.map(link)}
          {podeLancar && (
            <li className="flex-1">
              <NavLink to="/transportes/fretes/novo" className={`barra-estrada barra-lancar ${lancando ? "ativo" : ""}`}>
                <span className="placa-lancar" aria-hidden="true"><Plus className="h-6 w-6" strokeWidth={2.5} /></span>
                <span>Lançar frete</span>
              </NavLink>
            </li>
          )}
          {ATALHOS_DIREITA.map(link)}
          <li className="flex-1">
            <button
              type="button"
              className={`barra-estrada w-full ${noMenu || menuAberto ? "ativo" : ""}`}
              aria-expanded={menuAberto}
              onClick={() => setMenuAberto(!menuAberto)}
            >
              <LayoutGrid className="h-[22px] w-[22px]" aria-hidden="true" />
              <span>Menu</span>
            </button>
          </li>
        </ul>
      </nav>
      {menuAberto && <Folha itens={itens} fechar={() => setMenuAberto(false)} email={email} sair={sair} />}
    </>
  );
}

function Folha({ itens, fechar, email, sair }: { itens: ItemTransporte[]; fechar: () => void; email?: string; sair: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [fechar]);

  return (
    <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="absolute inset-0 bg-black/60" onClick={fechar} />
      <div ref={ref} className="folha menu-celular menu-transportes absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-xl">
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <Logo site="transportes" alternar className="mr-2 flex-1 px-1" />
          <button onClick={fechar} aria-label="Fechar menu" className="grid h-11 w-11 place-items-center rounded-full text-[#aeb8b3] hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Menu de transportes">
          <ul className="flex flex-col gap-0.5">
            {itens.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink to={to} end={end} onClick={fechar} className={({ isActive }) => `menu-item min-h-12 ${isActive ? "ativo" : ""}`}>
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-3 border-t border-white/10 px-5 py-3">
          <span className="min-w-0 flex-1 truncate text-sm text-[#aeb8b3]">{email}</span>
          <button onClick={sair} className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-semibold text-[#d9dedb] hover:bg-white/10">
            <LogOut className="h-4 w-4" aria-hidden="true" /> Sair
          </button>
        </div>
      </div>
    </div>
  );
}
