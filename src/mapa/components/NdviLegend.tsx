import { NDVI_CLASSES, NDVI_SEM_DADO, RAMP_MAX, RAMP_MIN, formatSceneDate, formatThousands, massPoint, rampGradient } from "../ndvi";
import type { Detail, Layer } from "./LayerSwitcher";

interface Props {
  layer: Layer;
  /** Modo de pintura efetivo (sem dados ponto a ponto vira "piquete"). */
  detail: Detail;
  date: string | null;
  className?: string;
}

const TICKS = [0.3, 0.45, 0.6, 0.75];

function tickLabel(v: number, layer: Layer) {
  return layer === "massa" ? formatThousands(massPoint(v)) : v.toFixed(2).replace(".", ",");
}

export function NdviLegend({ layer, detail, date, className = "" }: Props) {
  if (layer === "cor") {
    return (
      <section aria-label="Legenda" className={`painel max-w-[260px] px-3 py-2.5 ${className}`}>
        <h2 className="text-[12px] font-semibold">Cor natural</h2>
        <p className="mt-0.5 text-[12px] text-tinta-suave">
          Foto do Sentinel-2{date ? ` em ${formatSceneDate(date)}` : ""}, como o olho veria. Passe o mouse num piquete para ver o NDVI do ponto.
        </p>
      </section>
    );
  }

  const title = layer === "massa" ? "Massa estimada (kg de MS por ha)" : "Vigor (NDVI)";
  return (
    <section aria-label={`Legenda: ${title}`} className={`painel px-3 py-2.5 ${className}`}>
      <h2 className="text-[12px] font-semibold">{title}</h2>
      {detail === "ponto" ? (
        <>
          <div className="mt-1.5 h-2.5 w-[228px] rounded-sm" style={{ background: rampGradient() }} aria-hidden />
          <div className="num relative mt-1 h-4 w-[228px] text-[12px] text-tinta-suave" aria-hidden>
            {TICKS.map((t) => (
              <span key={t} className="absolute -translate-x-1/2" style={{ left: `${((t - RAMP_MIN) / (RAMP_MAX - RAMP_MIN)) * 100}%` }}>
                {tickLabel(t, layer)}
              </span>
            ))}
          </div>
          <p className="sr-only">
            Escala contínua, do marrom (baixo) ao verde escuro (alto). Marcas em {TICKS.map((t) => tickLabel(t, layer)).join(", ")}.
          </p>
        </>
      ) : (
        <>
          <ul className="mt-1.5 flex gap-0.5" aria-label="Classes">
            {NDVI_CLASSES.map((c) => (
              <li key={c.color} className="flex w-11 flex-col" title={`${c.label}: ${c.range}`}>
                <span className="h-2.5 w-full first:rounded-l" style={{ background: c.color }} aria-hidden />
                <span className="sr-only">
                  {c.label}, {c.range}
                </span>
              </li>
            ))}
          </ul>
          <div className="num mt-1 flex w-[228px] justify-between text-[12px] text-tinta-suave" aria-hidden>
            <span>baixo</span>
            {TICKS.map((t) => (
              <span key={t}>{tickLabel(t, layer)}</span>
            ))}
            <span>alto</span>
          </div>
        </>
      )}
      <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-tinta-suave">
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: NDVI_SEM_DADO }} aria-hidden />
        Sem leitura por nuvem
      </p>
    </section>
  );
}
