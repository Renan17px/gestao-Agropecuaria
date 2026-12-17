import { describe, expect, it } from "vitest";
import { computeIndex, computeNdvi, paddockStats, pixelIndex, rasterizePaddocks, validPctFromScl, type Projection, type UtmWindow } from "./grid";
import { pickPerDay, type S2Item } from "./stac";
import type { PolygonGeometry } from "../geo/geometry";

// "Projeção" plana: 1 grau = 1000 m, para as contas ficarem fáceis de conferir.
const flat: Projection = { forward: ([x, y]) => [x * 1000, y * 1000], inverse: ([x, y]) => [x / 1000, y / 1000] };
const sq = (x0: number, y0: number, x1: number, y1: number): PolygonGeometry => ({
  type: "Polygon",
  coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
});

// Janela 10 x 10 pixels de 10 m, canto superior esquerdo em (0, 100) m.
const win: UtmWindow = { x0: 0, y0: 100, width: 10, height: 10, res: 10 };

describe("rasterizePaddocks", () => {
  it("marca os pixels cujo centro cai dentro do piquete", () => {
    // quadrado de 0 a 50 m em x e de 50 a 100 m em y = 5 x 5 pixels no canto superior esquerdo
    const owner = rasterizePaddocks([sq(0, 0.05, 0.05, 0.1)], flat, win);
    expect(owner.reduce((a, b) => a + (b ? 1 : 0), 0)).toBe(25);
    expect(owner[0]).toBe(1);
    expect(owner[4]).toBe(1);
    expect(owner[5]).toBe(0);
    expect(owner[5 * 10]).toBe(0);
  });

  it("respeita buracos e separa piquetes", () => {
    const comBuraco: PolygonGeometry = {
      type: "Polygon",
      coordinates: [sq(0, 0, 0.1, 0.1).coordinates[0], sq(0.03, 0.03, 0.07, 0.07).coordinates[0]],
    };
    const owner = rasterizePaddocks([comBuraco], flat, win);
    expect(owner.reduce((a, b) => a + (b ? 1 : 0), 0)).toBe(100 - 16);
    const dois = rasterizePaddocks([sq(0, 0, 0.05, 0.1), sq(0.05, 0, 0.1, 0.1)], flat, win);
    expect(dois[0]).toBe(1);
    expect(dois[9]).toBe(2);
  });
});

describe("computeNdvi e médias", () => {
  it("calcula o NDVI com o deslocamento do L2A e descarta nuvem", () => {
    // refletância = dn * 0,0001 - 0,1 → vermelho 0,05 e infravermelho 0,35: NDVI 0,75
    const red = [1500, 1500, 0];
    const nir = [4500, 4500, 4500];
    const scl = [4, 9, 4]; // vegetação, nuvem alta, (sem dado na banda)
    const v = computeNdvi(red, nir, (i) => scl[i]);
    expect(v[0]).toBeCloseTo(0.75, 5);
    expect(Number.isNaN(v[1])).toBe(true);
    expect(Number.isNaN(v[2])).toBe(true);
  });

  it("média só com os pixels válidos e sem média quando a nuvem cobre 3/4", () => {
    const ndvi = new Float32Array([0.6, 0.8, NaN, NaN, NaN, NaN, NaN, NaN, 0.5]);
    const owner = new Uint16Array([1, 1, 1, 1, 2, 2, 2, 2, 2]);
    const [a, b] = paddockStats(ndvi, owner, 2);
    expect(a.value).toBeCloseTo(0.7, 3);
    expect(a.validPct).toBe(50);
    expect(b.value).toBeNull();
    expect(b.validPct).toBe(20); // 1 de 5: pouco para representar o piquete
  });

  it("porcentagem limpa pela SCL só dentro dos piquetes", () => {
    expect(validPctFromScl([4, 8, 4, 9], new Uint16Array([1, 1, 0, 0]))).toBe(50);
  });

  it("acha o pixel sob o ponto", () => {
    expect(pixelIndex(win, flat, 0.005, 0.095)).toBe(0);
    expect(pixelIndex(win, flat, 0.095, 0.005)).toBe(99);
    expect(pixelIndex(win, flat, 0.2, 0.05)).toBe(-1);
  });
});

describe("computeIndex", () => {
  it("aplica a fórmula do índice com várias bandas", () => {
    // NDMI = (B08 - B11) / (B08 + B11): 0,30 e 0,15 de refletância dão 1/3
    const v = computeIndex({ nir: [4000], swir16: [2500] }, (b) => (b.nir - b.swir16) / (b.nir + b.swir16), () => 4);
    expect(v[0]).toBeCloseTo(1 / 3, 5);
  });
});

describe("pickPerDay", () => {
  const base = { epsg: 32720, bands: {}, scl: "", visual: "" };
  it("fica com o bloco que cobre a fazenda e, empatado, com menos nuvem", () => {
    const farm: [number, number, number, number] = [-59.9, -6.9, -59.8, -6.8];
    const items: S2Item[] = [
      { ...base, id: "a", date: "2026-12-12", cloud: 10, bbox: [-59.85, -7, -59, -6] }, // cobre metade
      { ...base, id: "b", date: "2026-12-12", cloud: 40, bbox: [-60.3, -7.3, -59.3, -6.3] }, // cobre tudo
      { ...base, id: "c", date: "2026-12-07", cloud: 30, bbox: [-60.3, -7.3, -59.3, -6.3] },
      { ...base, id: "d", date: "2026-12-07", cloud: 20, bbox: [-60.3, -7.3, -59.3, -6.3] },
    ];
    expect(pickPerDay(items, farm).map((i) => i.id)).toEqual(["d", "b"]);
  });
});
