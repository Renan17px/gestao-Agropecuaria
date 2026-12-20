import { describe, expect, it } from "vitest";
import { safeProperties, tileBbox3857, upstreamInfoUrl, upstreamTileUrl } from "./oficiaisProxy";
import { mapbiomasRequestUrl } from "./oficiais";
import { handleCamadas } from "../../../worker/index";

describe("camadas oficiais", () => {
  it("caixa do tile", () => {
    const [w, s, e, n] = tileBbox3857(0, 0, 0);
    expect(w).toBeCloseTo(-20037508.34, 1);
    expect(n).toBeCloseTo(20037508.34, 1);
    expect(e - w).toBeCloseTo(n - s);
  });
  it("CAR pede a camada do estado e recusa estado inválido", () => {
    const u = upstreamTileUrl("car", 14, 5000, 8000, "mg")!;
    expect(u).toContain("https://geoserver.car.gov.br/geoserver/sicar/ows?");
    expect(u).toContain("layers=sicar%3Asicar_imoveis_mg");
    expect(upstreamTileUrl("car", 14, 5000, 8000, "xx")).toBeNull();
    expect(upstreamTileUrl("car", 14, 5000, 8000, null)).toBeNull();
  });
  it("recusa fonte desconhecida e zoom fora da faixa", () => {
    expect(upstreamTileUrl("qualquer", 14, 1, 1, "mg")).toBeNull();
    expect(upstreamTileUrl("embargo", 3, 1, 1, null)).toBeNull();
    expect(upstreamTileUrl("embargo", 14, 2 ** 14, 1, null)).toBeNull();
  });
  it("clique vira WFS numa caixinha em volta do ponto", () => {
    const u = new URL(upstreamInfoUrl("embargo", -59.89, -6.87, null)!);
    expect(u.host).toBe("siscom.ibama.gov.br");
    expect(u.searchParams.get("typeName")).toBe("publica:vw_brasil_adm_embargo_a");
    expect(u.searchParams.get("bbox")).toBe("-59.890100,-6.870100,-59.889900,-6.869900");
  });
  it("tira nome e documento", () => {
    expect(safeProperties({ nom_pessoa: "Fulano", cpf_cnpj: "1", dat_embarg: "2020-01-01", area: 12, the_geom: "x" })).toEqual({ dat_embarg: "2020-01-01", area: "12" });
  });
  it("MapBiomas pede todas as classes", () => {
    const u = mapbiomasRequestUrl(2024);
    expect(u).toContain("subthemeKey=coverage_coverage-30m-droufo&legendKey=coverage-bypu14&year=2024&pixelValue=3&");
    expect(u.match(/pixelValue=/g)!.length).toBe(33);
    expect(u.endsWith("&tenantId=mapbiomas")).toBe(true);
  });
  it("Worker: repassa imagem, recusa XML de erro e pedido inválido", async () => {
    const png = async () => new Response(new Uint8Array([137, 80]), { headers: { "content-type": "image/png" } });
    const xml = async () => new Response("<ServiceException/>", { headers: { "content-type": "application/vnd.ogc.se_xml" } });
    const ok = await handleCamadas(new Request("https://x/camadas/tile/car/14/5000/8000.png?uf=MG"), png as typeof fetch);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect((await handleCamadas(new Request("https://x/camadas/tile/car/14/5000/8000.png?uf=MG"), xml as typeof fetch)).status).toBe(502);
    expect((await handleCamadas(new Request("https://x/camadas/tile/car/14/5000/8000.png"), png as typeof fetch)).status).toBe(400);
    expect((await handleCamadas(new Request("https://x/camadas/tile/evil.com/1/1/1.png"), png as typeof fetch)).status).toBe(400);
  });
  it("Worker: clique devolve só campos seguros", async () => {
    const geo = async () => Response.json({ features: [{ properties: { cod_imovel: "MG-1", nom_proprietario: "X" } }] });
    const r = await handleCamadas(new Request("https://x/camadas/info/car?lon=-45.6&lat=-22.3&uf=mg"), geo as typeof fetch);
    expect(await r.json()).toEqual({ features: [{ properties: { cod_imovel: "MG-1" } }] });
  });
});
