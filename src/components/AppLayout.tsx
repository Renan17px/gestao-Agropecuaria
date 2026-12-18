import { useCallback, useState } from "react";
import { NavLink, Navigate, Outlet } from "react-router-dom";
import { LogOut } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { FarmSelector } from "./FarmSelector";
import { FullScreenLoader } from "./FullScreenLoader";
import { Logo } from "./Logo";
import { AvisoCorte } from "./AvisoCorte";
import { AutoresProvider } from "./QuemFez";
import { NAV_GROUPS, type NavItem } from "./nav";
import { BarraCelular } from "./BarraCelular";
import { useTabelasEmCartao } from "./tabelaCelular";
import { useIsAdmin } from "@/admin/api";
import { errorMessage } from "@/lib/errors";

export function AppLayout() {
  const { user, signOut } = useAuth();
  const { farms, loading, error } = useFarm();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isAdmin } = useIsAdmin();
  const pode = usePode();
  const [conteudo, setConteudo] = useState<HTMLElement | null>(null);
  useTabelasEmCartao(conteudo);
  const fecharOuAbrir = useCallback((v: boolean) => setMobileOpen(v), []);

  if (loading) return <FullScreenLoader />;
  if (error)
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="card max-w-md text-center">
          <p className="font-medium">Não foi possível carregar suas fazendas.</p>
          <p className="mt-1 text-sm text-stone-500">{errorMessage(error)}</p>
        </div>
      </div>
    );
  if (farms.length === 0) return <Navigate to="/nova-fazenda" replace />;


  const visivel = (i: NavItem) => (!i.area || pode.ver(i.area)) && (!i.admin || isAdmin);

  const nav = (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto pb-4" aria-label="Menu principal">
      {NAV_GROUPS.map((g, gi) => {
        const items = g.items.filter(visivel);
        if (items.length === 0) return null;
        return (
          <div key={gi}>
            {g.label && <p className="mb-1.5 px-3 text-xs font-medium text-stone-500">{g.label}</p>}
            <ul className="flex flex-col gap-0.5">
              {items.map(({ to, label, icon: Icon, breve }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={to === "/"}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 rounded-md px-3 py-1.5 text-sm transition ${
                        isActive ? "bg-white/[0.07] text-ouro-claro" : "text-stone-300 hover:bg-white/[0.04] hover:text-white"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-ouro" aria-hidden="true" />}
                        <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-ouro" : "text-stone-500 group-hover:text-stone-300"}`} />
                        <span className="flex-1">{label}</span>
                        {breve && <span className="text-[0.6875rem] text-stone-500">em breve</span>}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      {/* Menu lateral (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-black px-3 pt-5 text-white md:flex print:hidden">
        <Logo className="mb-7 px-2" alternar={pode.ver("frete")} />
        {nav}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="topo-app sticky top-0 z-20 flex items-center gap-3 border-b border-stone-300/60 bg-cal/90 px-4 py-2.5 backdrop-blur print:hidden">
          <img src="/marca/kn3-marca.webp" alt="" className="h-7 w-auto rounded bg-black p-0.5 md:hidden" />
          <FarmSelector />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm text-stone-500 sm:inline">{user?.email}</span>
            <button onClick={() => signOut()} className="btn-ghost hidden px-2 md:inline-flex" title="Sair deste aparelho">
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </header>
        <main ref={setConteudo} className="conteudo-app min-w-0 flex-1 px-4 pt-5 md:px-8 md:py-8">
          <AvisoCorte className="mb-4 print:hidden" />
          <AutoresProvider>
            <Outlet />
          </AutoresProvider>
        </main>
      </div>

      <BarraCelular
        visivel={visivel}
        menuAberto={mobileOpen}
        setMenuAberto={fecharOuAbrir}
        email={user?.email}
        sair={() => signOut()}
        alternarSite={pode.ver("frete")}
      />
    </div>
  );
}
