import { findSelfIntersection, hasDuplicateVertices, openRing, polygonAreaHa, type PolygonGeometry, type Position } from "./geometry";

export const MIN_AREA_HA = 1;

export interface ValidationResult {
  ok: boolean;
  /** Mensagem que diz o que corrigir. */
  message?: string;
  areaHa: number;
  /** Onde está o problema, para marcar no mapa. */
  problemPoint?: Position;
}

export function validatePolygon(poly: PolygonGeometry): ValidationResult {
  const outer = openRing(poly.coordinates[0] ?? []);
  const areaHa = outer.length >= 3 ? polygonAreaHa(poly) : 0;

  if (outer.length < 3) {
    return { ok: false, areaHa, message: "O contorno precisa de pelo menos 3 pontos. Continue clicando no mapa." };
  }
  if (hasDuplicateVertices(poly.coordinates[0])) {
    return { ok: false, areaHa, message: "Há dois pontos no mesmo lugar. Desfaça o último ponto e marque de novo." };
  }
  const cross = findSelfIntersection(poly.coordinates[0]);
  if (cross) {
    return {
      ok: false,
      areaHa,
      problemPoint: cross.point,
      message: `O contorno se cruza entre os lados ${cross.sideA} e ${cross.sideB}. Mova ou desfaça pontos até as linhas não se cruzarem.`,
    };
  }
  if (areaHa < MIN_AREA_HA) {
    return {
      ok: false,
      areaHa,
      message: `O piquete tem ${areaHa.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ha. A área mínima é 1 ha: aumente o contorno.`,
    };
  }
  return { ok: true, areaHa };
}
