import { useState } from "react";
import { NavLink, Navigate, Outlet } from "react-router-dom";
import { LogOut, Menu, X } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useFarm } from "@/farm/FarmProvider";
import { FarmSelector } from "./FarmSelector";
import { FullScreenLoader } from "./FullScreenLoader";
import { Logo } from "./Logo";
import { NAV_ITEMS } from "./nav";
import { errorMessage } from "@/lib/errors";

export function AppLayout() {
  const { user, signOut } = useAuth();
  const { farms, loading, error } = useFarm();
  const [mobileOpen, setMobileOpen] = useState(false);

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

  const nav = (
    <nav className="flex flex-col gap-1">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === "/"}
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
              isActive ? "bg-campo-700 text-white" : "text-campo-100 hover:bg-campo-800"
            }`
          }
        >
          <Icon className="h-4 w-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      {/* Menu lateral (desktop) */}
      <aside className="hidden w-60 shrink-0 flex-col bg-campo-900 p-4 text-white md:flex">
        <Logo className="mb-6 px-1" />
        {nav}
      </aside>

      {/* Menu lateral (celular) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-campo-900 p-4 text-white">
            <div className="mb-6 flex items-center justify-between">
              <Logo />
              <button onClick={() => setMobileOpen(false)} aria-label="Fechar menu" className="rounded p-1 hover:bg-campo-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-stone-200 bg-white/90 px-4 py-2.5 backdrop-blur">
          <button className="rounded p-1.5 hover:bg-stone-100 md:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </button>
          <FarmSelector />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm text-stone-500 sm:inline">{user?.email}</span>
            <button onClick={signOut} className="btn-ghost px-2" title="Sair">
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
