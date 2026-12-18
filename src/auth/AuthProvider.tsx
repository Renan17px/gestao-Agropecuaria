import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { limparCorte } from "@/lib/buscarTudo";
import { deveLimparCache, sair, type EscopoSaida, type ResultadoSaida } from "./sair";

interface AuthState {
  session: Session | null;
  user: User | null;
  loading: boolean;
  /** Sai da conta. Sem argumento, sai só deste aparelho. */
  signOut: (escopo?: EscopoSaida) => Promise<ResultadoSaida>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    // Assina antes de ler a sessão para não perder eventos.
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      // Saída vinda de outro aparelho ou token vencido: não deixa dados na tela.
      if (deveLimparCache(event)) {
        qc.clear();
        limparCorte();
      }
      setSession(s);
      setLoading(false);
    });
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      setSession(s);
      setLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);

  const value: AuthState = {
    session,
    user: session?.user ?? null,
    loading,
    signOut: (escopo = "local") =>
      sair(escopo, {
        auth: supabase.auth,
        limparCache: () => {
          qc.clear();
          limparCorte();
        },
      }),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth fora do AuthProvider");
  return ctx;
}
