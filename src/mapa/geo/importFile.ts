import { closeRing, type PolygonGeometry, type Position, type Ring } from "./geometry";

export interface ImportedPolygon {
  name: string;
  geometry: PolygonGeometry;
}

export interface ImportResult {
  polygons: ImportedPolygon[];
  /** Avisos sobre o que foi ignorado. */
  warnings: string[];
}

const MAX_BYTES = 5 * 1024 * 1024;

export async function importPaddockFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_BYTES) throw new Error("O arquivo passa de 5 MB. Exporte só os piquetes da fazenda e tente de novo.");
  const name = file.name.toLowerCase();
  if (name.endsWith(".kmz")) throw new Error("Arquivos KMZ ainda não são aceitos. No Google Earth, salve como KML e importe de novo.");
  const text = await file.text();
  if (name.endsWith(".kml") || text.trimStart().startsWith("<")) return parseKml(text);
  return parseGeoJson(text);
}

function round(p: Position): Position {
  return [Math.round(p[0] * 1e7) / 1e7, Math.round(p[1] * 1e7) / 1e7];
}

function validLonLat([x, y]: Position) {
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90;
}

function cleanRing(raw: unknown): Ring | null {
  if (!Array.isArray(raw)) return null;
  const pts: Ring = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) return null;
    const pos = round([Number(p[0]), Number(p[1])]);
    if (!validLonLat(pos)) return null;
    pts.push(pos);
  }
  return pts.length >= 3 ? closeRing(pts) : null;
}

function toPolygons(geom: unknown): { polys: PolygonGeometry[]; skipped: boolean } {
  const g = geom as { type?: string; coordinates?: unknown; geometries?: unknown[] } | null;
  if (!g || typeof g !== "object") return { polys: [], skipped: true };
  const fromRings = (rings: unknown): PolygonGeometry | null => {
    if (!Array.isArray(rings)) return null;
    const clean = rings.map(cleanRing);
    if (!clean[0] || clean.some((r) => !r)) return null;
    return { type: "Polygon", coordinates: clean as Ring[] };
  };
  if (g.type === "Polygon") {
    const p = fromRings(g.coordinates);
    return p ? { polys: [p], skipped: false } : { polys: [], skipped: true };
  }
  if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
    const polys = g.coordinates.map(fromRings).filter(Boolean) as PolygonGeometry[];
    return { polys, skipped: polys.length !== g.coordinates.length };
  }
  if (g.type === "GeometryCollection" && Array.isArray(g.geometries)) {
    const all = g.geometries.map(toPolygons);
    return { polys: all.flatMap((a) => a.polys), skipped: all.some((a) => a.skipped) };
  }
  return { polys: [], skipped: true };
}

export function parseGeoJson(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("O arquivo não é um GeoJSON válido. Confira se ele foi exportado como GeoJSON ou KML.");
  }
  const d = data as { type?: string; features?: unknown[]; geometry?: unknown; properties?: Record<string, unknown> };
  const features: Array<{ geometry: unknown; properties?: Record<string, unknown> }> =
    d.type === "FeatureCollection" && Array.isArray(d.features)
      ? (d.features as Array<{ geometry: unknown; properties?: Record<string, unknown> }>)
      : d.type === "Feature"
        ? [{ geometry: d.geometry, properties: d.properties }]
        : [{ geometry: d }];

  const polygons: ImportedPolygon[] = [];
  let skipped = 0;
  for (const f of features) {
    const { polys, skipped: s } = toPolygons(f?.geometry);
    if (s) skipped++;
    const props = f?.properties ?? {};
    const base = String(props.nome ?? props.name ?? props.Name ?? props.NOME ?? "").trim();
    polys.forEach((geometry, i) => {
      const name = base ? (polys.length > 1 ? `${base} ${i + 1}` : base) : "";
      polygons.push({ name, geometry });
    });
  }
  return finish(polygons, skipped);
}

export function parseKml(text: string): ImportResult {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) {
    throw new Error("O arquivo KML está corrompido. Exporte de novo no Google Earth ou no programa de origem.");
  }
  const polygons: ImportedPolygon[] = [];
  let skipped = 0;
  const placemarks = Array.from(doc.getElementsByTagNameNS("*", "Placemark"));
  for (const pm of placemarks) {
    const nameEl = Array.from(pm.children).find((c) => c.localName === "name");
    const base = nameEl?.textContent?.trim() ?? "";
    const polys = Array.from(pm.getElementsByTagNameNS("*", "Polygon"));
    if (polys.length === 0) {
      skipped++;
      continue;
    }
    polys.forEach((polyEl, i) => {
      const ringOf = (tag: string) =>
        Array.from(polyEl.getElementsByTagNameNS("*", tag)).map((b) => b.getElementsByTagNameNS("*", "coordinates")[0]?.textContent ?? "");
      const outer = ringOf("outerBoundaryIs")[0];
      const inner = ringOf("innerBoundaryIs");
      const parse = (s: string) =>
        cleanRing(
          s
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((t) => t.split(",").map(Number)),
        );
      const o = outer ? parse(outer) : null;
      const holes = inner.map(parse);
      if (!o || holes.some((h) => !h)) {
        skipped++;
        return;
      }
      polygons.push({
        name: base ? (polys.length > 1 ? `${base} ${i + 1}` : base) : "",
        geometry: { type: "Polygon", coordinates: [o, ...(holes as Ring[])] },
      });
    });
  }
  return finish(polygons, skipped);
}

function finish(polygons: ImportedPolygon[], skipped: number): ImportResult {
  if (polygons.length === 0) {
    throw new Error("Nenhum polígono encontrado no arquivo. Os piquetes precisam estar desenhados como áreas, não como linhas ou pontos.");
  }
  const warnings: string[] = [];
  if (skipped > 0) warnings.push(`${skipped} ${skipped === 1 ? "item foi ignorado" : "itens foram ignorados"} por não ser área (linha, ponto ou coordenada inválida).`);
  return { polygons, warnings };
}
