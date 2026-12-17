import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Map as MLMap, Marker, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
// O MapLibre 6 acha o worker por import.meta.url, o que quebra com o Vite: aponta à mão.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Paddock } from "../data/paddocks";
import { boundsOf, labelPoint, type Bounds, type PolygonGeometry, type Position } from "../geo/geometry";
import { BRASIL, FALLBACK_STYLE, MAP_STYLE_URL, SATELLITE_ATTRIBUTION, SATELLITE_TILES_URL } from "../mapConfig";
import { NDVI_SEM_DADO, formatNdvi } from "../ndvi";
import { prefersReducedMotion } from "../motion";

export type Basemap = "claro" | "satelite";

export interface DrawState {
  vertices: Position[];
  problemPoint?: Position;
}

export interface MapViewHandle {
  fitTo(bounds: Bounds, animate?: boolean): void;
  /** Move o mapa só se o piquete estiver fora da área visível. */
  ensureVisible(bounds: Bounds): void;
  center(): Position;
}

interface Props {
  paddocks: Paddock[];
  /** Cor do vigor por piquete, na data escolhida. */
  colors: Record<string, string>;
  ndvi: Record<string, number | null>;
  selectedId: string | null;
  /** Piquete escondido (o que está sendo redesenhado). */
  hiddenId?: string | null;
  onSelect(id: string | null): void;
  basemap: Basemap;
  /** Chamado quando os tiles de satélite falham (status HTTP, se houver). */
  onSatelliteError?(status: number | null): void;
  drawing: DrawState | null;
  /** true enquanto o usuário marca pontos (cliques viram vértices). */
  drawingActive: boolean;
  onAddVertex(p: Position): void;
  onFinishDrawing(): void;
  padding: { top: number; right: number; bottom: number; left: number };
}

setWorkerUrl(workerUrl);

