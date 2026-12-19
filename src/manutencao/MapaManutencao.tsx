// Mapa da Manutenção de Pastos: satélite normal, só com o contorno dos
// Pastos pintado pela situação da manutenção (sem índices de vigor).
import { useEffect, useRef, useState } from "react";
import { Map as MLMap, Marker, NavigationControl, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
// O MapLibre 6 acha o worker por import.meta.url, o que quebra com o Vite: aponta à mão.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { FeatureCollection, Polygon } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Paddock } from "@/mapa/data/paddocks";
import { boundsOf, labelPoint, type Bounds, type PolygonGeometry } from "@/mapa/geo/geometry";
import { BRASIL, SATELLITE_ATTRIBUTION, SATELLITE_TILES_URL } from "@/mapa/mapConfig";
import { prefersReducedMotion } from "@/mapa/motion";

setWorkerUrl(workerUrl);

const SRC = "pastos";

const ESTILO: StyleSpecification = {
  version: 8,
  sources: {
    satelite: { type: "raster", tiles: [SATELLITE_TILES_URL], tileSize: 256, maxzoom: 15, attribution: SATELLITE_ATTRIBUTION },
    [SRC]: { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id" },
  },
  layers: [
    { id: "fundo", type: "background", paint: { "background-color": "#2E3A30" } },
    { id: "satelite", type: "raster", source: "satelite", paint: { "raster-fade-duration": 0 } },
    {
      id: "pastos-preenchimento",
      type: "fill",
      source: SRC,
      paint: {
        "fill-color": ["coalesce", ["feature-state", "cor"], "#A7ADA6"],
        "fill-opacity": ["case", ["boolean", ["feature-state", "selecionado"], false], 0.4, 0.22],
      },
    },
    {
      id: "pastos-halo",
      type: "line",
      source: SRC,
      layout: { "line-join": "round" },
      paint: { "line-color": "#0E1410", "line-opacity": 0.55, "line-width": ["case", ["boolean", ["feature-state", "selecionado"], false], 7, 4.5] },
    },
    {
      id: "pastos-contorno",
      type: "line",
      source: SRC,
      layout: { "line-join": "round" },
      paint: {
        "line-color": ["case", ["boolean", ["feature-state", "selecionado"], false], "#FFFFFF", ["coalesce", ["feature-state", "cor"], "#A7ADA6"]],
        "line-width": ["case", ["boolean", ["feature-state", "selecionado"], false], 3.5, 2.5],
      },
    },
  ],
};

interface Props {
  paddocks: Paddock[];
  /** Cor da situação de cada Pasto. */
  cores: Record<string, string>;
  /** Linha curta embaixo do nome (ex.: "2 a fazer"). */
  legendas: Record<string, string>;
  selectedId: string | null;
  onSelect(id: string | null): void;
}

function colecao(paddocks: Paddock[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: paddocks.map((p) => ({ type: "Feature", properties: { id: p.id, nome: p.nome }, geometry: p.geometria as Polygon })),
  };
}

export function MapaManutencao({ paddocks, cores, legendas, selectedId, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const rotulos = useRef(new Map<string, { marker: Marker; el: HTMLDivElement; bounds: Bounds }>());
  const enquadrado = useRef<string>("");
  const mostrarRotulosRef = useRef<() => void>(() => {});
  const [pronto, setPronto] = useState(false);
  const [semSatelite, setSemSatelite] = useState(false);

  useEffect(() => {
    const map = new MLMap({
      container: box.current!,
      style: ESTILO,
      center: BRASIL.center,
      zoom: BRASIL.zoom,
      maxZoom: 18,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: 0,
      cooperativeGestures: false,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), "top-right");
    map.getCanvas().setAttribute("aria-label", "Mapa de satélite dos Pastos. Clique num Pasto para ver a manutenção dele.");
    mapRef.current = map;
    let avisou = false;
    map.on("error", (e) => {
      const ev = e as typeof e & { sourceId?: string };
      if (ev.sourceId === "satelite" && !avisou) {
        avisou = true;
        setSemSatelite(true);
      }
    });
    map.on("load", () => setPronto(true));
    // A grade da página muda o tamanho do mapa depois de criado (e ao girar o celular).
    const obs = new ResizeObserver(() => map.resize());
    obs.observe(box.current!);
    map.on("mousemove", "pastos-preenchimento", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "pastos-preenchimento", () => (map.getCanvas().style.cursor = ""));
    map.on("click", (e) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ["pastos-preenchimento"] })[0];
      onSelectRef.current(f ? String(f.properties?.id) : null);
    });
    const mostrarRotulos = () => {
      for (const { el, bounds } of rotulos.current.values()) {
        const a = map.project(bounds[0]);
        const b = map.project(bounds[1]);
        el.style.display = Math.abs(b.x - a.x) > 70 && Math.abs(b.y - a.y) > 28 ? "" : "none";
      }
    };
    map.on("zoom", mostrarRotulos);
    map.on("moveend", mostrarRotulos);
    mostrarRotulosRef.current = mostrarRotulos;
    const atual = rotulos.current;
    return () => {
      obs.disconnect();
      atual.forEach(({ marker }) => marker.remove());
      atual.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Contornos e enquadramento
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pronto) return;
    (map.getSource(SRC) as GeoJSONSource).setData(colecao(paddocks));
    const chave = paddocks.map((p) => p.id).join();
    if (chave && enquadrado.current !== chave) {
      map.resize();
      const b = boundsOf(paddocks.map((p) => p.geometria));
      if (b) map.fitBounds(b, { padding: 40, maxZoom: 16, duration: 0 });
      enquadrado.current = chave;
    }
  }, [paddocks, pronto]);

  // Cores e seleção
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pronto) return;
    for (const p of paddocks) {
      map.setFeatureState({ source: SRC, id: p.id }, { cor: cores[p.id] ?? "#A7ADA6", selecionado: p.id === selectedId });
    }
  }, [paddocks, cores, selectedId, pronto]);

  // Leva o Pasto escolhido (pela lista) para dentro da tela
  useEffect(() => {
    const map = mapRef.current;
    const p = paddocks.find((x) => x.id === selectedId);
    if (!map || !pronto || !p) return;
    const b = boundsOf([p.geometria]);
    if (!b) return;
    const a = map.project(b[0]);
    const c = map.project(b[1]);
    const el = map.getContainer();
    const dentro = Math.min(a.x, c.x) >= 0 && Math.max(a.x, c.x) <= el.clientWidth && Math.min(a.y, c.y) >= 0 && Math.max(a.y, c.y) <= el.clientHeight;
    if (!dentro) map.fitBounds(b, { padding: 60, maxZoom: Math.max(map.getZoom(), 15), duration: prefersReducedMotion() ? 0 : 300 });
  }, [selectedId, paddocks, pronto]);

  // Rótulos: nome e situação no meio de cada Pasto
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pronto) return;
    const atual = rotulos.current;
    const ids = new Set(paddocks.map((p) => p.id));
    for (const [id, r] of atual) if (!ids.has(id)) { r.marker.remove(); atual.delete(id); }
    for (const p of paddocks) {
      let r = atual.get(p.id);
      const bounds = boundsOf([p.geometria])!;
      if (!r) {
        const el = document.createElement("div");
        el.setAttribute("role", "button");
        el.className = "manut-rotulo";
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onSelectRef.current(p.id);
        });
        const marker = new Marker({ element: el, anchor: "center" }).setLngLat(labelPoint(p.geometria as PolygonGeometry)).addTo(map);
        r = { marker, el, bounds };
        atual.set(p.id, r);
      } else {
        r.bounds = bounds;
        r.marker.setLngLat(labelPoint(p.geometria as PolygonGeometry));
      }
      r.el.replaceChildren();
      const nome = document.createElement("span");
      nome.className = "manut-rotulo-nome";
      nome.textContent = p.nome;
      r.el.append(nome);
      if (legendas[p.id]) {
        const sub = document.createElement("span");
        sub.className = "manut-rotulo-sub";
        const bola = document.createElement("i");
        bola.style.background = cores[p.id] ?? "#A7ADA6";
        sub.append(bola, legendas[p.id]);
        r.el.append(sub);
      }
      r.el.dataset.selecionado = String(p.id === selectedId);
    }
    mostrarRotulosRef.current();
  }, [paddocks, cores, legendas, selectedId, pronto]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl bg-[#2E3A30]">
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      {semSatelite && (
        <p className="absolute top-2 left-2 z-10 max-w-xs rounded-md bg-white/90 px-2.5 py-1.5 text-xs text-stone-700 shadow">
          As imagens de satélite não carregaram agora. Os Pastos continuam no mapa.
        </p>
      )}
    </div>
  );
}
