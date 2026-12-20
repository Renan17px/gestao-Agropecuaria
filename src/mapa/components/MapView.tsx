import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Map as MLMap, Marker, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type ImageSource } from "maplibre-gl";
// O MapLibre 6 acha o worker por import.meta.url, o que quebra com o Vite: aponta à mão.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Paddock } from "../data/paddocks";
import { boundsOf, labelPoint, type Bounds, type PolygonGeometry, type Position } from "../geo/geometry";
import { BRASIL, FALLBACK_STYLE, MAP_STYLE_URL, SATELLITE_ATTRIBUTION, SATELLITE_TILES_URL, SENTINEL_ATTRIBUTION } from "../mapConfig";
import { NDVI_SEM_DADO, estimateMass, formatNdvi, formatThousands, massPoint } from "../ndvi";
import { INDICES, formatIndex, indexColor, indexRgb, type IndexDef } from "../indices";
import { vigorSource, type TrueColorImage, type VigorGrid } from "../vigor";
import type { Detail, Layer } from "./LayerSwitcher";
import { prefersReducedMotion } from "../motion";
import { DEM_MAX_ZOOM, TERRAIN_ATTRIBUTION, TERRAIN_TILES_URL, demIndex, slopeClass, slopeToDataUrl } from "../relevo/dem";
import type { Relief } from "../relevo/useRelief";
import { NO_PUBLIC_LAYERS, applyOfficialLayers, applyPublicLayers, type PublicLayers } from "../camadas/publicas";

/** Como mostrar o relevo. */
export type TerrainPaint = "nada" | "altitude" | "declividade";
export interface ReliefOptions {
  tresD: boolean;
  /** Quantas vezes exagerar a altura no 3D. */
  exagero: number;
  sombra: boolean;
  pintar: TerrainPaint;
}
export const RELIEF_OFF: ReliefOptions = { tresD: false, exagero: 2, sombra: false, pintar: "nada" };
export function reliefInUse(r: ReliefOptions): boolean {
  return r.tresD || r.sombra || r.pintar !== "nada";
}

export type Basemap = "claro" | "satelite";

export interface DrawState {
  vertices: Position[];
  problemPoint?: Position;
}

export interface MapViewHandle {
  /** Volta o mapa para o norte (sem girar), mantendo a inclinação. */
  resetNorth(): void;
  fitTo(bounds: Bounds, animate?: boolean): void;
  /** Move o mapa só se o piquete estiver fora da área visível. */
  ensureVisible(bounds: Bounds): void;
  center(): Position;
}

interface Props {
  paddocks: Paddock[];
  /** Cor do vigor por piquete, na data escolhida. */
  colors: Record<string, string>;
  /** Valor médio do índice mostrado, por piquete (null = nuvem). */
  values: Record<string, number | null>;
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
  layer: Layer;
  /** "ponto": cada pixel com sua cor; "piquete": uma cor por piquete (média). */
  detail: Detail;
  /** Valores ponto a ponto da data (null se a fonte não tem). */
  grid: VigorGrid | null;
  /** Ids dos piquetes na ordem usada em grid.owner. */
  gridIds: string[];
  /** Foto em cor natural da data. */
  trueColor: TrueColorImage | null;
  /** Celular: tocar num ponto mostra o valor em vez de abrir o detalhe. */
  tapShowsValue?: boolean;
  /** Relevo: 3D, sombra dos morros e cor do terreno. */
  relief?: ReliefOptions;
  /** Altitudes e declividade já calculadas (para a dica e a camada de declividade). */
  reliefData?: Relief | null;
  /** Camadas públicas (rios, APP, estradas, construções, CAR, embargos, MapBiomas). */
  publicLayers?: PublicLayers;
  /** Estado da fazenda (minúsculas), para a camada do CAR. */
  uf?: string | null;
  /** Tiles do MapBiomas (endereço do dia). */
  mapbiomasUrl?: string | null;
  /** Clique num ponto do mapa (para consultar CAR e embargos). */
  onMapClick?(lon: number, lat: number): void;
  /** Avisa quando o usuário gira/inclina o mapa (para mostrar o botão de voltar ao norte). */
  onBearing?(bearing: number, pitch: number): void;
}

