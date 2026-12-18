import { useEffect, useState } from "react";
import { NavLink, Navigate, Outlet } from "react-router-dom";
import { Building2, CalendarRange, IdCard, LogOut, Wallet, Menu, Route as Rota, Truck, Wrench, X, type LucideIcon } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { FarmSelector } from "@/components/FarmSelector";
import { FullScreenLoader } from "@/components/FullScreenLoader";
import { Logo } from "@/components/Logo";
import { AvisoCorte } from "@/components/AvisoCorte";
import { AutoresProvider } from "@/components/QuemFez";
import { errorMessage } from "@/lib/errors";

const ITENS: { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: "/transportes", label: "Resumo do mês", icon: CalendarRange, end: true },
  { to: "/transportes/fretes", label: "Fretes", icon: Rota },
  { to: "/transportes/caminhoes", label: "Caminhões", icon: Truck },
  { to: "/transportes/motoristas", label: "Motoristas", icon: IdCard },
  { to: "/transportes/gastos", label: "Gastos do caminhão", icon: Wrench },
  { to: "/transportes/financeiro", label: "Financeiro", icon: Wallet },
];

/**
 * Site de Transportes: mesma conta e mesmo banco da Agropecuária, mas com
 * menu, cores e fonte próprios (estilo "placa de rodovia" do protótipo).
 */
export function TransportesLayout() {
  const { user, signOut } = useAuth();
  const { farms, loading, error } = useFarm();
  const pode = usePode();
  const [menuAberto, setMenuAberto] = useState(false);

  useEffect(() => {
    const antes = document.title;
    document.title = "Transportes";
    return () => { document.title = antes; };
  }, []);

  if (loading) return <FullScreenLoader />;
  if (error)
    return (
      <div className="tema-transportes flex min-h-screen items-center justify-center p-6">
        <div className="card max-w-md text-center">
          <p className="font-medium">Não foi possível carregar sua conta.</p>
          <p className="mt-1 text-sm text-stone-500">{errorMessage(error)}</p>
        </div>
      </div>
    );
  if (farms.length === 0) return <Navigate to="/nova-fazenda" replace />;
  if (!pode.ver("frete")) return <Navigate to="/" replace />;

  const menu = (
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto pb-4" aria-label="Menu de transportes">
      {ITENS.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={() => setMenuAberto(false)}
          className={({ isActive }) => `menu-item ${isActive ? "ativo" : ""}`}
        >
          <Icon className="h-[1.125rem] w-[1.125rem] shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );

  const rodape = (
    <div className="border-t border-white/10 px-3 py-4 text-sm">
      <p className="truncate text-[#aeb8b3]" title={user?.email ?? ""}>{user?.email}</p>
      <button onClick={() => signOut()} className="mt-2 inline-flex items-center gap-2 font-semibold text-[#d9dedb] hover:text-white">
        <LogOut className="h-4 w-4" aria-hidden="true" /> Sair
      </button>
    </div>
  );

  return (
    <div className="tema-transportes flex min-h-screen">
      <aside className="menu-transportes sticky top-0 hidden h-screen w-60 shrink-0 flex-col px-3 pt-6 md:flex print:hidden">
        <Logo site="transportes" alternar className="mb-8 px-2" />
        {menu}
        {rodape}
      </aside>

      {menuAberto && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMenuAberto(false)} />
          <aside className="menu-transportes absolute inset-y-0 left-0 flex w-72 flex-col px-3 pt-4">
            <div className="mb-6 flex items-center justify-between">
              <Logo site="transportes" alternar className="mr-2 flex-1 px-1" />
              <button onClick={() => setMenuAberto(false)} aria-label="Fechar menu" className="rounded p-1 text-[#aeb8b3] hover:bg-white/10">
                <X className="h-5 w-5" />
              </button>
            </div>
            {menu}
            {rodape}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`sticky top-0 z-20 flex items-center gap-3 border-b border-[#cbd1cb] bg-cal/95 px-4 py-2.5 backdrop-blur print:hidden ${farms.length > 1 ? "" : "md:hidden"}`}>
          <button className="rounded p-1.5 hover:bg-stone-900/5 md:hidden" onClick={() => setMenuAberto(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </button>
          {farms.length > 1 ? <FarmSelector icone={Building2} titulo="Suas empresas" criar={false} /> : <span className="font-bold md:hidden">Transportes</span>}
        </header>
        <main className="flex-1 px-4 py-6 md:px-10 md:py-9">
          <AvisoCorte className="mb-4 print:hidden" />
          <AutoresProvider>
            <Outlet />
          </AutoresProvider>
        </main>
      </div>
    </div>
  );
}
