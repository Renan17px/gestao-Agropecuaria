import { useEffect, useRef, useState } from "react";
import { Compass, Mountain } from "lucide-react";
import type { ReliefOptions, TerrainPaint } from "./MapView";
import type { Relief } from "../relevo/useRelief";
import { SLOPE_CLASSES } from "../relevo/dem";
import { PUBLIC_LAYER_INFO, type PublicLayers } from "../camadas/publicas";
import { MAPBIOMAS_LEGENDA } from "../camadas/oficiais";

interface Props {
  value: ReliefOptions;
  onChange(v: ReliefOptions): void;
  layers: PublicLayers;
  onLayers(v: PublicLayers): void;
  relief: Relief | null;
  loading: boolean;
  error: string | null;
  /** Mapa girado: mostra o botão de voltar ao norte. */
  bearing: number;
  onResetNorth(): void;
  /** Abre a maquete (tela própria). */
  onOpenModel?: () => void;
  compact: boolean;
  className?: string;
}

const PAINTS: Array<{ id: TerrainPaint; label: string }> = [
  { id: "nada", label: "Nada" },
  { id: "altitude", label: "Altitude" },
  { id: "declividade", label: "Declividade" },
];

const fmt = (n: number) => Math.round(n).toLocaleString("pt-BR");
const pct = (n: number) => (n < 1 && n > 0 ? "<1" : Math.round(n).toString());

