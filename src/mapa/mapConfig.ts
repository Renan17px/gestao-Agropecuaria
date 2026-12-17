import type { StyleSpecification } from "maplibre-gl";

/**
 * Provedores de mapa configuráveis por variável de ambiente (sem chave no código).
 * Os padrões não pedem chave; CONFIRA A LICENÇA de cada provedor antes de produção
 * (veja o README).
 */
export const MAP_STYLE_URL: string =
  import.meta.env.VITE_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/positron";

export const SATELLITE_TILES_URL: string =
  import.meta.env.VITE_SATELLITE_TILES_URL ||
  "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg";

export const SATELLITE_ATTRIBUTION: string =
  import.meta.env.VITE_SATELLITE_ATTRIBUTION ||
  '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless</a> por EOX IT Services GmbH (contém dados Copernicus Sentinel modificados, 2025)';

/** Crédito das imagens das passagens (Copernicus, uso livre com crédito). */
export const SENTINEL_ATTRIBUTION =
  'Passagens: <a href="https://registry.opendata.aws/sentinel-2-l2a-cogs/" target="_blank" rel="noopener">Sentinel-2 L2A</a> (contém dados Copernicus Sentinel modificados)';

/** Fundo liso usado se o provedor de mapa não responder. */
export const FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "fundo", type: "background", paint: { "background-color": "#EBEFE8" } }],
};

/** Vista inicial: Brasil inteiro, até os piquetes carregarem. */
export const BRASIL = { center: [-51.9, -14.2] as [number, number], zoom: 3.4 };