setWorkerUrl(workerUrl);

const SRC = "piquetes";
const SRC_PIXELS = "pixels";
const SRC_FOTO = "foto";
const SRC_DRAW = "desenho";
const SRC_DEM_TERRENO = "dem-terreno";
const SRC_DEM_SOMBRA = "dem-sombra";
const SRC_DECLIVE = "declividade";
/** Do mais baixo ao mais alto da fazenda. */
const ALTITUDE_RAMP = ["#2E6B4E", "#7FA65A", "#E1D98A", "#C9925A", "#8A5A3C"];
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
  const tip = useRef<HTMLDivElement | null>(null);

  useImperativeHandle(ref, () => ({
    resetNorth() {
      mapRef.current?.easeTo({ bearing: 0, duration: prefersReducedMotion() ? 0 : 400 });
    },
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
    map.getCanvas().setAttribute("aria-label", "Mapa dos Pastos. Use as setas para mover e + ou - para aproximar.");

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
      showTip(e.point, e.lngLat.lng, e.lngLat.lat);
    });
    map.on("mouseout", () => hideTip());
    map.on("movestart", () => hideTip());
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
      p.onMapClick?.(e.lngLat.lng, e.lngLat.lat);
      // No toque não existe "passar o mouse": o valor do ponto aparece no toque.
      if (showTip(e.point, e.lngLat.lng, e.lngLat.lat)) {
        window.clearTimeout(tipTimer);
        tipTimer = window.setTimeout(hideTip, 4000);
        // No celular o detalhe cobriria o mapa: o toque só mostra o valor (o nome do piquete abre o detalhe).
        if (p.tapShowsValue) return;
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

    let tipTimer = 0;
    const hideTip = () => {
      if (tip.current) tip.current.style.display = "none";
    };
    /** Mostra o valor do pixel sob o ponto. Devolve false se não há valor a mostrar. */
    const showTip = (pt: { x: number; y: number }, lon: number, lat: number): boolean => {
      const p = propsRef.current;
      const el = tip.current;
      if (!el) return false;
      const g = p.grid;
      const i = g && !p.drawingActive ? g.pixelAt(lon, lat) : -1;
      const k = i >= 0 ? g!.owner[i] : 0;
      const relevo = reliefLine(p, lon, lat);
      if (!k) {
        if (!relevo) {
          hideTip();
          return false;
        }
        el.replaceChildren();
        const head = document.createElement("div");
        head.className = "num font-semibold";
        head.textContent = relevo.head;
        const sub = document.createElement("div");
        sub.className = "text-tinta-suave";
        sub.textContent = relevo.sub;
        el.append(head, sub);
        placeTip(el, pt);
        return true;
      }
      const v = g!.values[i];
      const def = layerIndex(p.layer);
      const nome = p.paddocks.find((x) => x.id === p.gridIds[k - 1])?.nome ?? "";
      el.replaceChildren();
      const head = document.createElement("div");
      head.className = "num font-semibold";
      const sub = document.createElement("div");
      sub.className = "text-tinta-suave";
      if (Number.isNaN(v)) {
        head.textContent = "Sem leitura";
        sub.textContent = `Nuvem ou sombra · ${nome}`;
      } else if (p.layer === "massa") {
        head.textContent = `≈ ${formatThousands(massPoint(v))} kg MS/ha`;
        sub.textContent = `NDVI ${formatNdvi(v)} · ${nome}`;
      } else {
        head.textContent = `${def.label} ${formatIndex(v)}`;
        sub.textContent = `${nome} · ponto de ${g!.resolution} m`;
      }
      const sw = document.createElement("span");
      sw.className = "mapa-dica-cor";
      sw.style.background = indexColor(def, v, NDVI_SEM_DADO);
      head.prepend(sw);
      el.append(head, sub);
      if (relevo) {
        const r = document.createElement("div");
        r.className = "text-tinta-suave";
        r.textContent = `${relevo.head} · ${relevo.sub}`;
        el.append(r);
      }
      placeTip(el, pt);
      return true;
    };
    const placeTip = (el: HTMLDivElement, pt: { x: number; y: number }) => {
      el.style.display = "block";
      const c = map.getContainer();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const right = pt.x + 14 + w <= c.clientWidth - 8;
      const x = Math.max(8, Math.min(c.clientWidth - w - 8, right ? pt.x + 14 : pt.x - 14 - w));
      const y = Math.max(8, Math.min(c.clientHeight - h - 8, pt.y - h - 10));
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };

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
    map.on("rotate", () => propsRef.current.onBearing?.(map.getBearing(), map.getPitch()));
    map.on("pitch", () => propsRef.current.onBearing?.(map.getBearing(), map.getPitch()));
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
      const nv = props.values[p.id];
      if (props.layer === "cor" || nv === undefined) val.textContent = "";
      else if (nv === null) val.textContent = "nuvem";
      else if (props.layer === "massa") {
        const m = estimateMass(nv)!;
        val.textContent = `${formatThousands(m.min)} a ${formatThousands(m.max)} kg/ha`;
      } else val.textContent = `${layerIndex(props.layer).label} ${formatIndex(nv)}`;
      val.hidden = !val.textContent;
      l.el.append(nome, val);
      l.el.dataset.selecionado = String(p.id === props.selectedId);
      l.el.style.visibility = p.id === props.hiddenId || props.drawingActive ? "hidden" : "";
    }
    updateLabelsRef.current();
  }, [props.paddocks, props.values, props.selectedId, props.hiddenId, props.drawingActive, props.layer]);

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

  // Fundo (claro ou satélite) e quanto o preenchimento dos piquetes cobre
  const pixelMode = props.layer !== "cor" && props.detail === "ponto" && !!props.grid;
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("satelite")) return;
    map.setLayoutProperty("satelite", "visibility", props.basemap === "satelite" ? "visible" : "none");
    // Ponto a ponto e cor natural: o piquete vira só contorno (continua clicável).
    const fill = pixelMode || props.layer === "cor" || (props.relief && props.relief.pintar !== "nada") ? 0 : props.basemap === "satelite" ? 0.62 : 0.8;
    map.setPaintProperty("piquetes-preenchimento", "fill-opacity", fill);
    // Sobre foto (cor natural ou fundo de satélite) o contorno escuro some: vira claro.
    const sobreFoto = props.layer === "cor" || (props.basemap === "satelite" && pixelMode);
    map.setPaintProperty("piquetes-contorno", "line-color", sobreFoto ? "#FAFBF8" : TINTA);
  }, [props.basemap, props.layer, pixelMode, props.relief?.pintar, styleReady]);

  // Pixels de vigor / massa
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("piquetes-preenchimento")) return;
    const g = props.grid;
    if (!pixelMode || !g) {
      if (map.getLayer(SRC_PIXELS)) map.setLayoutProperty(SRC_PIXELS, "visibility", "none");
      return;
    }
    const url = gridToDataUrl(g, layerIndex(props.layer));
    const src = map.getSource(SRC_PIXELS) as ImageSource | undefined;
    if (src) src.updateImage({ url, coordinates: g.corners });
    else {
      map.addSource(SRC_PIXELS, { type: "image", url, coordinates: g.corners });
      map.addLayer(
        { id: SRC_PIXELS, type: "raster", source: SRC_PIXELS, paint: { "raster-resampling": "nearest", "raster-fade-duration": 0, "raster-opacity": 0.92 } },
        "piquetes-preenchimento",
      );
    }
    map.setLayoutProperty(SRC_PIXELS, "visibility", "visible");
  }, [props.grid, pixelMode, props.layer, styleReady]);

  // Foto em cor natural da passagem
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("piquetes-preenchimento")) return;
    const t = props.trueColor;
    if (props.layer !== "cor" || !t) {
      if (map.getLayer(SRC_FOTO)) map.setLayoutProperty(SRC_FOTO, "visibility", "none");
      return;
    }
    const src = map.getSource(SRC_FOTO) as ImageSource | undefined;
    if (src) src.updateImage({ url: t.url, coordinates: t.corners });
    else {
      map.addSource(SRC_FOTO, { type: "image", url: t.url, coordinates: t.corners });
      map.addLayer({ id: SRC_FOTO, type: "raster", source: SRC_FOTO, paint: { "raster-fade-duration": 0 } }, map.getLayer(SRC_PIXELS) ? SRC_PIXELS : "piquetes-preenchimento");
    }
    map.setLayoutProperty(SRC_FOTO, "visibility", "visible");
  }, [props.trueColor, props.layer, styleReady]);


  // Relevo: 3D, sombra dos morros, altitude e declividade
  const relief = props.relief ?? RELIEF_OFF;
  // Desenhando, o mapa fica plano (marcar ponto em terreno inclinado confunde).
  const tresD = relief.tresD && !props.drawingActive;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("piquetes-preenchimento")) return;
    const anim = prefersReducedMotion() ? 0 : 900;
    if (reliefInUse(relief)) ensureDem(map);
    // 3D
    if (tresD) {
      map.setTerrain({ source: SRC_DEM_TERRENO, exaggeration: relief.exagero });
      map.dragRotate.enable();
      map.touchZoomRotate.enableRotation();
      map.touchPitch.enable();
      map.keyboard.enableRotation();
      map.setMaxPitch(75);
      map.setSky({ "sky-color": "#C9DCE6", "horizon-color": "#EEF2EA", "fog-color": "#EEF2EA", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.85, "atmosphere-blend": 0 });
      if (map.getPitch() < 20) map.easeTo({ pitch: 62, bearing: map.getBearing() || -20, duration: anim });
    } else if (map.getTerrain()) {
      map.setTerrain(null);
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
      map.touchPitch.disable();
      map.keyboard.disableRotation();
      map.easeTo({ pitch: 0, bearing: 0, duration: anim });
    }
    // Sombra dos morros
    if (relief.sombra && !map.getLayer("relevo-sombra")) {
      map.addLayer(
        {
          id: "relevo-sombra",
          type: "hillshade",
          source: SRC_DEM_SOMBRA,
          paint: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": "#2B3A30", "hillshade-highlight-color": "#FFFFFF", "hillshade-accent-color": "#3D4A40" },
        },
        "piquetes-preenchimento",
      );
    }
    if (map.getLayer("relevo-sombra")) map.setLayoutProperty("relevo-sombra", "visibility", relief.sombra ? "visible" : "none");
    // Altitude: cores da mais baixa (verde) à mais alta (marrom) DENTRO da fazenda.
    const range = props.reliefData?.range;
    if (relief.pintar === "altitude" && range) {
      const [lo, hi] = range;
      const parts: unknown[] = ["interpolate", ["linear"], ["elevation"]];
      ALTITUDE_RAMP.forEach((c, i) => parts.push(lo + ((hi - lo) * i) / (ALTITUDE_RAMP.length - 1), c));
      const ramp = parts as ExpressionSpecification;
      if (!map.getLayer("relevo-altitude")) {
        map.addLayer(
          { id: "relevo-altitude", type: "color-relief", source: SRC_DEM_SOMBRA, paint: { "color-relief-color": ramp, "color-relief-opacity": 0.75 } },
          map.getLayer("relevo-sombra") ? "relevo-sombra" : "piquetes-preenchimento",
        );
      } else map.setPaintProperty("relevo-altitude", "color-relief-color", ramp);
    }
    if (map.getLayer("relevo-altitude")) map.setLayoutProperty("relevo-altitude", "visibility", relief.pintar === "altitude" && range ? "visible" : "none");
    // Declividade (calculada aqui a partir das altitudes, nas classes da Embrapa)
    const rd = props.reliefData;
    if (relief.pintar === "declividade" && rd) {
      const url = slopeToDataUrl(rd.grid, rd.slope);
      const src = map.getSource(SRC_DECLIVE) as ImageSource | undefined;
      if (src) src.updateImage({ url, coordinates: rd.grid.corners });
      else {
        map.addSource(SRC_DECLIVE, { type: "image", url, coordinates: rd.grid.corners });
        map.addLayer({ id: SRC_DECLIVE, type: "raster", source: SRC_DECLIVE, paint: { "raster-fade-duration": 0, "raster-opacity": 0.85, "raster-resampling": "linear" } }, map.getLayer("relevo-sombra") ? "relevo-sombra" : "piquetes-preenchimento");
      }
    }
    if (map.getLayer(SRC_DECLIVE)) map.setLayoutProperty(SRC_DECLIVE, "visibility", relief.pintar === "declividade" && rd ? "visible" : "none");
    // Com o terreno pintado, o preenchimento do vigor atrapalha: o Pasto vira contorno.
    if (relief.pintar !== "nada") map.setPaintProperty("piquetes-preenchimento", "fill-opacity", 0);
  }, [tresD, relief.exagero, relief.sombra, relief.pintar, props.reliefData, styleReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Camadas públicas
  const pub = props.publicLayers ?? NO_PUBLIC_LAYERS;
  const farmLat = props.paddocks.length ? labelPoint(props.paddocks[0].geometria as PolygonGeometry)[1] : BRASIL.center[1];
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("piquetes-contorno")) return;
    applyPublicLayers(map, pub, farmLat, tresD, "piquetes-contorno");
    applyOfficialLayers(map, pub, props.uf ?? null, props.mapbiomasUrl ?? null, "piquetes-contorno");
  }, [pub.agua, pub.app, pub.estradas, pub.construcoes, pub.car, pub.embargo, pub.mapbiomas, props.uf, props.mapbiomasUrl, tresD, farmLat, styleReady]); // eslint-disable-line react-hooks/exhaustive-deps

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
  return (
    <>
      <div ref={container} style={{ position: "absolute", inset: 0 }} />
      <div ref={tip} className="mapa-dica" role="status" aria-live="off" style={{ display: "none" }} />
    </>
  );
});

