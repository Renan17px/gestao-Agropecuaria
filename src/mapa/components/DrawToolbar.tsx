import { Crosshair } from "lucide-react";
import type { Position } from "../geo/geometry";
import { findSelfIntersection, polygonAreaHa } from "../geo/geometry";

interface Props {
  vertices: Position[];
  error: string | null;
  redrawing: boolean;
  onCenterPoint(): void;
  onUndo(): void;
  onCancel(): void;
  onFinish(): void;
  className?: string;
}

export function DrawToolbar({ vertices, error, redrawing, onCenterPoint, onUndo, onCancel, onFinish, className = "" }: Props) {
  const area = vertices.length >= 3 && !findSelfIntersection(vertices) ? polygonAreaHa({ type: "Polygon", coordinates: [[...vertices, vertices[0]]] }) : null;
  return (
    <section aria-label={redrawing ? "Redesenhar contorno" : "Desenhar piquete"} className={`painel px-4 py-3 ${className}`}>
      <h2 className="text-[16px] font-semibold">{redrawing ? "Redesenhe o contorno" : "Desenhe o piquete"}</h2>
      <p className="mt-0.5 text-[14px] text-tinta-suave">
        Clique no mapa em cada canto da cerca. Para fechar, clique no primeiro ponto ou em Concluir.
      </p>
      <p className="num mt-1.5 text-[14px]" aria-live="polite">
        {vertices.length} {vertices.length === 1 ? "ponto" : "pontos"}
        {area != null && ` · ${area.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} ha`}
      </p>
      {error && (
        <p role="alert" className="mt-1.5 text-[14px] text-barro-texto">
          {error}
        </p>
      )}
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button type="button" className="btn btn-secundario" onClick={onCenterPoint} title="Marca um ponto no centro do mapa (útil com o teclado)">
          <Crosshair className="h-4 w-4" aria-hidden />
          Marcar no centro
        </button>
        <button type="button" className="btn btn-secundario" onClick={onUndo} disabled={vertices.length === 0}>
          Desfazer
        </button>
        <span className="flex-1" />
        <button type="button" className="btn btn-leve" onClick={onCancel}>
          Cancelar
        </button>
        <button type="button" className="btn btn-principal" onClick={onFinish} disabled={vertices.length < 3}>
          Concluir
        </button>
      </div>
    </section>
  );
}
