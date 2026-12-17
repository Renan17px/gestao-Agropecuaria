import { useEffect, useRef, useState } from "react";
import { Layers } from "lucide-react";
import type { Basemap } from "./MapView";

export type Layer = "vigor" | "cor" | "massa";
export type Detail = "ponto" | "piquete";

const LAYERS: Array<{ id: Layer; label: string }> = [
  { id: "vigor", label: "Vigor (NDVI)" },
  { id: "cor", label: "Cor natural" },
  { id: "massa", label: "Massa estimada" },
];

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
      <Segmented label="Camada do mapa" options={LAYERS} value={layer} onChange={onLayer} />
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

  if (!compact) return <div className="painel p-1.5">{content}</div>;

  return (
    <div ref={box} className="relative">
      <button type="button" className="painel btn btn-icone h-11 w-11 bg-papel" aria-label="Camadas do mapa" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Layers className="h-5 w-5" aria-hidden />
      </button>
      {open && <div className="painel absolute right-0 top-[52px] w-[min(340px,calc(100vw-32px))] p-1.5">{content}</div>}
    </div>
  );
}
