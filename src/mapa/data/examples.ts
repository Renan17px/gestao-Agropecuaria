import type { PaddockInput } from "./paddocks";
import type { Position } from "../geo/geometry";

/**
 * Seis piquetes de exemplo, perto de Rio Verde (GO). A fazenda ainda não tem
 * coordenada própria, então os exemplos ficam num lugar fixo do Cerrado.
 */
const ORIGEM: Position = [-50.9338, -17.7462];
const M_LAT = 1 / 110_574; // graus por metro
const M_LON = 1 / (111_320 * Math.cos((ORIGEM[1] * Math.PI) / 180));

/** Converte metros (x leste, y norte) a partir da origem em lon/lat. */
const p = (x: number, y: number): Position => [
  Math.round((ORIGEM[0] + x * M_LON) * 1e7) / 1e7,
  Math.round((ORIGEM[1] + y * M_LAT) * 1e7) / 1e7,
];

const poligono = (pts: Array<[number, number]>) => {
  const ring = pts.map(([x, y]) => p(x, y));
  return { type: "Polygon" as const, coordinates: [[...ring, ring[0]]] };
};

const BASE: Array<Omit<PaddockInput, "is_exemplo">> = [
  { nome: "Baixada", tipo_capim: "Mombaça", status: "ativo", geometria: poligono([[0, 0], [420, 30], [400, 330], [-20, 300]]) },
  { nome: "Represa", tipo_capim: "Marandu", status: "ativo", geometria: poligono([[420, 30], [820, 0], [860, 340], [400, 330]]) },
  { nome: "Aroeira", tipo_capim: "Piatã", status: "ativo", geometria: poligono([[-20, 300], [400, 330], [380, 640], [10, 690], [-60, 520]]) },
  { nome: "Cocho", tipo_capim: "Marandu", status: "ativo", geometria: poligono([[400, 330], [860, 340], [880, 620], [380, 640]]) },
  { nome: "Mangueiro", tipo_capim: "Tifton 85", status: "ativo", geometria: poligono([[860, 340], [1120, 360], [1100, 560], [880, 620]]) },
  { nome: "Capoeira", tipo_capim: "Decumbens", status: "em_reforma", geometria: poligono([[820, 0], [1150, -40], [1120, 360], [860, 340]]) },
];

export const EXEMPLOS: PaddockInput[] = BASE.map((e) => ({ ...e, is_exemplo: true }));
