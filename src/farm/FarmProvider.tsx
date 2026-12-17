import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import type { FarmRole, MyFarm } from "@/lib/types";
import { useLocalStorage } from "@/lib/useLocalStorage";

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
    .select("role, farms!inner(id, name, city, state, created_at)")
    .eq("user_id", userId);
  if (error) throw error;
  type Row = { role: FarmRole; farms: Omit<MyFarm, "role"> };
  return ((data ?? []) as unknown as Row[])
    .map((r) => ({ ...r.farms, role: r.role }))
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
