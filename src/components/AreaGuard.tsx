import type { ReactNode } from "react";
import { Eye, Lock } from "lucide-react";
import { usePode } from "@/farm/FarmProvider";
import { EmptyState } from "./ui";
import { AREAS, type Area } from "@/lib/permissoes";

/**
 * Protege uma tela pela permissão da área.
 * - Não vê: mostra o aviso no lugar da tela.
 * - Só vê: mostra a tela com uma faixa e esconde os botões de lançar e mudar.
 *   O banco bloqueia de qualquer jeito; esconder é só para não confundir.
 */
export function AreaGuard({ area, children }: { area: Area; children: ReactNode }) {
  const pode = usePode();
  const nome = AREAS.find((a) => a.id === area)?.label ?? "esta área";

  if (!pode.ver(area))
    return (
      <div className="mx-auto max-w-xl">
        <EmptyState
          icon={<Lock className="h-9 w-9" />}
          title={`Você não tem acesso a ${nome}`}
          text="Peça ao dono da fazenda para liberar em Configurações, na parte Equipe."
        />
      </div>
    );

  // Relatórios só leem: não há o que esconder.
  if (!pode.editar(area) && area !== "relatorios")
    return (
      <div data-so-ver="">
        <p className="mx-auto mb-4 flex max-w-6xl items-center gap-2 rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-700">
          <Eye className="h-4 w-4 shrink-0" aria-hidden />
          Você pode só ver {nome}. Para lançar ou mudar algo, peça ao dono da fazenda.
        </p>
        {children}
      </div>
    );

  return <>{children}</>;
}
