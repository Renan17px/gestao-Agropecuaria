import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import type { FarmRole, MyFarm } from "@/lib/types";
import { useLocalStorage } from "@/lib/useLocalStorage";
import { pode, type Area, type Permissoes } from "@/lib/permissoes";
import { limparCorte } from "@/lib/buscarTudo";

interface FarmState {
  farms: MyFarm[];
  current: MyFarm | null;
  loading: boolean;
  error: unknown;
  selectFarm: (id: string) => void;
  refresh: () => Promise<void>;
}

const FarmContext = createContext<FarmState | null>(null);

async function fetchMyFarms(userId: string): Promise<MyFarm[]> {
  // O RLS já limita às fazendas em que sou membro; o filtro por user_id
  // pega só o MEU papel em cada uma.
  const { data, error } = await supabase
    .from("farm_members")
    .select("role, permissoes, farms!inner(id, name, city, state, created_at)")
    .eq("user_id", userId);
  if (error) throw error;
  type Row = { role: FarmRole; permissoes: Permissoes | null; farms: Omit<MyFarm, "role" | "permissoes"> };
  return ((data ?? []) as unknown as Row[])
    .map((r) => ({ ...r.farms, role: r.role, permissoes: r.permissoes ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

export function FarmProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useLocalStorage<string | null>(
    user ? `fazenda-atual:${user.id}` : "fazenda-atual",
    null,
  );

  const q = useQuery({
    queryKey: ["my-farms", user?.id],
    queryFn: () => fetchMyFarms(user!.id),
    enabled: !!user,
  });

  const farms = q.data ?? [];
  const current = useMemo(
    () => farms.find((f) => f.id === selectedId) ?? farms[0] ?? null,
    [farms, selectedId],
  );

  useEffect(() => {
    if (current && current.id !== selectedId) setSelectedId(current.id);
  }, [current, selectedId, setSelectedId]);

  const value: FarmState = {
    farms,
    current,
    loading: q.isLoading,
    error: q.error,
    selectFarm: (id) => {
      setSelectedId(id);
      // Dados de outra fazenda não podem ficar em cache visível.
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== "my-farms" });
      limparCorte();
    },
    refresh: async () => {
      await qc.invalidateQueries({ queryKey: ["my-farms"] });
    },
  };

  return <FarmContext.Provider value={value}>{children}</FarmContext.Provider>;
}

export function useFarm() {
  const ctx = useContext(FarmContext);
  if (!ctx) throw new Error("useFarm fora do FarmProvider");
  return ctx;
}

/** O que eu posso na fazenda atual: pode.ver("financeiro"), pode.editar("manejo"). */
export function usePode() {
  const { current } = useFarm();
  const role = current?.role;
  const perms = current?.permissoes;
  return {
    ver: (area: Area) => pode(role, perms, area, "ver"),
    editar: (area: Area) => pode(role, perms, area, "editar"),
  };
}
