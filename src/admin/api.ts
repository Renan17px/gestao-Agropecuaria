import { useQuery } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { depsFuncao } from "@/lib/db";
import { invocarComSessao } from "@/lib/funcoes";

export interface Usuario {
  id: string;
  email: string;
  nome: string | null;
  criado_em: string;
  ultimo_acesso: string | null;
  desativado: boolean;
  admin: boolean;
  fazendas: { nome: string; papel: string }[];
}

/** Quem está logado é administrador da plataforma? */
export function useIsAdmin() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["is-platform-admin", user?.id],
    enabled: !!user,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("is_platform_admin");
      if (error) throw error;
      return data === true;
    },
  });
  return { isAdmin: q.data === true, loading: q.isLoading };
}

/** Chama a função admin-usuarios no servidor e devolve a mensagem de erro dela, se houver. */
export async function adminUsuarios<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await invocarComSessao("admin-usuarios", body, depsFuncao);
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const msg = await error.context
        .json()
        .then((j: { error?: string }) => j.error)
        .catch(() => null);
      throw new Error(msg || "Não foi possível falar com o servidor.");
    }
    throw new Error("Não foi possível falar com o servidor. Confira a internet e tente de novo.");
  }
  return data as T;
}

/** Senha provisória legível: sem letras que se confundem (l, 1, O, 0). */
export function gerarSenha(): string {
  const letras = "abcdefghjkmnpqrstuvwxyz";
  const maiusc = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const num = "23456789";
  const pick = (s: string, n: number) => {
    const buf = new Uint32Array(n);
    crypto.getRandomValues(buf);
    return Array.from(buf, (x) => s[x % s.length]).join("");
  };
  return `${pick(maiusc, 1)}${pick(letras, 4)}-${pick(num, 4)}-${pick(letras, 3)}`;
}
