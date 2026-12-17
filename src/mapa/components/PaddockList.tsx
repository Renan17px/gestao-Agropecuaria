import { useMemo, useState } from "react";
import { Search, TrendingDown, TrendingUp, Minus } from "lucide-react";
import type { Paddock, PaddockLot } from "../data/paddocks";
import type { Trend } from "../vigor/useVigor";
import { formatHa, formatNdvi, ndviColor } from "../ndvi";

export type SortKey = "nome" | "vigor" | "area";

interface Props {
  paddocks: Paddock[];
  /** Valor do índice mostrado no mapa, por piquete. */
  values: Record<string, number | null>;
  colors: Record<string, string>;
  /** Sigla do índice (NDVI, NDRE…). */
  valueLabel: string;
  trends: Record<string, Trend>;
  lots: Record<string, PaddockLot>;
  selectedId: string | null;
  onSelect(id: string): void;
}

const sorts = (valueLabel: string): Array<{ id: SortKey; label: string }> => [
  { id: "nome", label: "Nome" },
  { id: "vigor", label: valueLabel === "NDVI" ? "Vigor" : valueLabel },
  { id: "area", label: "Área" },
];

export function TrendIcon({ trend }: { trend: Trend }) {
  if (!trend) return <span className="inline-block w-4" aria-hidden />;
  const label = trend === "sobe" ? "vigor subindo" : trend === "desce" ? "vigor caindo" : "vigor estável";
  const Icon = trend === "sobe" ? TrendingUp : trend === "desce" ? TrendingDown : Minus;
  const color = trend === "sobe" ? "text-capim" : trend === "desce" ? "text-barro" : "text-tinta-suave";
  return (
    <span title={label} className={`inline-flex ${color}`}>
      <Icon className="h-4 w-4" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function lotText(p: Paddock, lot: PaddockLot | undefined): string {
  if (p.status === "em_reforma") return "em reforma";
  if (p.status === "inativo") return "fora de uso";
  if (!lot) return "em descanso";
  return lot.cabecas != null ? `${lot.nome} · ${lot.cabecas} cab.` : lot.nome;
}

export function PaddockList({ paddocks, values, colors, valueLabel, trends, lots, selectedId, onSelect }: Props) {
  const ndvi = values;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("nome");

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("pt-BR");
    const list = q ? paddocks.filter((p) => p.nome.toLocaleLowerCase("pt-BR").includes(q) || (p.tipo_capim ?? "").toLocaleLowerCase("pt-BR").includes(q)) : [...paddocks];
    const byName = (a: Paddock, b: Paddock) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
    if (sort === "nome") list.sort(byName);
    if (sort === "area") list.sort((a, b) => b.area_ha - a.area_ha || byName(a, b));
    // Vigor: do mais fraco para o mais forte (o que pede atenção primeiro); sem leitura no fim.
    if (sort === "vigor") list.sort((a, b) => (ndvi[a.id] ?? 9) - (ndvi[b.id] ?? 9) || byName(a, b));
    return list;
  }, [paddocks, query, sort, ndvi]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 px-3 pb-2">
        <label className="relative block">
          <span className="sr-only">Buscar piquete</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-tinta-suave" aria-hidden />
          <input type="search" className="campo pl-8" placeholder="Buscar piquete" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="flex items-center gap-2 text-[12px]">
          <span id="ordenar-rotulo" className="text-tinta-suave">
            Ordenar por
          </span>
          <div role="group" aria-labelledby="ordenar-rotulo" className="flex gap-0.5">
            {sorts(valueLabel).map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={sort === s.id}
                onClick={() => setSort(s.id)}
                className={`transicao min-h-7 rounded-md px-2 text-[12px] transition-colors ${sort === s.id ? "bg-nevoa font-semibold text-tinta" : "text-tinta-suave hover:text-tinta"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <span className="num ml-auto text-tinta-suave">
            {rows.length} de {paddocks.length}
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="px-4 py-6 text-[14px] text-tinta-suave">Nenhum piquete com “{query}”. Confira o nome ou limpe a busca.</p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto border-t border-nevoa" aria-label="Piquetes">
          {rows.map((p) => {
            const v = ndvi[p.id];
            const selected = p.id === selectedId;
            return (
              <li key={p.id} className="border-b border-nevoa last:border-b-0">
                <button
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onSelect(p.id)}
                  className={`transicao relative flex w-full flex-col gap-0.5 px-4 py-2.5 text-left transition-colors ${selected ? "bg-nevoa" : "hover:bg-nevoa/60"}`}
                >
                  {selected && <span className="absolute inset-y-1.5 left-1 w-[3px] rounded-full bg-capim" aria-hidden />}
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{p.nome}</span>
                    <span className="h-2.5 w-2.5 shrink-0 rounded-sm ring-1 ring-tinta/10" style={{ background: colors[p.id] ?? ndviColor(v) }} aria-hidden />
                    <span className="num w-9 text-right text-[14px]">
                      <span className="sr-only">{valueLabel} </span>
                      {v === null ? <span className="text-tinta-suave">nuvem</span> : formatNdvi(v)}
                    </span>
                    <TrendIcon trend={trends[p.id] ?? null} />
                  </span>
                  <span className="num flex gap-1.5 text-[12px] text-tinta-suave">
                    <span>{formatHa(p.area_ha)}</span>
                    <span aria-hidden>·</span>
                    <span className="truncate">{lotText(p, lots[p.id])}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className="flex flex-col gap-0 px-4 pt-2" aria-label="Carregando piquetes" role="status">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex flex-col gap-1.5 border-b border-nevoa py-3">
          <div className="esqueleto h-3.5 w-32" />
          <div className="esqueleto h-3 w-20" />
        </div>
      ))}
    </div>
  );
}
