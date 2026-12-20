import { describe, expect, it } from "vitest";
import { chooseZoom, decodeTerrarium, demIndex, latToTileY, lonToTileX, reliefStats, slopeClass, slopePercent, tileXToLon, tileYToLat, type DemGrid } from "./dem";
import { pointInPolygon, type PolygonGeometry } from "../geo/geometry";

function rampGrid(dzPerPixel: number, z = 13): DemGrid {
  const w = 64, h = 64;
  const elev = new Float32Array(w * h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) elev[r * w + c] = 100 + c * dzPerPixel;
  const x0 = Math.floor(lonToTileX(-50, z)), y0 = Math.floor(latToTileY(-17, z));
  return { width: w, height: h, zoom: z, x0, y0, elev, corners: [[0, 0], [0, 0], [0, 0], [0, 0]] };
}

describe("relevo", () => {
  it("decodifica terrarium", () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(128, 100, 128)).toBeCloseTo(100.5);
  });
  it("tiles ida e volta", () => {
    expect(tileXToLon(lonToTileX(-59.89, 13), 13)).toBeCloseTo(-59.89, 9);
    expect(tileYToLat(latToTileY(-6.87, 13), 13)).toBeCloseTo(-6.87, 9);
  });
  it("zoom cabe no limite", () => {
    expect(chooseZoom([[-50, -17.01], [-49.99, -17]])).toBe(13);
    expect(chooseZoom([[-51, -18], [-49, -16]], 1024)).toBeLessThan(13);
  });
  it("declive de uma rampa", () => {
    const g = rampGrid(1); // 1 m por pixel
    const cell = (40075016.686 * Math.cos((17 * Math.PI) / 180)) / (256 * 2 ** 13);
    const s = slopePercent(g);
    expect(s[32 * 64 + 32]).toBeCloseTo((1 / cell) * 100, 0);
  });
  it("classes da Embrapa", () => {
    expect(slopeClass(2).label).toBe("Plano");
    expect(slopeClass(10).label).toBe("Ondulado");
    expect(slopeClass(80).label).toBe("Escarpado");
  });
  it("resumo dentro do polígono", () => {
    const g = rampGrid(0.5);
    const w = tileXToLon(g.x0 + 10 / 256, 13), e = tileXToLon(g.x0 + 20 / 256, 13);
    const n = tileYToLat(g.y0 + 10 / 256, 13), s = tileYToLat(g.y0 + 20 / 256, 13);
    const poly: PolygonGeometry = { type: "Polygon", coordinates: [[[w, n], [e, n], [e, s], [w, s], [w, n]]] };
    const st = reliefStats(g, slopePercent(g), [poly], pointInPolygon)!;
    expect(st.min).toBeGreaterThanOrEqual(105);
    expect(st.max).toBeLessThanOrEqual(110.5);
    expect(demIndex(g, (w + e) / 2, (n + s) / 2)).toBeGreaterThan(0);
  });
});

import { metersToPixels } from "../camadas/publicas";
describe("camadas públicas", () => {
  it("faixa de APP em metros vira pixels que dobram a cada zoom", () => {
    const e = metersToPixels(60, 0) as unknown as [string, unknown, unknown, number, number, number, number];
    expect(e[6] / e[4]).toBeCloseTo(2 ** 14);
    // zoom 16 no equador: ~1,19 m por pixel (tiles de 512) -> 60 m ≈ 50 px
    expect(e[4] * 2 ** (16 - 8)).toBeCloseTo(50.2, 0);
  });
});
