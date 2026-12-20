import { X } from "lucide-react";
import type { Paddock, PaddockLot } from "../data/paddocks";
import { STATUS_LABEL } from "../data/paddocks";
import type { PaddockStat } from "../vigor";
import type { HistoryPoint, Trend } from "../vigor/useVigor";
import { formatIndex, indexColor, type IndexDef } from "../indices";
import { CLEAN_PCT, NDVI_SEM_DADO, MESES_CURTOS, daysBetween, estimateMass, formatHa, formatNdvi, formatSceneDate, formatThousands, ndviClass, ndviColor } from "../ndvi";
import { TrendIcon, lotText } from "./PaddockList";
import { SLOPE_CLASSES, slopeClass, type ReliefStats } from "../relevo/dem";

interface Props {
  paddock: Paddock;
  date: string | null;
  vigor: PaddockStat | undefined;
  /** true enquanto a imagem da data está chegando. */
  vigorLoading?: boolean;
  series: HistoryPoint[] | undefined;
  /** Imagens do histórico ainda baixando. */
  historyPending?: number;
  /** Índice escolhido no mapa, quando não é o NDVI. */
  index?: { def: IndexDef; value: number | null | undefined; loading: boolean } | null;
  trend: Trend;
  lot: PaddockLot | undefined;
  /** Relevo do Pasto (só quando o relevo/3D foi ligado no mapa). */
  relief?: ReliefStats | null;
  onClose(): void;
  /** Sem esta função (quem só vê os Pastos), o botão de editar some. */
  onEdit?: () => void;
  /** No celular o detalhe fica na gaveta e o botão de fechar volta para a lista. */
  closeLabel?: string;
}

export function PaddockDetail({ paddock, date, vigor, vigorLoading, series, historyPending = 0, index, trend, lot, relief, onClose, onEdit, closeLabel = "Fechar detalhe" }: Props) {
  const v = vigor?.value ?? null;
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
            {vigorLoading && !vigor ? "Carregando a imagem" : cls ? cls.label : "Sem leitura: nuvem sobre o Pasto"}
          </span>
          <span className="ml-auto">
            <TrendIcon trend={trend} />
          </span>
        </div>
        {vigor && vigor.validPct < CLEAN_PCT && v != null && (
          <p className="mt-1.5 text-[12px] text-palha-texto">Só {vigor.validPct}% do Pasto estava sem nuvem: o valor pode estar baixo.</p>
        )}
        <Sparkline series={series} date={date} pending={historyPending} />
      </section>

      {index && (
        <section aria-label={index.def.label} className="border-t border-nevoa px-4 py-3">
          <p className="text-[12px] text-tinta-suave">
            {index.def.label} · {index.def.name}
            {date ? ` em ${formatSceneDate(date)}` : ""}
          </p>
          <div className="mt-1 flex items-center gap-2.5">
            <span className="h-4 w-4 rounded ring-1 ring-tinta/10" style={{ background: indexColor(index.def, index.value, NDVI_SEM_DADO) }} aria-hidden />
            <span className="num text-[20px] leading-none font-semibold">{index.loading ? "…" : formatIndex(index.value)}</span>
            {!index.loading && index.value == null && <span className="text-[14px]">Sem leitura: nuvem sobre o Pasto</span>}
          </div>
          <p className="mt-1 text-[12px] text-tinta-suave">{index.def.hint}</p>
        </section>
      )}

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

      {relief && (
        <section aria-label="Relevo do Pasto" className="border-t border-nevoa px-4 py-3">
          <h3 className="text-[14px] font-semibold">Relevo</h3>
          <p className="num mt-0.5 text-[14px]">
            {Math.round(relief.min)} a {Math.round(relief.max)} m de altitude · declive médio {relief.slopeMean.toFixed(1).replace(".", ",")}%
          </p>
          <p className="text-[12px] text-tinta-suave">
            {slopeClass(relief.slopeMean).label}
            {(() => {
              const steep = relief.classPct.slice(3).reduce((a, b) => a + b, 0);
              return steep >= 1 ? ` · ${Math.round(steep)}% da área acima de ${SLOPE_CLASSES[2].max}% (difícil para máquina)` : "";
            })()}
          </p>
        </section>
      )}

      <div className="border-t border-nevoa px-4 py-3">
        {onEdit && (
          <button type="button" className="btn btn-secundario w-full" onClick={onEdit}>
          Editar Pasto
        </button>
        )}
      </div>
    </article>
  );
}

const W = 288;
const H = 92;
const PAD = { t: 6, b: 18, l: 0, r: 30 };

function Sparkline({ series, date, pending }: { series: HistoryPoint[] | undefined; date: string | null; pending: number }) {
  const pts = (series ?? []).filter((p) => p.ndvi != null && p.validPct >= 40) as Array<HistoryPoint & { ndvi: number }>;
  if (!series || (pts.length < 2 && pending > 0)) {
    return (
      <div className="mt-3">
        <div className="esqueleto h-[92px] w-full" />
        <p className="mt-1 text-[12px] text-tinta-suave">Montando o histórico com as últimas imagens limpas…</p>
      </div>
    );
  }
  if (pts.length < 2) {
    return <p className="mt-3 text-[12px] text-tinta-suave">Ainda não há imagens limpas suficientes para mostrar o histórico.</p>;
  }
  const t0 = pts[0].date;
  const span = Math.max(1, daysBetween(t0, pts[pts.length - 1].date));
  const x = (d: string) => PAD.l + (daysBetween(t0, d) / span) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - Math.min(1, Math.max(0, (v - 0.15) / 0.7))) * (H - PAD.t - PAD.b);

  // Linha só pelas leituras confiáveis; as com nuvem ficam de fora.
  const d = pts.map((p, k) => `${k ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.ndvi).toFixed(1)}`).join(" ");
  const sel = pts.find((p) => p.date === date);
  const vals = pts.map((p) => p.ndvi);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const fmt = (iso: string) => {
    const [yy, m, dd] = iso.split("-").map(Number);
    return `${dd} ${MESES_CURTOS[m - 1]}${yy !== new Date().getFullYear() ? ` ${yy}` : ""}`;
  };
  const summary = `NDVI nas últimas ${pts.length} imagens limpas: mínimo ${formatNdvi(min)}, máximo ${formatNdvi(max)}.`;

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
        {pts.map((p) => (
          <circle key={p.date} cx={x(p.date)} cy={y(p.ndvi)} r={p.date === date ? 4 : 2} fill={p.date === date ? ndviColor(p.ndvi) : "#1F2A24"} stroke="#1F2A24" strokeWidth={p.date === date ? 1.5 : 0} />
        ))}
        {sel && <line x1={x(sel.date)} x2={x(sel.date)} y1={PAD.t - 4} y2={H - PAD.b} stroke="#3E7B4F" strokeWidth={1} strokeDasharray="2 2" />}
        <text x={0} y={H - 2} fontSize={11} fill="#55625A">
          {fmt(pts[0].date)}
        </text>
        <text x={W - PAD.r} y={H - 2} textAnchor="end" fontSize={11} fill="#55625A">
          {fmt(pts[pts.length - 1].date)}
        </text>
      </svg>
      <figcaption className="mt-0.5 text-[12px] text-tinta-suave">
        {pending > 0 ? `Últimas imagens limpas (mais ${pending} chegando)` : `Últimas ${pts.length} imagens limpas`}
      </figcaption>
    </figure>
  );
}