/** Botão "3D" e painel do relevo (sombra dos morros, altitude, declividade). */
export function ReliefControl({ value, onChange, layers, onLayers, relief, loading, error, bearing, onResetNorth, onOpenModel, compact, className = "" }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const set = (p: Partial<ReliefOptions>) => onChange({ ...value, ...p });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const farm = relief?.farm;
  return (
    <div ref={box} className={`flex items-start gap-1.5 ${className}`}>
      <div className="painel flex items-center gap-0.5 p-0.5">
        <button
          type="button"
          aria-pressed={value.tresD}
          onClick={() => set({ tresD: !value.tresD })}
          className={`transicao min-h-10 rounded-[10px] px-3 text-[14px] font-semibold transition-colors ${value.tresD ? "bg-tinta text-papel" : "hover:bg-nevoa"}`}
          title={value.tresD ? "Voltar para o mapa plano" : "Ver o terreno em 3D"}
        >
          3D
        </button>
        <button
          type="button"
          aria-expanded={open}
          aria-label="Terreno e camadas"
          onClick={() => setOpen((o) => !o)}
          className={`transicao flex min-h-10 items-center gap-1.5 rounded-[10px] px-2.5 text-[14px] transition-colors ${open || value.sombra || value.pintar !== "nada" || Object.values(layers).some(Boolean) ? "bg-nevoa" : "hover:bg-nevoa"}`}
        >
          <Mountain className="h-4 w-4" aria-hidden />
          {!compact && <span>Terreno e camadas</span>}
        </button>
        {value.tresD && Math.abs(bearing) > 1 && (
          <button type="button" onClick={onResetNorth} aria-label="Voltar para o norte" title="Voltar para o norte" className="transicao flex min-h-10 items-center rounded-[10px] px-2 hover:bg-nevoa">
            <Compass className="h-4 w-4" style={{ transform: `rotate(${-bearing - 45}deg)` }} aria-hidden />
          </button>
        )}
      </div>

      {open && (
        <div className={`painel max-h-[calc(100dvh-90px)] w-[min(320px,calc(100vw-24px))] overflow-y-auto p-3 text-[14px] ${compact ? "absolute top-[52px] left-0" : ""}`} role="dialog" aria-label="Terreno e camadas">
          <label className="flex items-center justify-between gap-2">
            <span className="font-semibold">Ver em 3D</span>
            <input type="checkbox" className="h-4 w-4 accent-[#3E7B4F]" checked={value.tresD} onChange={(e) => set({ tresD: e.target.checked })} />
          </label>
          {value.tresD && (
            <div className="mt-2">
              <label htmlFor="relevo-exagero" className="flex justify-between text-[12px] text-tinta-suave">
                <span>Exagerar a altura</span>
                <span className="num">{value.exagero === 1 ? "altura real" : `${value.exagero}×`}</span>
              </label>
              <input id="relevo-exagero" type="range" min={1} max={8} step={1} value={value.exagero} onChange={(e) => set({ exagero: Number(e.target.value) })} className="w-full accent-[#3E7B4F]" />
              <p className="text-[12px] leading-snug text-tinta-suave">
                {compact ? "Use dois dedos para girar e inclinar." : "Arraste com o botão direito (ou Ctrl + arraste) para girar e inclinar."}
              </p>
            </div>
          )}
          <label className="mt-3 flex items-center justify-between gap-2 border-t border-nevoa pt-3">
            <span>Sombra dos morros</span>
            <input type="checkbox" className="h-4 w-4 accent-[#3E7B4F]" checked={value.sombra} onChange={(e) => set({ sombra: e.target.checked })} />
          </label>
          <p className="mt-3 text-[12px] text-tinta-suave">Pintar o terreno por</p>
          <div role="radiogroup" aria-label="Pintar o terreno por" className="mt-1 flex gap-0.5 rounded-[10px] bg-nevoa p-0.5">
            {PAINTS.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={value.pintar === o.id}
                onClick={() => set({ pintar: o.id })}
                className={`transicao min-h-8 flex-1 rounded-lg px-2 text-[13px] transition-colors ${value.pintar === o.id ? "bg-papel font-semibold shadow-[0_1px_2px_rgb(31_42_36/0.12)]" : "text-tinta-suave hover:text-tinta"}`}
              >
                {o.label}
              </button>
            ))}
          </div>

          {loading && <p role="status" className="mt-2 text-[12px] text-tinta-suave">Carregando o relevo da fazenda…</p>}
          {error && <p role="alert" className="mt-2 text-[12px] text-barro-texto">{error}</p>}

          {value.pintar === "altitude" && relief && (
            <div className="mt-3">
              <div className="h-2.5 rounded-full" style={{ background: "linear-gradient(90deg,#2E6B4E,#7FA65A,#E1D98A,#C9925A,#8A5A3C)" }} aria-hidden />
              <div className="num mt-1 flex justify-between text-[12px] text-tinta-suave">
                <span>{fmt(relief.range[0])} m</span>
                <span>{fmt(relief.range[1])} m</span>
              </div>
              {farm && (
                <p className="mt-1 text-[12px] leading-snug text-tinta-suave">
                  Nos Pastos: de {fmt(farm.min)} a {fmt(farm.max)} m, diferença de {fmt(farm.max - farm.min)} m.
                </p>
              )}
            </div>
          )}

          {value.pintar === "declividade" && (
            <ul className="mt-3 flex flex-col gap-1" aria-label="Classes de declividade">
              {SLOPE_CLASSES.map((c, i) => (
                <li key={c.label} className="flex items-start gap-2 text-[12px] leading-snug" title={c.hint}>
                  <span className="mt-0.5 h-3 w-3 shrink-0 rounded-sm border border-black/10" style={{ background: c.color }} aria-hidden />
                  <span className="flex-1">
                    <span className="font-semibold">{c.label}</span>{" "}
                    <span className="text-tinta-suave">
                      {i === 0 ? `até ${c.max}%` : c.max === Infinity ? `acima de ${SLOPE_CLASSES[i - 1].max}%` : `${SLOPE_CLASSES[i - 1].max} a ${c.max}%`}
                    </span>
                  </span>
                  {farm && <span className="num text-tinta-suave">{pct(farm.classPct[i])}%</span>}
                </li>
              ))}
              {farm && <li className="text-[12px] text-tinta-suave">% da área dos Pastos em cada classe (Embrapa).</li>}
            </ul>
          )}

          {(
            [
              ["oficial", "Órgãos oficiais"],
              ["osm", "Mapa colaborativo (OpenStreetMap)"],
            ] as const
          ).map(([group, title]) => (
            <fieldset key={group} className="mt-3 border-t border-nevoa pt-3">
              <legend className="sr-only">{title}</legend>
              <p className="text-[12px] text-tinta-suave" aria-hidden>
                {title}
              </p>
              {PUBLIC_LAYER_INFO.filter((l) => l.group === group).map((l) => (
                <label key={l.id} className="mt-1.5 flex items-start gap-2" title={l.hint}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#3E7B4F]" checked={layers[l.id]} onChange={(e) => onLayers({ ...layers, [l.id]: e.target.checked })} />
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: l.color }} aria-hidden />
                  <span className="flex-1 leading-snug">
                    <span className="block">{l.label}</span>
                    {layers[l.id] && <span className="block text-[12px] text-tinta-suave">{l.hint}</span>}
                  </span>
                </label>
              ))}
              {group === "oficial" && layers.mapbiomas && (
                <ul className="mt-1.5 ml-6 grid grid-cols-2 gap-x-2 gap-y-0.5" aria-label="Legenda do MapBiomas">
                  {MAPBIOMAS_LEGENDA.map(([nome, cor]) => (
                    <li key={nome} className="flex items-center gap-1.5 text-[12px]">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-black/10" style={{ background: cor }} aria-hidden />
                      {nome}
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
          ))}

          {onOpenModel && (
            <button type="button" onClick={onOpenModel} className="btn btn-leve mt-3 w-full justify-center border-t border-nevoa">
              Abrir a maquete 3D da fazenda
            </button>
          )}
          <p className="mt-2 text-[11px] leading-snug text-tinta-suave">
            Relevo do satélite SRTM (~30 m), gerado sozinho para qualquer fazenda. Em área plana parece liso: exagere a altura. Onde há mata, o satélite mede a copa das árvores, então a borda da mata aparece como um degrau.
          </p>
        </div>
      )}
    </div>
  );
}
