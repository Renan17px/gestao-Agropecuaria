import { X } from "lucide-react";
import { FIELD_LABEL, type OfficialFeature, type OfficialSource } from "../camadas/oficiais";

const TITULO: Record<OfficialSource, string> = { car: "CAR", embargo: "Embargo do IBAMA" };

function label(k: string): string {
  return FIELD_LABEL[k] ?? k.replace(/_/g, " ").replace(/^(dat|num|des|cod|nom|sig|qtd)\s/, "").replace(/^\w/, (c) => c.toUpperCase());
}
function value(k: string, v: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(v).toLocaleDateString("pt-BR", { timeZone: "UTC" });
  if (k === "area" || k === "m_fiscal") {
    const n = Number(v);
    if (Number.isFinite(n)) return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  }
  if (k === "status_imovel") return { AT: "Ativo", PE: "Pendente", SU: "Suspenso", CA: "Cancelado" }[v] ?? v;
  return v;
}

/** O que o CAR e o IBAMA dizem sobre o ponto tocado. */
export function OfficialInfo({
  loading,
  features,
  failed,
  asked,
  onClose,
  className = "",
}: {
  loading: boolean;
  features: OfficialFeature[];
  failed: OfficialSource[];
  asked: OfficialSource[];
  onClose(): void;
  className?: string;
}) {
  const vazios = asked.filter((s) => !failed.includes(s) && !features.some((f) => f.src === s));
  return (
    <section aria-label="Camadas oficiais neste ponto" className={`painel max-h-[50dvh] w-[min(360px,calc(100vw-16px))] overflow-y-auto p-3 text-[13px] ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-[14px] font-semibold">Neste ponto</h2>
        <button type="button" className="btn btn-leve btn-icone -mt-1 -mr-1 h-8 w-8" aria-label="Fechar" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {loading && <p role="status" className="text-tinta-suave">Consultando os órgãos oficiais…</p>}
      {!loading && (
        <>
          {features.map((f, i) => (
            <div key={i} className="mt-2 border-t border-nevoa pt-2 first:border-t-0">
              <p className={`font-semibold ${f.src === "embargo" ? "text-barro-texto" : ""}`}>{TITULO[f.src]}</p>
              <dl className="mt-0.5 grid grid-cols-[auto_1fr] gap-x-2">
                {Object.entries(f.props)
                  .slice(0, 8)
                  .map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-tinta-suave">{label(k)}</dt>
                      <dd className="min-w-0 break-words">{value(k, v)}</dd>
                    </div>
                  ))}
              </dl>
            </div>
          ))}
          {vazios.map((s) => (
            <p key={s} className="mt-1 text-tinta-suave">
              {s === "car" ? "Nenhum CAR neste ponto." : "Nenhum embargo do IBAMA neste ponto."}
            </p>
          ))}
          {failed.map((s) => (
            <p key={s} className="mt-1 text-barro-texto">
              O servidor {s === "car" ? "do CAR" : "do IBAMA"} não respondeu agora. Tente de novo em instantes.
            </p>
          ))}
          {features.some((f) => f.src === "car") && <p className="mt-2 text-[11px] text-tinta-suave">O CAR é autodeclarado: o limite é o que o dono desenhou.</p>}
        </>
      )}
    </section>
  );
}
