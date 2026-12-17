import { NDVI_CLASSES, NDVI_SEM_DADO } from "../ndvi";

export function NdviLegend({ className = "" }: { className?: string }) {
  return (
    <section aria-label="Legenda do vigor" className={`painel px-3 py-2.5 ${className}`}>
      <h2 className="text-[12px] font-semibold">Vigor (NDVI)</h2>
      <ul className="mt-1.5 flex gap-0.5" aria-label="Classes de vigor">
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
        <span>0,30</span>
        <span>0,45</span>
        <span>0,60</span>
        <span>0,75</span>
        <span>alto</span>
      </div>
      <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-tinta-suave">
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: NDVI_SEM_DADO }} aria-hidden />
        Sem leitura por nuvem
      </p>
    </section>
  );
}
