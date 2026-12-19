// Peças de interface compartilhadas pelas telas de gestão.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { errorMessage } from "@/lib/errors";

// ---------------------------------------------------------------------------
// Cabeçalho de página
// ---------------------------------------------------------------------------
export function PageHeader({ title, description, actions, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back}
        <h1 className="titulo-app">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-stone-600">{description}</p>}
      </div>
      {actions && <div className="acoes-topo flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Janela (no celular vira folha de baixo para cima)
// ---------------------------------------------------------------------------
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // onClose costuma vir como função nova a cada render; guardar numa ref evita
  // que o efeito rode de novo a cada tecla e devolva o foco ao primeiro campo.
  const fechar = useRef(onClose);
  useEffect(() => { fechar.current = onClose; });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && fechar.current();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Foco no primeiro campo
    const t = setTimeout(() => {
      const el = ref.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button[data-autofocus]");
      el?.focus();
    }, 30);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`folha relative flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <h2 id={titleId} className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="-mr-2 rounded-md p-1.5 text-stone-500 hover:bg-stone-100" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="rodape-janela flex justify-end gap-2 border-t border-stone-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Campos
// ---------------------------------------------------------------------------
export function Field({ label, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

export function Grid({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 }) {
  return <div className={`grid gap-3 ${cols === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>{children}</div>;
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{errorMessage(error)}</p>;
}

export function Loading({ text = "Carregando..." }: { text?: string }) {
  return <p className="py-8 text-center text-sm text-stone-500">{text}</p>;
}

// ---------------------------------------------------------------------------
// Estados vazios
// ---------------------------------------------------------------------------
export function EmptyState({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-3 text-stone-400">{icon}</div>}
      <p className="font-medium">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-stone-500">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Abas
// ---------------------------------------------------------------------------
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string; count?: number }>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="abas mb-5 flex gap-1 overflow-x-auto border-b border-stone-300/70" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition ${
            value === t.id ? "border-ouro text-stone-900" : "border-transparent text-stone-500 hover:text-stone-800"
          }`}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 text-xs text-stone-400">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Etiquetas
// ---------------------------------------------------------------------------
type Tone = "neutro" | "pasto" | "ouro" | "alerta" | "perigo" | "escuro";
const TONES: Record<Tone, string> = {
  neutro: "bg-stone-100 text-stone-700",
  pasto: "bg-pasto/12 text-[#3f6a1f]",
  ouro: "bg-ouro/18 text-[#7a5a12]",
  alerta: "bg-amber-100 text-amber-900",
  perigo: "bg-red-100 text-red-800",
  escuro: "bg-carvao text-cal",
};
export function Badge({ children, tone = "neutro", className = "" }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]} ${className}`}>{children}</span>;
}

// ---------------------------------------------------------------------------
// Números grandes (a marca do app: Archivo largo)
// ---------------------------------------------------------------------------
export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "pasto" | "ouro" | "perigo" }) {
  const color = tone === "pasto" ? "text-[#3f6a1f]" : tone === "ouro" ? "text-[#8a6514]" : tone === "perigo" ? "text-red-700" : "text-stone-900";
  return (
    <div className="min-w-0">
      <div className="text-sm text-stone-500">{label}</div>
      <p className={`numero mt-0.5 text-[1.1875rem] break-words sm:truncate sm:text-2xl ${color}`}>{value}</p>
      {sub && <p className="mt-0.5 truncate text-xs text-stone-500">{sub}</p>}
    </div>
  );
}

