import { describe, expect, it } from "vitest";
import { farmLocalTime, sunPosition } from "./sol";

describe("sol", () => {
  it("meio-dia no equinócio no equador: sol quase a pino", () => {
    const p = sunPosition(new Date(Date.UTC(2026, 2, 20, 12, 7)), 0, 0);
    expect(p.elevation).toBeGreaterThan(88);
  });
  it("manhã nasce no leste, tarde se põe no oeste", () => {
    const m = sunPosition(farmLocalTime("2026-12-20", 8, -45.6), -22.3, -45.6);
    const t = sunPosition(farmLocalTime("2026-12-20", 17, -45.6), -22.3, -45.6);
    expect(m.azimuth).toBeGreaterThan(60);
    expect(m.azimuth).toBeLessThan(130);
    expect(t.azimuth).toBeGreaterThan(230);
    expect(t.azimuth).toBeLessThan(300);
    expect(m.elevation).toBeGreaterThan(20);
  });
  it("noite: sol abaixo do horizonte", () => {
    expect(sunPosition(farmLocalTime("2026-06-21", 22, -59.9), -6.9, -59.9).elevation).toBeLessThan(0);
  });
});
