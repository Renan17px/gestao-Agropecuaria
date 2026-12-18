// Peças visuais dos relatórios: moldura, filtros, indicadores e gráfico de colunas por mês.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Printer } from "lucide-react";
import { baixarCsv } from "@/lib/csv";
import { hoje } from "@/lib/format";

export function Relatorio({
  titulo,
  descricao,
  filtros,
  csv,
  children,
}: {
  titulo: string;
  descricao: ReactNode;
  filtros?: ReactNode;
  csv?: () => { nome: string; cabecalho: string[]; linhas: Array<Array<string | number | null | undefined>> };
  children: ReactNode;
}) {
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="titulo-app text-xl">{titulo}</h2>
          <p className="mt-1 max-w-2xl text-sm text-stone-500">{descricao}</p>
          <p className="mt-1 hidden text-xs text-stone-500 print:block">Emitido em {new Date(hoje() + "T12:00:00").toLocaleDateString("pt-BR")}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          {csv && (
            <button
              className="btn-secondary btn-sm"
              onClick={() => {
                const c = csv();
                baixarCsv(c.nome, c.cabecalho, c.linhas);
              }}
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
          )}
          <button className="btn-secondary btn-sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Imprimir
          </button>
        </div>
      </div>
      {filtros && <div className="flex flex-wrap items-end gap-3 print:hidden">{filtros}</div>}
      {children}
    </section>
  );
}

/** Faixa de indicadores em uma linha, números largos da marca. */
export function Indicadores({ itens }: { itens: Array<{ label: string; valor: ReactNode; sub?: ReactNode; tom?: "pasto" | "perigo" | "ouro" }> }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-stone-200 bg-stone-200 sm:grid-cols-4">
      {itens.map((i) => (
        <div key={i.label} className="min-w-0 bg-white px-4 py-3">
          <dt className="text-xs text-stone-500">{i.label}</dt>
          <dd className={`numero mt-0.5 text-[1.0625rem] leading-tight break-words sm:text-xl lg:text-2xl ${i.tom === "pasto" ? "text-[#3f6a1f]" : i.tom === "perigo" ? "text-red-700" : i.tom === "ouro" ? "text-[#8a6514]" : "text-stone-900"}`}>{i.valor}</dd>
          {i.sub && <dd className="mt-0.5 truncate text-xs text-stone-500">{i.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Filtro({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-stone-600">{label}</span>
      {children}
    </label>
  );
}

/** Duas caixas "de / até" para idade, peso e afins. */
export function Faixa({ label, sufixo, de, ate, onDe, onAte }: { label: string; sufixo: string; de: string; ate: string; onDe: (v: string) => void; onAte: (v: string) => void }) {
  const cls = "input w-20 px-2 py-1.5 text-right";
  return (
    <Filtro label={label}>
      <span className="flex items-center gap-1.5 text-sm text-stone-500">
        <input inputMode="numeric" className={cls} value={de} onChange={(e) => onDe(e.target.value.replace(/[^\d]/g, ""))} placeholder="de" aria-label={`${label} mínimo`} />
        a
        <input inputMode="numeric" className={cls} value={ate} onChange={(e) => onAte(e.target.value.replace(/[^\d]/g, ""))} placeholder="até" aria-label={`${label} máximo`} />
        {sufixo}
      </span>
    </Filtro>
  );
}

export function AnoSelect({ anos, value, onChange }: { anos: number[]; value: number; onChange: (n: number) => void }) {
  return (
    <Filtro label="Ano">
      <select className="input w-auto py-1.5" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {anos.map((a) => <option key={a} value={a}>{a}</option>)}
      </select>
    </Filtro>
  );
}

const VERDE = "#5f9433";
const VERMELHO = "#b4412f";

/**
 * Colunas por mês (uma série). Valores negativos descem abaixo da linha do zero em vermelho.
 * Passe o mouse para ver o valor; a maior coluna leva o rótulo fixo.
 */
export function ColunasMes({ valores, formato, rotulos, altura = 180 }: { valores: Array<number | null>; formato: (n: number) => string; rotulos: string[]; altura?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const vals = valores.map((v) => v ?? 0);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const span = max - min || 1;
  const pad = { t: 18, b: min < 0 ? 38 : 22 };
  const h = altura;
  const plotH = h - pad.t - pad.b;
  const y = (v: number) => pad.t + ((max - v) / span) * plotH;
  const y0 = y(0);
  const slot = w / vals.length;
  const bw = Math.min(28, Math.max(6, slot - 8));
  const idxMax = vals.indexOf(max);
  const idxMin = vals.indexOf(min);

  return (
    <div ref={box} className="relative w-full">
      <svg width={w} height={h} className="block max-w-full" role="img" aria-label="Gráfico por mês">
        <line x1={0} x2={w} y1={y0} y2={y0} stroke="#d6d3d1" />
        {vals.map((v, i) => {
          const x = i * slot + (slot - bw) / 2;
          const top = Math.min(y(v), y0);
          const hh = Math.max(v === 0 ? 0 : 1.5, Math.abs(y(v) - y0));
          const r = Math.min(4, hh / 2, bw / 2);
          const pos = v >= 0;
          // Ponta arredondada só no lado de fora; a base fica reta, presa na linha do zero.
          const d = pos
            ? `M${x},${y0} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y0} Z`
            : `M${x},${y0} V${y0 + hh - r} Q${x},${y0 + hh} ${x + r},${y0 + hh} H${x + bw - r} Q${x + bw},${y0 + hh} ${x + bw},${y0 + hh - r} V${y0} Z`;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={i * slot} y={0} width={slot} height={h} fill="transparent" />
              {hh > 0 && <path d={d} fill={pos ? VERDE : VERMELHO} opacity={hover === null || hover === i ? 1 : 0.45} />}
              <text x={i * slot + slot / 2} y={h - 6} textAnchor="middle" fontSize="11" fill="#78716c">{rotulos[i]}</text>
              {(i === idxMax && max > 0 && hover === null) && (
                <text x={i * slot + slot / 2} y={top - 5} textAnchor="middle" fontSize="11" fill="#44403c">{formato(v)}</text>
              )}
              {(i === idxMin && min < 0 && hover === null) && (
                <text x={i * slot + slot / 2} y={y0 + hh + 12} textAnchor="middle" fontSize="11" fill="#44403c">{formato(v)}</text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && valores[hover] !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-md bg-carvao px-2 py-1 text-xs whitespace-nowrap text-cal shadow"
          style={{ left: Math.min(w - 40, Math.max(40, hover * slot + slot / 2)), top: 0 }}
        >
          {rotulos[hover]}: {formato(valores[hover]!)}
        </div>
      )}
    </div>
  );
}

/** Barra horizontal fina com o valor ao lado (para tabelas de composição). */
export function BarraFina({ valor, max, tom = "pasto" }: { valor: number; max: number; tom?: "pasto" | "ouro" | "perigo" }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (valor / max) * 100)) : 0;
  const cor = tom === "ouro" ? "bg-ouro" : tom === "perigo" ? "bg-[#b4412f]" : "bg-pasto";
  return (
    <span className="block h-1.5 w-full min-w-16 rounded-full bg-stone-100">
      <span className={`block h-full rounded-full ${cor}`} style={{ width: `${pct}%` }} />
    </span>
  );
}