export function Panel({ title, actions, children, className = "", flush = false }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`painel ${className}`}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-stone-200/80 px-4 py-3">
          {typeof title === "string" ? <h2 className="text-sm font-semibold">{title}</h2> : title}
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={flush ? "" : "p-4"}>{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Tabela
// ---------------------------------------------------------------------------
export function Table({ head, children, empty }: { head: ReactNode; children: ReactNode; empty?: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="tabela">
        <thead>{head}</thead>
        <tbody>{children}</tbody>
      </table>
      {empty}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gráfico de linha simples (SVG), para pesos e séries curtas
// ---------------------------------------------------------------------------
export function LineChart({
  points,
  height = 180,
  unit = "kg",
  target,
}: {
  points: Array<{ x: string; y: number; label?: string }>;
  height?: number;
  unit?: string;
  target?: number | null;
}) {
  // Mede a largura real para o texto do gráfico não crescer junto com a tela.
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [points.length > 0]);
  const h = height;
  const pad = { l: 44, r: 12, t: 12, b: 26 };
  if (points.length === 0) return null;
  const xs = points.map((p) => new Date(p.x).getTime());
  const ys = points.map((p) => p.y);
  if (target) ys.push(target);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  let minY = Math.min(...ys);
  let maxY = Math.max(...ys);
  const span = maxY - minY || maxY * 0.1 || 10;
  minY = Math.max(0, minY - span * 0.15);
  maxY = maxY + span * 0.15;
  const sx = (x: number) => pad.l + (maxX === minX ? (w - pad.l - pad.r) / 2 : ((x - minX) / (maxX - minX)) * (w - pad.l - pad.r));
  const sy = (y: number) => pad.t + (1 - (y - minY) / (maxY - minY)) * (h - pad.t - pad.b);
  const path = points.map((p, i) => `${i ? "L" : "M"}${sx(xs[i]).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
  const ticks = [minY, (minY + maxY) / 2, maxY];
  const fmt = (n: number) => Math.round(n).toLocaleString("pt-BR");
  const fmtX = (t: number) => new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" }).replace(".", "");

  return (
    <div ref={box} className="w-full">
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className="block max-w-full" role="img" aria-label="Gráfico de peso por data">
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={pad.l} x2={w - pad.r} y1={sy(t)} y2={sy(t)} stroke="#e7e5e4" />
          <text x={pad.l - 6} y={sy(t) + 4} textAnchor="end" fontSize="11" fill="#78716c">{fmt(t)}</text>
        </g>
      ))}
      {target ? (
        <g>
          <line x1={pad.l} x2={w - pad.r} y1={sy(target)} y2={sy(target)} stroke="#dea937" strokeDasharray="5 4" />
          <text x={w - pad.r} y={sy(target) - 5} textAnchor="end" fontSize="11" fill="#8a6514">alvo {fmt(target)} {unit}</text>
        </g>
      ) : null}
      <path d={path} fill="none" stroke="#3f6a1f" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => (
        <circle key={i} cx={sx(xs[i])} cy={sy(p.y)} r="3.5" fill="#fff" stroke="#3f6a1f" strokeWidth="2">
          <title>{`${p.label ?? fmtX(xs[i])}: ${p.y.toLocaleString("pt-BR")} ${unit}`}</title>
        </circle>
      ))}
      <text x={pad.l} y={h - 6} fontSize="11" fill="#78716c">{fmtX(minX)}</text>
      {maxX !== minX && <text x={w - pad.r} y={h - 6} textAnchor="end" fontSize="11" fill="#78716c">{fmtX(maxX)}</text>}
    </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Barras horizontais (composição do rebanho, custos por categoria)
// ---------------------------------------------------------------------------
export function Bars({ rows, format }: { rows: Array<{ label: string; value: number; tone?: "pasto" | "ouro" | "carvao" }>; format?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-stone-600">{r.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-stone-100">
            <span
              className={`block h-full rounded-full ${r.tone === "ouro" ? "bg-ouro" : r.tone === "carvao" ? "bg-carvao" : "bg-pasto"}`}
              style={{ width: `${(r.value / max) * 100}%` }}
            />
          </span>
          <span className="numero-sm text-right tabular-nums">{format ? format(r.value) : r.value.toLocaleString("pt-BR")}</span>
        </li>
      ))}
    </ul>
  );
}

/** Botão que pede confirmação antes de executar. */
export function confirmar(texto: string): boolean {
  return window.confirm(texto);
}
