import { X } from "lucide-react";
import type { Paddock, PaddockLot } from "../data/paddocks";
import { STATUS_LABEL } from "../data/paddocks";
import type { PaddockVigor } from "../vigor";
import type { Trend } from "../vigor/useVigor";
import { CLEAN_PCT, MESES_CURTOS, estimateMass, formatHa, formatNdvi, formatSceneDate, formatThousands, ndviClass, ndviColor } from "../ndvi";
import { TrendIcon, lotText } from "./PaddockList";

interface Props {
  paddock: Paddock;
  date: string | null;
  vigor: PaddockVigor | undefined;
  series: PaddockVigor[] | undefined;
  trend: Trend;
  lot: PaddockLot | undefined;
  onClose(): void;
  onEdit(): void;
  /** No celular o detalhe fica na gaveta e o botão de fechar volta para a lista. */
  closeLabel?: string;
}

export function PaddockDetail({ paddock, date, vigor, series, trend, lot, onClose, onEdit, closeLabel = "Fechar detalhe" }: Props) {
  const v = vigor?.ndvi ?? null;
  const mass = estimateMass(v);
  const cls = v != null ? ndviClass(v) : null;

  return (
    <article aria-labelledby="detalhe-titulo" className="flex flex-col">
      <header className="flex items-start gap-2 px-4 pt-3.5">
        <div className="min-w-0 flex-1">
          <h2 id="detalhe-titulo" className="truncate text-[20px] leading-tight font-semibold">
            {paddock.nome}
          </h2>
          <p className="num mt-0.5 text-[14px] text-tinta-suave">
            {formatHa(paddock.area_ha)} · {paddock.tipo_capim || "capim não informado"}
            {paddock.status !== "ativo" && ` · ${STATUS_LABEL[paddock.status]}`}
          </p>
        </div>
        <button type="button" className="btn btn-leve btn-icone -mr-1.5 -mt-1" aria-label={closeLabel} onClick={onClose}>
          <X className="h-5 w-5" aria-hidden />
        </button>
      </header>

      <section aria-label="Vigor na data" className="mt-3 border-t border-nevoa px-4 py-3">
        <p className="text-[12px] text-tinta-suave">{date ? `Vigor em ${formatSceneDate(date)}` : "Vigor"}</p>
        <div className="mt-1 flex items-center gap-2.5">
          <span className="h-5 w-5 rounded ring-1 ring-tinta/10" style={{ background: ndviColor(v) }} aria-hidden />
          <span className="num text-[28px] leading-none font-semibold">{v == null ? "—" : formatNdvi(v)}</span>
          <span className="text-[14px]">
            {cls ? cls.label : "Sem leitura: nuvem sobre o piquete"}
          </span>
          <span className="ml-auto">
            <TrendIcon trend={trend} />
          </span>
        </div>
        {vigor && vigor.validPct < CLEAN_PCT && v != null && (
          <p className="mt-1.5 text-[12px] text-palha-texto">Só {vigor.validPct}% do piquete estava sem nuvem: o valor pode estar baixo.</p>
        )}
        <Sparkline series={series} date={date} />
      </section>

      <section aria-label="Massa estimada" className="border-t border-nevoa px-4 py-3">
        <div className="flex items-center gap-2">
          <h3 className="text-[14px] font-semibold">Massa estimada</h3>
          <span className="rounded-md bg-nevoa px-1.5 py-0.5 text-[12px] text-tinta-suave">estimativa genérica</span>
        </div>
        <p className="num mt-1 text-[16px]">
          {mass ? (
            <>
              {formatThousands(mass.min)} a {formatThousands(mass.max)} kg de MS por ha
            </>
          ) : (
            <span className="text-tinta-suave">Sem estimativa nesta data</span>
          )}
        </p>
        <p className="mt-0.5 text-[12px] text-tinta-suave">Conta padrão a partir do NDVI, ainda não calibrada para este capim e solo.</p>
      </section>

      <section aria-label="Lote atual" className="border-t border-nevoa px-4 py-3">
        <h3 className="text-[14px] font-semibold">Lote atual</h3>
        <p className="mt-0.5 text-[14px]">{lotText(paddock, lot)}</p>
        {lot?.paddock_desde && <p className="text-[12px] text-tinta-suave">Desde {formatSceneDate(lot.paddock_desde, true)}</p>}
      </section>

      <div className="border-t border-nevoa px-4 py-3">
        <button type="button" className="btn btn-secundario w-full" onClick={onEdit}>
          Editar piquete
        </button>
      </div>
    </article>
  );
}

const W = 288;
const H = 92;
const PAD = { t: 6, b: 18, l: 0, r: 30 };

function Sparkline({ series, date }: { series: PaddockVigor[] | undefined; date: string | null }) {
  if (!series) return <div className="esqueleto mt-3 h-[92px] w-full" />;
  const n = series.length;
  const x = (i: number) => PAD.l + (i / Math.max(1, n - 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - Math.min(1, Math.max(0, (v - 0.15) / 0.7))) * (H - PAD.t - PAD.b);

  // Linha só pelas leituras confiáveis; as com nuvem ficam de fora.
  const pts = series.map((s, i) => ({ i, v: s.ndvi, ok: s.ndvi != null && s.validPct >= 40 })).filter((p) => p.ok) as Array<{ i: number; v: number }>;
  const d = pts.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const si = series.findIndex((s) => s.date === date);
  const sv = series[si]?.ndvi;
  const vals = pts.map((p) => p.v);
  const min = vals.length ? Math.min(...vals) : null;
  const max = vals.length ? Math.max(...vals) : null;
  const first = series[0]?.date.split("-").map(Number);
  const last = series[n - 1]?.date.split("-").map(Number);
  const summary =
    min != null && max != null
      ? `NDVI nos últimos 12 meses: mínimo ${formatNdvi(min)}, máximo ${formatNdvi(max)}.`
      : "Sem leituras limpas nos últimos 12 meses.";

  return (
    <figure className="mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" role="img" aria-label={summary}>
        {[0.3, 0.45, 0.6, 0.75].map((g) => (
          <g key={g}>
            <line x1={0} x2={W - PAD.r + 4} y1={y(g)} y2={y(g)} stroke="#DCE2D8" strokeWidth={1} />
            <text x={W} y={y(g) + 4} textAnchor="end" className="num" fontSize={11} fill="#55625A">
              {formatNdvi(g)}
            </text>
          </g>
        ))}
        <path d={d} fill="none" stroke="#1F2A24" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
        {si >= 0 && (
          <>
            <line x1={x(si)} x2={x(si)} y1={PAD.t - 4} y2={H - PAD.b} stroke="#3E7B4F" strokeWidth={1} strokeDasharray="2 2" />
            {sv != null && <circle cx={x(si)} cy={y(sv)} r={4} fill={ndviColor(sv)} stroke="#1F2A24" strokeWidth={1.5} />}
          </>
        )}
        {first && last && (
          <>
            <text x={0} y={H - 2} fontSize={11} fill="#55625A">
              {MESES_CURTOS[first[1] - 1]} {first[0]}
            </text>
            <text x={W - PAD.r} y={H - 2} textAnchor="end" fontSize={11} fill="#55625A">
              {MESES_CURTOS[last[1] - 1]} {last[0]}
            </text>
          </>
        )}
      </svg>
    </figure>
  );
}
