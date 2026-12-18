// Navegação do celular: barra fixa embaixo, ao alcance do polegar, com os
// atalhos do dia a dia e um botão "Menu" que abre todas as áreas numa folha.
// No computador nada disso aparece (o menu lateral continua igual).
import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Beef, Home, LayoutGrid, LogOut, Map, Stethoscope, X, type LucideIcon } from "lucide-react";
import { NAV_GROUPS, type NavItem } from "./nav";
import { Logo } from "./Logo";

/** Atalhos fixos da barra (aparecem só se a pessoa pode ver a área). */
const ATALHOS: Array<{ to: string; label: string; icon: LucideIcon }> = [
  { to: "/", label: "Painel", icon: Home },
  { to: "/animais", label: "Animais", icon: Beef },
  { to: "/manejo", label: "Manejo", icon: Stethoscope },
  { to: "/mapa", label: "Pastos", icon: Map },
];

export function BarraCelular({
  visivel,
  menuAberto,
  setMenuAberto,
  email,
  sair,
  alternarSite,
}: {
  visivel: (i: NavItem) => boolean;
  menuAberto: boolean;
  setMenuAberto: (v: boolean) => void;
  email?: string;
  sair: () => void;
  alternarSite: boolean;
}) {
  const { pathname } = useLocation();
  const todos = NAV_GROUPS.flatMap((g) => g.items);
  const atalhos = ATALHOS.filter((a) => {
    const item = todos.find((i) => i.to === a.to);
    return !item || visivel(item);
  });
  // A aba "Menu" fica acesa quando a tela atual não é um dos atalhos.
  const emAtalho = atalhos.some((a) => (a.to === "/" ? pathname === "/" : pathname.startsWith(a.to)));

  // Fecha a folha ao trocar de tela.
  useEffect(() => setMenuAberto(false), [pathname, setMenuAberto]);

  return (
    <>
      <nav
        aria-label="Atalhos"
        className="barra-celular fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-black text-white md:hidden print:hidden"
      >
        <ul className="mx-auto flex max-w-md">
          {atalhos.map(({ to, label, icon: Icon }) => (
            <li key={to} className="flex-1">
              <NavLink to={to} end={to === "/"} className="barra-item">
                <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            </li>
          ))}
          <li className="flex-1">
            <button
              type="button"
              className={`barra-item w-full ${!emAtalho || menuAberto ? "active" : ""}`}
              aria-expanded={menuAberto}
              onClick={() => setMenuAberto(!menuAberto)}
            >
              <LayoutGrid className="h-[22px] w-[22px]" aria-hidden="true" />
              <span>Menu</span>
            </button>
          </li>
        </ul>
      </nav>

      {menuAberto && (
        <MenuCompleto visivel={visivel} fechar={() => setMenuAberto(false)} email={email} sair={sair} alternarSite={alternarSite} />
      )}
    </>
  );
}

function MenuCompleto({
  visivel,
  fechar,
  email,
  sair,
  alternarSite,
}: {
  visivel: (i: NavItem) => boolean;
  fechar: () => void;
  email?: string;
  sair: () => void;
  alternarSite: boolean;
}) {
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
      <div ref={ref} className="folha menu-celular absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-2xl bg-black text-white">
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <Logo alternar={alternarSite} className="px-1" />
          <button onClick={fechar} aria-label="Fechar menu" className="grid h-11 w-11 place-items-center rounded-full text-stone-400 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-3">
          {NAV_GROUPS.map((g, gi) => {
            const itens = g.items.filter(visivel);
            if (itens.length === 0) return null;
            return (
              <section key={gi} className="mt-3">
                {g.label && <h2 className="mb-1 px-2 text-xs font-medium text-stone-500">{g.label}</h2>}
                <ul className="grid grid-cols-2 gap-1">
                  {itens.map(({ to, label, icon: Icon }) => (
                    <li key={to}>
                      <NavLink
                        to={to}
                        end={to === "/"}
                        onClick={fechar}
                        className={({ isActive }) =>
                          `flex min-h-12 items-center gap-3 rounded-lg px-3 text-[0.9375rem] transition ${
                            isActive ? "bg-white/[0.09] text-ouro-claro" : "text-stone-200 active:bg-white/[0.06]"
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <Icon className={`h-5 w-5 shrink-0 ${isActive ? "text-ouro" : "text-stone-500"}`} aria-hidden="true" />
                            <span className="min-w-0 leading-tight">{label}</span>
                          </>
                        )}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="flex items-center gap-3 border-t border-white/10 px-5 py-3">
          <span className="min-w-0 flex-1 truncate text-sm text-stone-400">{email}</span>
          <button onClick={sair} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-stone-200 hover:bg-white/10">
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}
