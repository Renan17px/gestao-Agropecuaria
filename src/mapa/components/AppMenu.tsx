import { useEffect, useRef } from "react";
import { NavLink } from "react-router-dom";
import { X } from "lucide-react";
import { NAV_ITEMS } from "@/components/nav";
import { useAuth } from "@/auth/AuthProvider";
import { APP_NAME } from "@/lib/config";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";

/** Menu do app aberto a partir do mapa (o mapa não usa o menu lateral fixo). */
export function AppMenu({ open, onClose }: { open: boolean; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { user, signOut } = useAuth();
  const { current } = useFarm();
  // Mesmo filtro do menu lateral: itens de gestor só para dono e gerente.
  const items = NAV_ITEMS.filter((i) => !i.gestor || canManageMembers(current?.role));

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label="Menu"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="mapa m-0 h-dvh max-h-none w-[280px] max-w-[85vw] bg-papel p-0 text-tinta shadow-[var(--painel-sombra)] backdrop:bg-tinta/30"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <p className="text-[16px] font-semibold">{APP_NAME}</p>
          <button type="button" className="btn btn-leve btn-icone -mr-2" aria-label="Fechar menu" onClick={onClose}>
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <nav aria-label="Seções" className="flex flex-col px-2">
          {items.map(({ to, label, icon: Icon, breve }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={onClose}
              className={({ isActive }) =>
                `flex min-h-10 items-center gap-3 rounded-lg px-3 text-[14px] ${isActive ? "bg-nevoa font-semibold" : "hover:bg-nevoa/70"}`
              }
            >
              <Icon className="h-4 w-4" aria-hidden />
              <span className="flex-1">{label}</span>
              {breve && <span className="text-[12px] text-tinta-suave">em breve</span>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto border-t border-nevoa px-4 py-3">
          <p className="truncate text-[12px] text-tinta-suave">{user?.email}</p>
          <button type="button" className="btn btn-leve -ml-3 mt-1" onClick={signOut}>
            Sair
          </button>
        </div>
      </div>
    </dialog>
  );
}
