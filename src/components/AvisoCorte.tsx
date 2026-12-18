import { TriangleAlert } from "lucide-react";
import { useCortes } from "@/lib/buscarTudo";

/** Faixa que aparece quando alguma leitura passou do teto e veio incompleta. */
export function AvisoCorte({ className = "" }: { className?: string }) {
  const cortes = useCortes();
  if (cortes.length === 0) return null;
  // A mesma tabela pode ser lida por várias consultas: mostra cada nome uma vez.
  const porNome = new Map<string, number>();
  for (const c of cortes) porNome.set(c.nome, Math.min(porNome.get(c.nome) ?? Infinity, c.teto));
  const fmt = (n: number) => n.toLocaleString("pt-BR");
  return (
    <div role="alert" className={`flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 ${className}`}>
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p>
        Dados incompletos: {[...porNome].map(([nome, teto]) => `${nome} (passou de ${fmt(teto)} linhas)`).join(", ")}. As telas e relatórios que usam
        esses dados estão mostrando só as primeiras linhas, e totais podem sair menores. Avise o suporte.
      </p>
    </div>
  );
}
