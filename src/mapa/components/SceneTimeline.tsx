import { useMemo, useRef } from "react";
import type { Scene } from "../vigor";
import { CLEAN_PCT, MESES_CURTOS, daysBetween, formatSceneDate, todayIso } from "../ndvi";

interface Props {
  scenes: Scene[] | undefined;
  loading: boolean;
  value: string | null;
  onChange(date: string): void;
  className?: string;
  /** Erro ao buscar as passagens. */
  error?: string | null;
  onRetry?(): void;
  /** Fazenda sem piquetes: não há onde procurar passagens. */
  noArea?: boolean;
}

/** Passo do teclado: setas andam uma passagem; com Shift pulam para a próxima imagem limpa. */
export function stepScene(scenes: Scene[], current: string | null, key: string, shift: boolean): string | null {
  const n = scenes.length;
  if (!n) return null;
  const idx = Math.max(0, scenes.findIndex((s) => s.date === current));
  let next = idx;
  if (key === "ArrowLeft" || key === "ArrowDown") {
    next = idx - 1;
    if (shift) while (next > 0 && scenes[next].validPct < CLEAN_PCT) next--;
  } else if (key === "ArrowRight" || key === "ArrowUp") {
    next = idx + 1;
    if (shift) while (next < n - 1 && scenes[next].validPct < CLEAN_PCT) next++;
  } else if (key === "PageDown") next = idx - 6;
  else if (key === "PageUp") next = idx + 6;
  else if (key === "Home") next = 0;
  else if (key === "End") next = n - 1;
  else return null;
  return scenes[Math.min(n - 1, Math.max(0, next))].date;
}

export function SceneTimeline({ scenes, loading, value, onChange, className = "", error, onRetry, noArea }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const list = scenes ?? [];
  const idx = list.findIndex((s) => s.date === value);
  const sel = list[idx];

  const lastClean = useMemo(() => {
    for (let i = list.length - 1; i >= 0; i--) if (!list[i].estimated && list[i].validPct >= CLEAN_PCT) return list[i];
    return null;
  }, [list]);
  const staleDays = lastClean ? daysBetween(lastClean.date, todayIso()) : null;

  const months = useMemo(() => {
    const out: Array<{ i: number; label: string }> = [];
    list.forEach((s, i) => {
      const [y, m] = s.date.split("-").map(Number);
      const prev = list[i - 1]?.date.split("-").map(Number);
      if (i > 0 && prev && prev[1] !== m) out.push({ i, label: m === 1 ? `${MESES_CURTOS[0]} ${y}` : MESES_CURTOS[m - 1] });
    });
    return out;
  }, [list]);

  const pickAt = (clientX: number) => {
    const el = track.current;
    if (!el || !list.length) return;
    const r = el.getBoundingClientRect();
    const i = Math.min(list.length - 1, Math.max(0, Math.floor(((clientX - r.left) / r.width) * list.length)));
    if (list[i].date !== value) onChange(list[i].date);
  };

  if (noArea || error || (!loading && scenes && !list.length)) {
    return (
      <section aria-label="Linha do tempo das imagens" className={`painel flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${className}`}>
        <p className="text-[14px] text-tinta-suave" role={error ? "alert" : undefined}>
          {noArea
            ? "As passagens do satélite aparecem aqui depois do primeiro piquete."
            : error
              ? `As passagens do satélite não carregaram (${error}).`
              : "Nenhuma passagem do satélite sobre a fazenda nos últimos 12 meses."}
        </p>
        {error && onRetry && (
          <button type="button" className="btn btn-secundario" onClick={onRetry}>
            Tentar de novo
          </button>
        )}
      </section>
    );
  }

  if (loading || !list.length) {
    return (
      <section aria-label="Linha do tempo das imagens" className={`painel px-4 py-3 ${className}`}>
        <div className="esqueleto h-4 w-48" />
        <div className="esqueleto mt-3 h-8 w-full" />
      </section>
    );
  }

  const text = sel ? `${formatSceneDate(sel.date)}, ${sel.estimated ? "cerca de " : ""}${sel.validPct}% limpa` : "";
  const ruim = sel && sel.validPct < CLEAN_PCT;

  return (
    <section aria-label="Linha do tempo das imagens" className={`painel px-4 pt-2.5 pb-2 ${className}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <p className="num text-[16px] font-semibold" aria-hidden>
          {text}
        </p>
        {ruim && <p className="text-[12px] text-palha-texto">Muita nuvem nesta data: valores incertos</p>}
        {staleDays != null && staleDays > 10 && (
          <p className="ml-auto text-[12px] text-tinta-suave">Última imagem limpa há {staleDays} dias</p>
        )}
        {staleDays == null && <p className="ml-auto text-[12px] text-tinta-suave">Nenhuma imagem limpa nos últimos 12 meses</p>}
      </div>

      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Data da imagem de satélite"
        aria-valuemin={0}
        aria-valuemax={list.length - 1}
        aria-valuenow={Math.max(0, idx)}
        aria-valuetext={text}
        aria-describedby="linha-tempo-ajuda"
        className="relative mt-1.5 h-9 cursor-pointer touch-none select-none rounded-md"
        onKeyDown={(e) => {
          const next = stepScene(list, value, e.key, e.shiftKey);
          if (next) {
            e.preventDefault();
            e.stopPropagation();
            if (next !== value) onChange(next);
          }
        }}
        onPointerDown={(e) => {
          dragging.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          pickAt(e.clientX);
        }}
        onPointerMove={(e) => dragging.current && pickAt(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <div className="absolute inset-0 flex items-end" aria-hidden>
          {list.map((s, i) => {
            const selected = i === idx;
            const h = 4 + (s.validPct / 100) * 26;
            // Passagem ainda não conferida sobre a fazenda: traço mais apagado.
            const op = (s.validPct >= CLEAN_PCT ? 0.78 : s.validPct >= 30 ? 0.38 : 0.18) * (s.estimated ? 0.45 : 1);
            return (
              <div key={s.date} className="flex h-full flex-1 items-end justify-center">
                <span
                  className="transicao block w-[2px] rounded-full transition-[height,background-color]"
                  style={{
                    height: selected ? h + 4 : h,
                    width: selected ? 4 : undefined,
                    background: selected ? "var(--color-capim)" : `rgb(31 42 36 / ${op})`,
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className="relative mt-1 h-4 text-[12px] text-tinta-suave" aria-hidden>
        {months.map((m) => (
          <span key={m.i} className="absolute -translate-x-1/2 whitespace-nowrap max-sm:[&:nth-child(even)]:hidden" style={{ left: `${((m.i + 0.5) / list.length) * 100}%` }}>
            {m.label}
          </span>
        ))}
      </div>
      <p id="linha-tempo-ajuda" className="sr-only">
        Traços altos são imagens limpas; traços baixos e claros tiveram nuvem. Use as setas para andar entre as datas e Shift com seta para pular até a próxima imagem limpa.
      </p>
    </section>
  );
}
