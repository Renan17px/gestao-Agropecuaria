import { Link } from "react-router-dom";
import { ArrowLeftRight } from "lucide-react";
import { APP_NAME } from "@/lib/config";

export type Site = "agro" | "transportes";

const NOME: Record<Site, string> = { agro: "Agropecuária", transportes: "Transportes" };

/**
 * Marca no topo do menu. Com `alternar`, vira um link para o outro site
 * (Agropecuária <-> Transportes), que usam a mesma conta e o mesmo banco.
 */
export function Logo({ className = "", site = "agro", alternar = false }: { className?: string; site?: Site; alternar?: boolean }) {
  const conteudo = (
    <>
      <img src="/marca/kn3-marca.webp" alt="" className="h-8 w-auto" />
      <span className="sr-only">{APP_NAME}</span>
      <span aria-hidden="true" className="text-base font-semibold tracking-tight">{NOME[site]}</span>
    </>
  );
  if (!alternar) return <div className={`flex items-center gap-2.5 ${className}`}>{conteudo}</div>;
  const outro: Site = site === "agro" ? "transportes" : "agro";
  return (
    <Link
      to={outro === "agro" ? "/" : "/transportes"}
      title={`Ir para ${NOME[outro]}`}
      aria-label={`${NOME[site]}. Ir para ${NOME[outro]}`}
      className={`group flex items-center gap-2.5 rounded-md py-1 transition hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ouro ${className}`}
    >
      {conteudo}
      <ArrowLeftRight aria-hidden="true" className="ml-auto h-4 w-4 text-stone-500 transition group-hover:text-ouro" />
    </Link>
  );
}
