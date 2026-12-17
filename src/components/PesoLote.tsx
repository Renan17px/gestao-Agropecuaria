// Escolha entre peso médio e peso total dos lotes. Fica salva no navegador e
// vale para a lista de lotes e para a ficha do lote.
import { useLocalStorage } from "@/lib/useLocalStorage";

export type ModoPeso = "medio" | "total";

export const useModoPeso = () => useLocalStorage<ModoPeso>("lote-modo-peso", "medio");

export function AlternarPeso({ value, onChange, className = "" }: { value: ModoPeso; onChange: (v: ModoPeso) => void; className?: string }) {
  return (
    <span className={`inline-flex rounded-md bg-stone-100 p-0.5 text-[11px] leading-none ${className}`} role="group" aria-label="Mostrar peso">
      {([["medio", "médio"], ["total", "total"]] as const).map(([v, rotulo]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); onChange(v); }}
          className={`rounded px-1.5 py-1 ${value === v ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800"}`}
        >
          {rotulo}
        </button>
      ))}
    </span>
  );
}
