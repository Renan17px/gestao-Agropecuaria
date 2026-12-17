import { useEffect, useRef, useState } from "react";
import { ChevronDown, Layers } from "lucide-react";
import type { Basemap } from "./MapView";
import { INDEX_LIST, INDICES, type IndexId } from "../indices";

/** Camada do mapa: a foto, um dos índices ou a massa estimada (vem do NDVI). */
export type Layer = "cor" | IndexId | "massa";
export type Detail = "ponto" | "piquete";

interface LayerOption {
  id: Layer;
  label: string;
  hint: string;
}

const GROUPS: Array<{ title: string; options: LayerOption[] }> = [
  { title: "Foto", options: [{ id: "cor", label: "Cor natural", hint: "A imagem do satélite como o olho veria." }] },
  {
    title: "Índices de vegetação",
    options: INDEX_LIST.filter((d) => d.group === "vegetacao").map((d) => ({ id: d.id, label: d.label, hint: d.hint })),
  },
  {
    title: "Índice de umidade",
    options: INDEX_LIST.filter((d) => d.group === "umidade").map((d) => ({ id: d.id, label: d.label, hint: d.hint })),
  },
  {
    title: "Estimativa",
    options: [{ id: "massa", label: "Massa estimada", hint: "Quilos de matéria seca por hectare, pela conta genérica a partir do NDVI." }],
  },
];
const ALL_OPTIONS = GROUPS.flatMap((g) => g.options);

export function layerLabel(l: Layer): string {
  if (l === "cor") return "Cor natural";
  if (l === "massa") return "Massa estimada";
  return `${INDICES[l].label} · ${INDICES[l].name}`;
}

/** Lista das camadas, aberta por um botão (são muitas para ficarem todas à vista). */
function LayerPicker({ value, onChange }: { value: Layer; onChange(l: Layer): void }) {
  const [open, setOpen] = useState(false);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const idx = ALL_OPTIONS.findIndex((o) => o.id === value);
  useEffect(() => {
    if (open) refs.current[idx]?.focus();
    // só ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  let n = -1;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="lista-camadas"
        onClick={() => setOpen((o) => !o)}
        className="transicao flex min-h-10 w-full items-center gap-2 rounded-[10px] bg-nevoa px-3 text-left transition-colors hover:bg-[#e1e7dd]"
      >
        <span className="text-[12px] text-tinta-suave">Camada</span>
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{layerLabel(value)}</span>
        <ChevronDown className={`transicao h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div
          id="lista-camadas"
          role="radiogroup"
          aria-label="Camada do mapa"
          className="mt-1 max-h-[min(420px,60dvh)] overflow-y-auto"
          onKeyDown={(e) => {
            const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
              return;
            }
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            const next = (idx + d + ALL_OPTIONS.length) % ALL_OPTIONS.length;
            onChange(ALL_OPTIONS[next].id);
            refs.current[next]?.focus();
          }}
        >
          {GROUPS.map((g) => (
            <div key={g.title} role="group" aria-label={g.title} className="border-t border-nevoa first:border-t-0">
              <p className="px-2.5 pt-2 pb-0.5 text-[12px] text-tinta-suave" aria-hidden>
                {g.title}
              </p>
              {g.options.map((o) => {
                const i = ++n;
                const on = o.id === value;
                return (
                  <button
                    key={o.id}
                    ref={(el) => {
                      refs.current[i] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on ? 0 : -1}
                    onClick={() => {
                      onChange(o.id);
                      setOpen(false);
                    }}
                    className={`transicao flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left transition-colors ${on ? "bg-nevoa" : "hover:bg-nevoa/60"}`}
                  >
                    <span className={`flex items-center gap-1.5 text-[14px] ${on ? "font-semibold" : ""}`}>
                      {on && <span className="h-1.5 w-1.5 rounded-full bg-capim" aria-hidden />}
                      {o.label}
                    </span>
                    <span className="text-[12px] leading-snug text-tinta-suave">{o.hint}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const DETAILS: Array<{ id: Detail; label: string }> = [
  { id: "ponto", label: "Ponto a ponto" },
  { id: "piquete", label: "Média do piquete" },
];

const BASEMAPS: Array<{ id: Basemap; label: string }> = [
  { id: "claro", label: "Mapa claro" },
  { id: "satelite", label: "Satélite" },
];

interface Props {
  layer: Layer;
  onLayer(l: Layer): void;
  basemap: Basemap;
  onBasemap(b: Basemap): void;
  compact: boolean;
  detail: Detail;
  onDetail(d: Detail): void;
  /** Aviso vindo de fora (ex.: satélite não carregou). */
  notice?: string | null;
  /** Situação da camada escolhida (ex.: "Carregando a imagem de 12 de dezembro"). */
  status?: string | null;
}

function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: Array<{ id: T; label: string }>; value: T; onChange(v: T): void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const idx = options.findIndex((o) => o.id === value);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex gap-0.5 rounded-[10px] bg-nevoa p-0.5"
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        const next = (idx + d + options.length) % options.length;
        onChange(options[next].id);
        refs.current[next]?.focus();
      }}
    >
      {options.map((o, i) => (
        <button
          key={o.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          tabIndex={o.id === value ? 0 : -1}
          onClick={() => onChange(o.id)}
          className={`transicao min-h-8 flex-1 rounded-lg px-2.5 text-[14px] whitespace-nowrap transition-colors ${
            o.id === value ? "bg-papel font-semibold text-tinta shadow-[0_1px_2px_rgb(31_42_36/0.12)]" : "text-tinta-suave hover:text-tinta"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function LayerSwitcher({ layer, onLayer, basemap, onBasemap, detail, onDetail, compact, notice, status }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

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

  const content = (
    <div className="flex flex-col gap-2">
      <LayerPicker value={layer} onChange={onLayer} />
      {layer !== "cor" && <Segmented label="Como pintar os piquetes" options={DETAILS} value={detail} onChange={onDetail} />}
      <Segmented label="Fundo do mapa" options={BASEMAPS} value={basemap} onChange={onBasemap} />
      {status && (
        <p role="status" className="max-w-[340px] px-1 text-[12px] text-tinta-suave">
          {status}
        </p>
      )}
      {notice && (
        <p role="alert" className="max-w-[340px] px-1 text-[12px] text-barro-texto">
          {notice}
        </p>
      )}
    </div>
  );

  if (!compact) return <div className="painel w-[340px] p-1.5">{content}</div>;

  return (
    <div ref={box} className="relative">
      <button type="button" className="painel btn btn-icone h-11 w-11 bg-papel" aria-label="Camadas do mapa" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Layers className="h-5 w-5" aria-hidden />
      </button>
      {open && <div className="painel absolute right-0 top-[52px] w-[min(340px,calc(100vw-32px))] p-1.5">{content}</div>}
    </div>
  );
}
