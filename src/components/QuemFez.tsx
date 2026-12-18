import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useMembers } from "@/lib/db";
import { linhasQuemFez, nomeAutor, type Autoria } from "@/lib/autoria";

/**
 * Nomes da equipe da fazenda atual, para mostrar quem lançou ou editou cada
 * registro. Fica no AppLayout para que cada linha de histórico não precise
 * buscar a equipe de novo.
 */
const AutoresCtx = createContext<{ nomes: Map<string, string | null>; eu: string | null; pronto: boolean }>({
  nomes: new Map(),
  eu: null,
  pronto: false,
});

export function AutoresProvider({ children }: { children: ReactNode }) {
  const membros = useMembers();
  const { user } = useAuth();
  const valor = useMemo(
    () => ({
      nomes: new Map((membros.data ?? []).map((m) => [m.user_id, m.full_name])),
      eu: user?.id ?? null,
      pronto: membros.isSuccess,
    }),
    [membros.data, membros.isSuccess, user?.id],
  );
  return <AutoresCtx.Provider value={valor}>{children}</AutoresCtx.Provider>;
}

/** Para telas que montam o texto do jeito delas (ex.: cartões, dicas). */
export function useQuemFez() {
  const { nomes, eu, pronto } = useContext(AutoresCtx);
  return {
    linhas: (row: Autoria) => (pronto ? linhasQuemFez(row, nomes, eu) : { lancou: null, editou: null }),
    nome: (id: string | null | undefined) => (pronto && id ? nomeAutor(id, nomes, eu) : null),
  };
}

/**
 * Linha pequena embaixo da data de um histórico: quem lançou e, se alguém
 * mudou depois, quem editou e quando. prefixo="Cadastrado" vira
 * "Cadastrado por Ana" (para fichas de animal, lote etc.).
 */
export function QuemFez({ row, className = "", prefixo = "" }: { row: Autoria; className?: string; prefixo?: string }) {
  const l = useQuemFez().linhas(row);
  const lancou = l.lancou && prefixo ? `${prefixo} ${l.lancou}` : l.lancou;
  const editou = l.editou;
  if (!lancou && !editou) return null;
  return (
    <span className={`mt-0.5 block text-xs font-normal text-stone-500 ${className}`}>
      {lancou && <span className="block">{lancou}</span>}
      {editou && <span className="block italic">{editou}</span>}
    </span>
  );
}
