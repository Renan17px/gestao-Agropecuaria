import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, ChevronsUpDown, Plus, Tractor, type LucideIcon } from "lucide-react";
import { useFarm } from "@/farm/FarmProvider";
import { ROLE_LABEL } from "@/lib/types";

/** No site de Transportes a mesma conta aparece como "empresa", sem o atalho de nova fazenda. */
export function FarmSelector({ icone: Icone = Tractor, titulo = "Suas fazendas", criar = true }: { icone?: LucideIcon; titulo?: string; criar?: boolean } = {}) {
  const { farms, current, selectFarm } = useFarm();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!current) return null;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex max-w-[16rem] items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-left text-sm shadow-sm hover:bg-stone-50"
      >
        <Icone className="h-4 w-4 shrink-0 text-campo-700" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{current.name}</span>
          <span className="block truncate text-xs text-stone-500">{ROLE_LABEL[current.role]}</span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-stone-400" />
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-1 w-72 rounded-lg border border-stone-200 bg-white p-1 shadow-lg" role="listbox">
          <p className="px-2 py-1.5 text-xs font-medium uppercase tracking-wide text-stone-500">{titulo}</p>
          {farms.map((f) => (
            <button
              key={f.id}
              role="option"
              aria-selected={f.id === current.id}
              onClick={() => {
                selectFarm(f.id);
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-campo-50"
            >
              <Check className={`h-4 w-4 ${f.id === current.id ? "text-campo-700" : "invisible"}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{f.name}</span>
                <span className="block truncate text-xs text-stone-500">
                  {[f.city, f.state].filter(Boolean).join(" / ") || "Sem município"} · {ROLE_LABEL[f.role]}
                </span>
              </span>
            </button>
          ))}
          {criar && <>
          <div className="my-1 border-t border-stone-100" />
          <button
            onClick={() => {
              setOpen(false);
              navigate("/nova-fazenda");
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm text-campo-700 hover:bg-campo-50"
          >
            <Plus className="h-4 w-4" /> Nova fazenda
          </button>
          </>}
        </div>
      )}
    </div>
  );
}