const SRC = "piquetes";
const SRC_DRAW = "desenho";
const TINTA = "#1F2A24";
const BARRO = "#B4503A";

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const f = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${f(r1, r2)}${f(g1, g2)}${f(b1, b2)}`;
}

function featureCollection(paddocks: Paddock[], hiddenId?: string | null): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: paddocks
      .filter((p) => p.id !== hiddenId)
      .map((p) => ({ type: "Feature", properties: { id: p.id, nome: p.nome }, geometry: p.geometria as Polygon })),
  };
}

function drawCollection(d: DrawState | null, cursor: Position | null): FeatureCollection {
  if (!d) return { type: "FeatureCollection", features: [] };
  const closed = !cursor && d.vertices.length >= 3;
  const features: Feature[] = [];
  const v = d.vertices;
  if (v.length >= 3) {
    features.push({ type: "Feature", properties: { kind: "area" }, geometry: { type: "Polygon", coordinates: [[...v, v[0]]] } });
  }
  if (v.length >= 1) {
    const line = cursor ? [...v, cursor] : v;
    const ring = closed ? [...v, v[0]] : line;
    if (ring.length >= 2) features.push({ type: "Feature", properties: { kind: "linha" }, geometry: { type: "LineString", coordinates: ring } });
    if (cursor && v.length >= 2) {
      features.push({ type: "Feature", properties: { kind: "fechamento" }, geometry: { type: "LineString", coordinates: [cursor, v[0]] } });
    }
  }
  v.forEach((p, i) => features.push({ type: "Feature", properties: { kind: i === 0 ? "primeiro" : "vertice" }, geometry: { type: "Point", coordinates: p } }));
  if (d.problemPoint) features.push({ type: "Feature", properties: { kind: "problema" }, geometry: { type: "Point", coordinates: d.problemPoint } });
  return { type: "FeatureCollection", features };
}

export const MapView = forwardRef<MapViewHandle, Props>(function MapView(props, ref) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const shownColors = useRef<Record<string, string>>({});
  const labels = useRef(new Map<string, { marker: Marker; el: HTMLDivElement; bounds: Bounds }>());
  const cursor = useRef<Position | null>(null);
  const [styleReady, setStyleReady] = useState(0);
  const updateLabelsRef = useRef<() => void>(() => {});

  useImperativeHandle(ref, () => ({
    fitTo(bounds, animate = false) {
      const map = mapRef.current;
      if (!map) return;
      map.fitBounds(bounds, { padding: propsRef.current.padding, maxZoom: 16, duration: animate && !prefersReducedMotion() ? 300 : 0 });
    },
    ensureVisible(bounds) {
      const map = mapRef.current;
      if (!map) return;
      const pad = propsRef.current.padding;
      const a = map.project(bounds[0]);
      const b = map.project(bounds[1]);
      const c = map.getContainer();
      const inside =
        Math.min(a.x, b.x) >= pad.left && Math.max(a.x, b.x) <= c.clientWidth - pad.right &&
        Math.min(a.y, b.y) >= pad.top && Math.max(a.y, b.y) <= c.clientHeight - pad.bottom;
      if (!inside) map.fitBounds(bounds, { padding: pad, maxZoom: Math.max(map.getZoom(), 14), duration: prefersReducedMotion() ? 0 : 300 });
    },
    center() {
      const c = mapRef.current?.getCenter();
      return c ? [c.lng, c.lat] : BRASIL.center;
    },
  }));

  // Cria o mapa uma vez.
  useEffect(() => {
    const map = new MLMap({
      container: container.current!,
      style: MAP_STYLE_URL,
      center: BRASIL.center,
      zoom: BRASIL.zoom,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: 0,
    });
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;
    map.getCanvas().setAttribute("aria-label", "Mapa dos piquetes. Use as setas para mover e + ou - para aproximar.");

    let fellBack = false;
    let loaded = false;
    const fallback = () => {
      if (fellBack || loaded) return;
      fellBack = true;
      map.setStyle(FALLBACK_STYLE);
    };
    map.on("error", (e) => {
      const ev = e as typeof e & { sourceId?: string; error?: { status?: number; message?: string } };
      if (ev.sourceId === "satelite") {
        // Tile de satélite que não veio: avisa uma vez por ativação da camada.
        console.warn("Satélite:", ev.error?.status, ev.error?.message);
        if (propsRef.current.basemap === "satelite") propsRef.current.onSatelliteError?.(ev.error?.status ?? null);
        return;
      }
      // Falha ao baixar o estilo do provedor: segue com fundo liso.
      if (!loaded) fallback();
      else console.warn("Mapa:", ev.error?.message);
    });
    const timer = window.setTimeout(fallback, 8000);

    map.on("style.load", () => {
      loaded = true;
      window.clearTimeout(timer);
      addLayers(map);
      setStyleReady((n) => n + 1);
    });

    // Interação com piquetes
    map.on("mousemove", (e) => {
      const p = propsRef.current;
      if (p.drawingActive) {
        cursor.current = [e.lngLat.lng, e.lngLat.lat];
        (map.getSource(SRC_DRAW) as GeoJSONSource | undefined)?.setData(drawCollection(p.drawing, cursor.current));
        map.getCanvas().style.cursor = "crosshair";
        return;
      }
      const f = map.getLayer("piquetes-preenchimento") ? map.queryRenderedFeatures(e.point, { layers: ["piquetes-preenchimento"] })[0] : undefined;
      map.getCanvas().style.cursor = f ? "pointer" : "";
    });
    map.on("click", (e) => {
      const p = propsRef.current;
      if (p.drawingActive && p.drawing) {
        const v = p.drawing.vertices;
        // Clicar no primeiro ponto fecha o polígono.
        if (v.length >= 3) {
          const first = map.project(v[0] as [number, number]);
          if (Math.hypot(first.x - e.point.x, first.y - e.point.y) < 12) {
            p.onFinishDrawing();
            return;
          }
        }
        p.onAddVertex([Math.round(e.lngLat.lng * 1e7) / 1e7, Math.round(e.lngLat.lat * 1e7) / 1e7]);
        return;
      }
      const f = map.getLayer("piquetes-preenchimento") ? map.queryRenderedFeatures(e.point, { layers: ["piquetes-preenchimento"] })[0] : undefined;
      p.onSelect(f ? String(f.properties?.id) : null);
    });
    map.on("dblclick", (e) => {
      const p = propsRef.current;
      if (p.drawingActive) {
        e.preventDefault();
        p.onFinishDrawing();
      }
    });

    const updateLabels = () => {
      for (const { el, bounds } of labels.current.values()) {
        const a = map.project(bounds[0]);
        const b = map.project(bounds[1]);
        const w = Math.abs(b.x - a.x);
        const h = Math.abs(b.y - a.y);
        el.style.display = w > 84 && h > 34 ? "" : "none";
      }
    };
    map.on("zoom", updateLabels);
    map.on("moveend", updateLabels);
    updateLabelsRef.current = updateLabels;

    return () => {
      window.clearTimeout(timer);
      labels.current.forEach(({ marker }) => marker.remove());
      labels.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Dados dos piquetes
  useEffect(() => {
    const map = mapRef.current;
    const src = map?.getSource(SRC) as GeoJSONSource | undefined;
    if (!map || !src) return;
    src.setData(featureCollection(props.paddocks, props.hiddenId));
    // feature-state some ao trocar os dados: reaplica cores e seleção
    shownColors.current = {};
    applyColors(map, props.colors, false);
    applySelection(map, props.selectedId, null);
  }, [props.paddocks, props.hiddenId, styleReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rótulos (nome e valor) no centro de cada piquete
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const current = labels.current;
    const ids = new Set(props.paddocks.map((p) => p.id));
    for (const [id, l] of current) {
      if (!ids.has(id)) {
        l.marker.remove();
        current.delete(id);
      }
    }
    for (const p of props.paddocks) {
      let l = current.get(p.id);
      const bounds = boundsOf([p.geometria])!;
      if (!l) {
        const el = document.createElement("div");
        el.className = "mapa-rotulo-piquete";
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (!propsRef.current.drawingActive) propsRef.current.onSelect(p.id);
        });
        const marker = new Marker({ element: el, anchor: "center" }).setLngLat(labelPoint(p.geometria as PolygonGeometry)).addTo(map);
        l = { marker, el, bounds };
        current.set(p.id, l);
      } else {
        l.bounds = bounds;
        l.marker.setLngLat(labelPoint(p.geometria as PolygonGeometry));
      }
      l.el.replaceChildren();
      const nome = document.createElement("div");
      nome.textContent = p.nome;
      const val = document.createElement("div");
      val.className = "num";
      val.style.color = "#55625A";
      val.textContent = props.ndvi[p.id] === undefined ? "" : props.ndvi[p.id] === null ? "nuvem" : `NDVI ${formatNdvi(props.ndvi[p.id])}`;
      l.el.append(nome, val);
      l.el.dataset.selecionado = String(p.id === props.selectedId);
      l.el.style.visibility = p.id === props.hiddenId || props.drawingActive ? "hidden" : "";
    }
    updateLabelsRef.current();
  }, [props.paddocks, props.ndvi, props.selectedId, props.hiddenId, props.drawingActive]);

  // Cores do vigor, com transição suave ao trocar a data
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getSource(SRC)) return;
    return applyColors(map, props.colors, !prefersReducedMotion());
  }, [props.colors, styleReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seleção
  const prevSelected = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getSource(SRC)) return;
    applySelection(map, props.selectedId, prevSelected.current);
    prevSelected.current = props.selectedId;
  }, [props.selectedId, styleReady]);

  // Fundo: claro ou satélite
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("satelite")) return;
    map.setLayoutProperty("satelite", "visibility", props.basemap === "satelite" ? "visible" : "none");
    map.setPaintProperty("piquetes-preenchimento", "fill-opacity", props.basemap === "satelite" ? 0.62 : 0.8);
  }, [props.basemap, styleReady]);

  // Desenho
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (props.drawingActive) map.doubleClickZoom.disable();
    else {
      map.doubleClickZoom.enable();
      cursor.current = null;
      map.getCanvas().style.cursor = "";
    }
    (map.getSource(SRC_DRAW) as GeoJSONSource | undefined)?.setData(drawCollection(props.drawing, props.drawingActive ? cursor.current : null));
  }, [props.drawing, props.drawingActive, styleReady]);

  function applyColors(map: MLMap, target: Record<string, string>, animate: boolean) {
    const from = { ...shownColors.current };
    const ids = propsRef.current.paddocks.map((p) => p.id);
    const set = (t: number) => {
      for (const id of ids) {
        const to = target[id] ?? NDVI_SEM_DADO;
        const c = t >= 1 || !from[id] ? to : mix(from[id], to, t);
        map.setFeatureState({ source: SRC, id }, { cor: c });
        shownColors.current[id] = c;
      }
    };
    if (!animate) {
      set(1);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 260));
      set(1 - Math.pow(1 - t, 3));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }

  function applySelection(map: MLMap, id: string | null, prev: string | null) {
    if (prev && prev !== id) map.setFeatureState({ source: SRC, id: prev }, { selecionado: false });
    if (id) map.setFeatureState({ source: SRC, id }, { selecionado: true });
  }

  // Estilo inline: o CSS do MapLibre (fora das camadas do Tailwind) força position: relative.
  return <div ref={container} style={{ position: "absolute", inset: 0 }} />;
});

function addLayers(map: MLMap) {
  if (!map.getSource("satelite")) {
    map.addSource("satelite", {
      type: "raster",
      tiles: [SATELLITE_TILES_URL],
      tileSize: 256,
      maxzoom: 15,
      attribution: SATELLITE_ATTRIBUTION,
    });
    map.addLayer({ id: "satelite", type: "raster", source: "satelite", layout: { visibility: "none" } });
  }
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id" });
    map.addLayer({
      id: "piquetes-preenchimento",
      type: "fill",
      source: SRC,
      paint: {
        "fill-color": ["coalesce", ["feature-state", "cor"], NDVI_SEM_DADO],
        "fill-opacity": 0.8,
      },
    });
    map.addLayer({
      id: "piquetes-contorno",
      type: "line",
      source: SRC,
      layout: { "line-join": "round" },
      paint: {
        "line-color": TINTA,
        "line-opacity": ["case", ["boolean", ["feature-state", "selecionado"], false], 1, 0.55],
        "line-width": ["case", ["boolean", ["feature-state", "selecionado"], false], 3.5, 1.2],
      },
    });
  }
  if (!map.getSource(SRC_DRAW)) {
    map.addSource(SRC_DRAW, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "desenho-area",
      type: "fill",
      source: SRC_DRAW,
      filter: ["==", ["get", "kind"], "area"],
      paint: { "fill-color": "#3E7B4F", "fill-opacity": 0.18 },
    });
    map.addLayer({
      id: "desenho-linha",
      type: "line",
      source: SRC_DRAW,
      filter: ["in", ["get", "kind"], ["literal", ["linha", "fechamento"]]],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": TINTA,
        "line-width": 2,
        "line-dasharray": ["case", ["==", ["get", "kind"], "fechamento"], ["literal", [2, 2]], ["literal", [1, 0]]],
      },
    });
    map.addLayer({
      id: "desenho-vertices",
      type: "circle",
      source: SRC_DRAW,
      filter: ["in", ["get", "kind"], ["literal", ["vertice", "primeiro"]]],
      paint: {
        "circle-radius": ["case", ["==", ["get", "kind"], "primeiro"], 6, 4.5],
        "circle-color": "#FAFBF8",
        "circle-stroke-color": TINTA,
        "circle-stroke-width": 2,
      },
    });
    map.addLayer({
      id: "desenho-problema",
      type: "circle",
      source: SRC_DRAW,
      filter: ["==", ["get", "kind"], "problema"],
      paint: { "circle-radius": 8, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": BARRO, "circle-stroke-width": 3 },
    });
  }
}
