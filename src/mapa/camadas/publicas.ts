/**
 * Camadas públicas por cima do mapa, montadas sozinhas para qualquer fazenda.
 *
 * Fonte: OpenStreetMap (via OpenFreeMap, o mesmo provedor do mapa claro, sem chave).
 * Esquema OpenMapTiles: camadas "water", "waterway", "transportation" e "building".
 * A APP de beira de rio é ESTIMADA: a faixa mínima do Código Florestal (30 m de cada lado,
 * art. 4º, rios com menos de 10 m de largura). Não substitui o CAR nem a vistoria.
 */
import type { ExpressionSpecification, Map as MLMap } from "maplibre-gl";

export const OSM_TILEJSON_URL: string = import.meta.env.VITE_OSM_TILEJSON_URL || "https://tiles.openfreemap.org/planet";
const OSM_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">colaboradores do OpenStreetMap</a>';

export type PublicLayer = "agua" | "app" | "estradas" | "construcoes";
export type PublicLayers = Record<PublicLayer, boolean>;
export const NO_PUBLIC_LAYERS: PublicLayers = { agua: false, app: false, estradas: false, construcoes: false };

export const PUBLIC_LAYER_INFO: Array<{ id: PublicLayer; label: string; hint: string; color: string }> = [
  { id: "agua", label: "Rios, córregos e represas", hint: "Do OpenStreetMap. Córrego pequeno pode faltar.", color: "#3C89B8" },
  { id: "app", label: "APP de beira de rio (estimada)", hint: "Faixa mínima de 30 m de cada lado dos rios e córregos mapeados. Represa e nascente têm regra própria: confira no CAR.", color: "#2F8F5B" },
  { id: "estradas", label: "Estradas e carreadores", hint: "Rodovias, estradas de terra e trilhas mapeadas.", color: "#8C6B3F" },
  { id: "construcoes", label: "Construções", hint: "Casas, galpões e currais mapeados (em 3D ficam em pé).", color: "#6B5B4E" },
];

/** Largura de APP de cada lado do rio, em metros (rio com menos de 10 m). */
export const APP_METROS = 30;
const SRC_OWN = "osm-camadas";

/** Fonte do OpenStreetMap: aproveita a do estilo claro se já existir. */
function osmSource(map: MLMap): string {
  if (map.getSource("openmaptiles")) return "openmaptiles";
  if (!map.getSource(SRC_OWN)) map.addSource(SRC_OWN, { type: "vector", url: OSM_TILEJSON_URL, attribution: OSM_ATTRIBUTION });
  return SRC_OWN;
}

/**
 * Largura em pixels de uma faixa com `metros` no chão, em qualquer zoom.
 * Pixel no zoom z mede 156543 * cos(lat) / 2^z metros (tile de 512 do MapLibre: metade disso).
 */
export function metersToPixels(metros: number, lat: number): ExpressionSpecification {
  const mpp0 = (78271.517 * Math.cos((lat * Math.PI) / 180)); // metros por pixel no zoom 0 (tiles de 512)
  return ["interpolate", ["exponential", 2], ["zoom"], 8, (metros / mpp0) * 2 ** 8, 22, (metros / mpp0) * 2 ** 22];
}

const RIO: ExpressionSpecification = ["match", ["get", "class"], ["river", "canal"], true, false];

/** Liga e desliga as camadas. `lat` é a latitude da fazenda (para a APP em metros). `before`: camada que fica por cima. */
export function applyPublicLayers(map: MLMap, on: PublicLayers, lat: number, tresD: boolean, before: string) {
  const any = Object.values(on).some(Boolean);
  if (!any && !map.getLayer("pub-agua-area")) return;
  const src = osmSource(map);
  const add = (spec: Parameters<MLMap["addLayer"]>[0]) => {
    if (!map.getLayer(spec.id)) map.addLayer(spec, before);
  };

  // APP primeiro (fica embaixo da água)
  add({
    id: "pub-app-rio",
    type: "line",
    source: src,
    "source-layer": "waterway",
    filter: ["match", ["get", "class"], ["river", "stream", "canal"], true, false],
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: { "line-color": "#2F8F5B", "line-opacity": 0.28, "line-width": metersToPixels(APP_METROS * 2, lat) },
  });
  add({ id: "pub-agua-area", type: "fill", source: src, "source-layer": "water", layout: { visibility: "none" }, paint: { "fill-color": "#7FB8D6", "fill-opacity": 0.85 } });
  add({
    id: "pub-rios",
    type: "line",
    source: src,
    "source-layer": "waterway",
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": "#3C89B8",
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, ["case", RIO, 1.6, 0.8], 16, ["case", RIO, 5, 2.4]],
    },
  });
  add({
    id: "pub-estradas",
    type: "line",
    source: src,
    "source-layer": "transportation",
    filter: ["match", ["get", "class"], ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "track", "path"], true, false],
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": ["match", ["get", "class"], ["motorway", "trunk", "primary"], "#B4503A", ["secondary", "tertiary"], "#C9925A", "#8C6B3F"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, ["match", ["get", "class"], ["motorway", "trunk", "primary"], 2, ["track", "path"], 0.6, 1.2], 16, ["match", ["get", "class"], ["motorway", "trunk", "primary"], 7, ["track", "path"], 1.6, 4]],
      "line-dasharray": ["match", ["get", "class"], ["track", "path"], ["literal", [2, 1.5]], ["literal", [1, 0]]],
    },
  });
  add({
    id: "pub-construcoes",
    type: "fill-extrusion",
    source: src,
    "source-layer": "building",
    layout: { visibility: "none" },
    paint: {
      "fill-extrusion-color": "#C9B8A3",
      "fill-extrusion-opacity": 0.9,
      "fill-extrusion-base": 0,
      "fill-extrusion-height": 4,
    },
  });

  const vis = (id: string, v: boolean) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", v ? "visible" : "none");
  vis("pub-agua-area", on.agua);
  vis("pub-rios", on.agua);
  vis("pub-app-rio", on.app);
  vis("pub-estradas", on.estradas);
  vis("pub-construcoes", on.construcoes);
  if (map.getLayer("pub-construcoes")) {
    // Em pé no 3D (altura do OSM ou 4 m); no mapa plano fica achatado.
    map.setPaintProperty("pub-construcoes", "fill-extrusion-height", tresD ? ["coalesce", ["get", "render_height"], 4] : 0);
  }
  for (const id of ["pub-app-rio"]) if (map.getLayer(id)) map.setPaintProperty(id, "line-width", metersToPixels(APP_METROS * 2, lat));
}
