/** Utilidades de geometria em lon/lat (EPSG 4326). */
export type Position = [number, number];
export type Ring = Position[];
export interface PolygonGeometry {
  type: "Polygon";
  coordinates: Ring[];
}

const R = 6_378_137; // raio equatorial WGS84, o mesmo do PostGIS em geography
const rad = (d: number) => (d * Math.PI) / 180;

/** Área esférica de um anel fechado ou aberto, em m². */
export function ringAreaM2(ring: Ring): number {
  const pts = closeRing(ring);
  if (pts.length < 4) return 0;
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [lon1, lat1] = pts[i];
    const [lon2, lat2] = pts[i + 1];
    total += rad(lon2 - lon1) * (2 + Math.sin(rad(lat1)) + Math.sin(rad(lat2)));
  }
  return Math.abs((total * R * R) / 2);
}

export function polygonAreaHa(poly: PolygonGeometry): number {
  const [outer, ...holes] = poly.coordinates;
  const m2 = ringAreaM2(outer) - holes.reduce((s, h) => s + ringAreaM2(h), 0);
  return m2 / 10_000;
}

export function closeRing(ring: Ring): Ring {
  if (ring.length === 0) return ring;
  const [a, b] = [ring[0], ring[ring.length - 1]];
  return a[0] === b[0] && a[1] === b[1] ? ring : [...ring, a];
}

/** Anel sem o ponto repetido do fim. */
export function openRing(ring: Ring): Ring {
  const r = [...ring];
  if (r.length > 1) {
    const [a, b] = [r[0], r[r.length - 1]];
    if (a[0] === b[0] && a[1] === b[1]) r.pop();
  }
  return r;
}

function orient(a: Position, b: Position, c: Position): number {
  const v = (b[1] - a[1]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[1] - b[1]);
  return Math.abs(v) < 1e-18 ? 0 : v > 0 ? 1 : 2;
}

function onSegment(a: Position, b: Position, c: Position): boolean {
  return Math.min(a[0], c[0]) <= b[0] && b[0] <= Math.max(a[0], c[0]) && Math.min(a[1], c[1]) <= b[1] && b[1] <= Math.max(a[1], c[1]);
}

export function segmentsIntersect(p1: Position, q1: Position, p2: Position, q2: Position): boolean {
  const o1 = orient(p1, q1, p2);
  const o2 = orient(p1, q1, q2);
  const o3 = orient(p2, q2, p1);
  const o4 = orient(p2, q2, q1);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

function intersectionPoint(p1: Position, q1: Position, p2: Position, q2: Position): Position {
  const d = (p1[0] - q1[0]) * (p2[1] - q2[1]) - (p1[1] - q1[1]) * (p2[0] - q2[0]);
  if (Math.abs(d) < 1e-18) return p2;
  const t = ((p1[0] - p2[0]) * (p2[1] - q2[1]) - (p1[1] - p2[1]) * (p2[0] - q2[0])) / d;
  return [p1[0] + t * (q1[0] - p1[0]), p1[1] + t * (q1[1] - p1[1])];
}

/**
 * Primeiro cruzamento entre lados não vizinhos de um anel.
 * Lados numerados a partir de 1: o lado i liga o ponto i ao ponto i+1.
 */
export function findSelfIntersection(ring: Ring): { sideA: number; sideB: number; point: Position } | null {
  const pts = openRing(ring);
  const n = pts.length;
  if (n < 4) return null;
  for (let i = 0; i < n; i++) {
    const a1 = pts[i];
    const a2 = pts[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      // vizinhos dividem um ponto: não contam
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      const b1 = pts[j];
      const b2 = pts[(j + 1) % n];
      if (segmentsIntersect(a1, a2, b1, b2)) {
        return { sideA: i + 1, sideB: j + 1, point: intersectionPoint(a1, a2, b1, b2) };
      }
    }
  }
  return null;
}

export function hasDuplicateVertices(ring: Ring): boolean {
  const pts = openRing(ring);
  const seen = new Set<string>();
  for (const [x, y] of pts) {
    const k = `${x.toFixed(9)},${y.toFixed(9)}`;
    if (seen.has(k)) return true;
    seen.add(k);
  }
  return false;
}

export type Bounds = [[number, number], [number, number]];

export function boundsOf(polys: PolygonGeometry[]): Bounds | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of polys) for (const [x, y] of p.coordinates[0]) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}

function pointInRing([x, y]: Position, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(p: Position, poly: PolygonGeometry): boolean {
  const [outer, ...holes] = poly.coordinates;
  return pointInRing(p, outer) && !holes.some((h) => pointInRing(p, h));
}

function distToRing([x, y]: Position, ring: Ring): number {
  let min = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    const dx = bx - ax, dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
    const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
    if (d < min) min = d;
  }
  return min;
}

/**
 * Ponto bem dentro do polígono para o rótulo (busca em grade, refinada duas vezes).
 * Suficiente para piquetes; evita depender de biblioteca.
 */
export function labelPoint(poly: PolygonGeometry): Position {
  const b = boundsOf([poly])!;
  let best: Position = [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2];
  let bestD = pointInPolygon(best, poly) ? Math.min(...poly.coordinates.map((r) => distToRing(best, r))) : -1;
  let [minX, minY] = b[0];
  let [maxX, maxY] = b[1];
  for (let pass = 0; pass < 3; pass++) {
    const steps = 12;
    const sx = (maxX - minX) / steps, sy = (maxY - minY) / steps;
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
      const p: Position = [minX + i * sx, minY + j * sy];
      if (!pointInPolygon(p, poly)) continue;
      const d = Math.min(...poly.coordinates.map((r) => distToRing(p, r)));
      if (d > bestD) { bestD = d; best = p; }
    }
    [minX, maxX, minY, maxY] = [best[0] - sx * 2, best[0] + sx * 2, best[1] - sy * 2, best[1] + sy * 2];
  }
  return best;
}