/** Pinta a grade num PNG: cor contínua dentro dos piquetes, cinza onde a nuvem tapou, transparente fora. */
/** Índice usado para pintar a camada (a massa e a foto usam o NDVI). */
function layerIndex(l: Layer): IndexDef {
  return INDICES[l === "cor" || l === "massa" ? "ndvi" : l];
}

function gridToDataUrl(g: VigorGrid, def: IndexDef): string {
  const canvas = document.createElement("canvas");
  canvas.width = g.width;
  canvas.height = g.height;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(g.width, g.height);
  const d = img.data;
  const sem = hexToRgb(NDVI_SEM_DADO);
  for (let i = 0; i < g.owner.length; i++) {
    if (!g.owner[i]) continue;
    const v = g.values[i];
    const [r, gg, b] = Number.isNaN(v) ? sem : indexRgb(def, v);
    d[i * 4] = r;
    d[i * 4 + 1] = gg;
    d[i * 4 + 2] = b;
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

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
    map.addSource(SRC, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
      promoteId: "id",
      // O vigor vem das passagens do Sentinel-2: o crédito é exigência da licença Copernicus.
      attribution: vigorSource.kind === "sentinel" ? SENTINEL_ATTRIBUTION : undefined,
    });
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

/** Fontes de elevação (uma para o 3D e outra para sombra/cores, como pede o MapLibre). Só entram quando usadas. */
function ensureDem(map: MLMap) {
  for (const id of [SRC_DEM_TERRENO, SRC_DEM_SOMBRA]) {
    if (map.getSource(id)) continue;
    map.addSource(id, {
      type: "raster-dem",
      tiles: [TERRAIN_TILES_URL],
      encoding: "terrarium",
      tileSize: 256,
      maxzoom: DEM_MAX_ZOOM,
      ...(id === SRC_DEM_TERRENO ? { attribution: TERRAIN_ATTRIBUTION } : {}),
    });
  }
}

/** Linha de relevo da dica (altitude e declividade do ponto), quando o relevo está ligado. */
function reliefLine(p: Props, lon: number, lat: number): { head: string; sub: string } | null {
  const r = p.reliefData;
  if (!r || !p.relief || !reliefInUse(p.relief) || p.drawingActive) return null;
  const i = demIndex(r.grid, lon, lat);
  if (i < 0) return null;
  const s = r.slope[i];
  return {
    head: `Altitude ${Math.round(r.grid.elev[i])} m`,
    sub: `declive ${s < 10 ? s.toFixed(1).replace(".", ",") : Math.round(s)}% (${slopeClass(s).label.toLowerCase()})`,
  };
}
