import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Menu } from "lucide-react";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { errorMessage } from "@/lib/errors";
import { MapView, RELIEF_OFF, reliefInUse, type Basemap, type MapViewHandle, type ReliefOptions } from "./components/MapView";
import { ReliefControl } from "./components/ReliefControl";
import { useRelief } from "./relevo/useRelief";
import { NO_PUBLIC_LAYERS, type PublicLayers } from "./camadas/publicas";
import { MAPBIOMAS_ANO, mapbiomasTiles, officialInfo, ufAt, type OfficialSource } from "./camadas/oficiais";
import { OfficialInfo } from "./components/OfficialInfo";
import { useQuery } from "@tanstack/react-query";
import { ListSkeleton, PaddockList } from "./components/PaddockList";
import { PaddockDetail } from "./components/PaddockDetail";
import { PaddockForm, type FormValues } from "./components/PaddockForm";
import { LayerSwitcher, type Detail, type Layer } from "./components/LayerSwitcher";
import { SceneTimeline, stepScene } from "./components/SceneTimeline";
import { NdviLegend } from "./components/NdviLegend";
import { DrawToolbar } from "./components/DrawToolbar";
import { ImportDialog } from "./components/ImportDialog";
import { AppMenu } from "./components/AppMenu";
import { Toast, type ToastMsg } from "./components/Toast";
import {
  MissingTableError,
  useDeleteExamples,
  useDeletePaddock,
  usePaddockLots,
  usePaddocks,
  useSavePaddock,
  useSavePaddocks,
  type PaddockLot,
} from "./data/paddocks";
import { EXEMPLOS } from "./data/examples";
import { boundsOf, polygonAreaHa, type PolygonGeometry, type Position } from "./geo/geometry";
import { validatePolygon } from "./geo/validate";
import { NDVI_SEM_DADO, formatSceneDate, ndviColor } from "./ndvi";
import { INDICES, indexColor, type IndexId } from "./indices";
import { defaultSceneDate, trendAt, useFarmArea, useHistory, useSceneVigor, useScenes, useTrueColor, type Trend } from "./vigor/useVigor";
import { vigorSource } from "./vigor";
import { useMediaQuery } from "./useMediaQuery";

/** Edição em andamento: desenho do contorno e depois os dados. */
interface Editor {
  id?: string;
  step: "desenho" | "dados";
  values: FormValues;
  geometry: PolygonGeometry | null;
}

const BLANK: FormValues = { nome: "", tipo_capim: "", status: "ativo" };

function isTyping(el: Element | null) {
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el as HTMLElement).isContentEditable);
}

export default function MapaPage() {
  const { farms, current, loading: farmsLoading, error: farmsError, selectFarm } = useFarm();
  const navigate = useNavigate();
  const desktop = useMediaQuery("(min-width: 768px)");
  const farmId = current?.id;
  const pode = usePode();
  const canEdit = pode.editar("pastos");
  const canDelete = canEdit && (current?.role === "dono" || current?.role === "gerente");

  // ---- dados
  const paddocksQ = usePaddocks(farmId);
  const lotsQ = usePaddockLots(farmId);
  const paddocks = useMemo(() => paddocksQ.data ?? [], [paddocksQ.data]);
  const area = useFarmArea(paddocks);
  const scenesQ = useScenes(area);
  const savePaddock = useSavePaddock(farmId);
  const savePaddocks = useSavePaddocks(farmId);
  const deletePaddock = useDeletePaddock(farmId);
  const deleteExamples = useDeleteExamples(farmId);

  // ---- estado da tela (único para mapa, lista e detalhe)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [layer, setLayer] = useState<Layer>("ndvi");
  const [detail, setDetail] = useState<Detail>("ponto");
  const [basemap, setBasemapState] = useState<Basemap>("claro");
  const [satNotice, setSatNotice] = useState<string | null>(null);
  const [reliefOpts, setReliefOpts] = useState<ReliefOptions>(RELIEF_OFF);
  const [bearing, setBearing] = useState(0);
  const [publicLayers, setPublicLayers] = useState<PublicLayers>(NO_PUBLIC_LAYERS);
  const reliefQ = useRelief(paddocks, reliefInUse(reliefOpts));

  // ---- camadas oficiais (CAR, IBAMA, MapBiomas)
  const farmCenter = useMemo(() => {
    const b = boundsOf(paddocks.map((p) => p.geometria));
    return b ? ([(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2] as Position) : null;
  }, [paddocks]);
  const ufQ = useQuery({
    queryKey: ["uf-do-ponto", farmCenter?.map((v) => v.toFixed(2)).join(",")],
    queryFn: () => ufAt(farmCenter![0], farmCenter![1]),
    enabled: publicLayers.car && !!farmCenter,
    staleTime: Infinity,
  });
  const uf = ufQ.data ?? current?.state?.toLowerCase() ?? null;
  const mapbiomasQ = useQuery({
    queryKey: ["mapbiomas-tiles", MAPBIOMAS_ANO],
    queryFn: ({ signal }) => mapbiomasTiles(MAPBIOMAS_ANO, signal),
    enabled: publicLayers.mapbiomas,
    staleTime: 2 * 3600_000,
    retry: 1,
  });
  const officialOn: OfficialSource[] = [...(publicLayers.car ? (["car"] as const) : []), ...(publicLayers.embargo ? (["embargo"] as const) : [])];
  const [infoAt, setInfoAt] = useState<Position | null>(null);
  const infoQ = useQuery({
    queryKey: ["camadas-oficiais-ponto", infoAt?.join(","), officialOn.join(","), uf],
    queryFn: ({ signal }) => officialInfo(officialOn, infoAt![0], infoAt![1], uf, signal),
    enabled: !!infoAt && officialOn.length > 0,
    staleTime: 10 * 60_000,
  });
  const layersNotice = publicLayers.mapbiomas && mapbiomasQ.isError ? "O MapBiomas não respondeu agora. Tente ligar a camada de novo em instantes." : null;
  const setBasemap = (b: Basemap) => {
    setSatNotice(null);
    setBasemapState(b);
  };
  const onSatelliteError = useCallback((status: number | null) => {
    // Volta ao fundo claro e diz o que houve (o status ajuda a achar a causa).
    setBasemapState("claro");
    setSatNotice(
      `As imagens de satélite não carregaram${status ? ` (o servidor de imagens respondeu ${status})` : " (o servidor de imagens não respondeu ou bloqueou o acesso)"}. O mapa voltou ao fundo claro.`,
    );
  }, []);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [vertices, setVertices] = useState<Position[]>([]);
  const [drawError, setDrawError] = useState<{ msg: string; point?: Position } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const mapRef = useRef<MapViewHandle>(null);
  const fittedFarm = useRef<string | null>(null);

  const say = useCallback((text: string, tone: ToastMsg["tone"] = "ok") => setToast({ id: Date.now(), text, tone }), []);

  // Data padrão: a imagem limpa mais recente.
  useEffect(() => {
    if (scenesQ.data && (!date || !scenesQ.data.some((s) => s.date === date))) setDate(defaultSceneDate(scenesQ.data));
  }, [scenesQ.data, date]);

  // Troca de fazenda: limpa a seleção e reenquadra.
  useEffect(() => {
    setSelectedId(null);
    setEditor(null);
    setVertices([]);
  }, [farmId]);

  // ---- valores na data escolhida
  // O NDVI sempre carrega (lista, tendência, massa, detalhe); outro índice só quando escolhido.
  const indexId: IndexId = layer === "cor" || layer === "massa" ? "ndvi" : layer;
  const indexDef = INDICES[indexId];
  const sceneQ = useSceneVigor(area, date);
  const indexQ = useSceneVigor(area, date, indexId, indexId !== "ndvi");
  // placeholderData mantém a data anterior na tela enquanto a nova chega
  const scene = sceneQ.data && sceneQ.data.date === date ? sceneQ.data : undefined;
  const sceneLoading = !!date && !!area && !scene && !sceneQ.isError;
  const shownQ = indexId === "ndvi" ? sceneQ : indexQ;
  const shown = shownQ.data && shownQ.data.date === date && shownQ.data.index === indexId ? shownQ.data : undefined;
  const shownLoading = !!date && !!area && !shown && !shownQ.isError;
  const history = useHistory(area, scenesQ.data, date, scene);
  const trueColorQ = useTrueColor(area, date, layer === "cor");
  // Na cor natural o valor no mouse é o NDVI.
  const grid = (layer === "cor" ? scene?.grid : shown?.grid) ?? null;
  const gridIds = useMemo(() => area?.paddocks.map((p) => p.id) ?? [], [area]);
  const effectiveDetail: Detail = grid ? detail : "pasto";
  const { values, colors, trends } = useMemo(() => {
    const values: Record<string, number | null> = {};
    const colors: Record<string, string> = {};
    const trends: Record<string, Trend> = {};
    if (shown && date) {
      for (const [id, v] of Object.entries(shown.stats)) {
        values[id] = v.value;
        // NDVI e massa por classes; os outros índices pela escala contínua
        colors[id] = indexId === "ndvi" ? ndviColor(v.value) : indexColor(indexDef, v.value, NDVI_SEM_DADO);
        // A tendência usa o histórico do NDVI
        if (indexId === "ndvi") trends[id] = trendAt(history.series[id], date);
      }
    }
    return { values, colors, trends };
  }, [shown, date, history.series, indexId, indexDef]);

  const layerStatus = (() => {
    const when = date ? formatSceneDate(date) : "";
    if (layer === "cor") {
      if (!vigorSource.getTrueColor) return "A cor natural precisa das imagens reais do satélite.";
      if (trueColorQ.isError) return `A foto de ${when} não carregou. Confira a internet e escolha a data de novo.`;
      if (trueColorQ.isFetching) return `Carregando a foto de ${when}…`;
      return null;
    }
    if (shownQ.isError) {
      const msg = shownQ.error instanceof Error ? shownQ.error.message : "";
      return msg.startsWith("Os outros índices") || msg.startsWith("Esta passagem") ? `${msg}.` : `A imagem de ${when} não carregou. Confira a internet e escolha a data de novo.`;
    }
    if (shownLoading) return `Carregando o ${indexDef.label} de ${when}…`;
    if (shown && !shown.grid && detail === "ponto") return "Ponto a ponto só com as imagens reais do satélite; aqui aparece a média de cada Pasto.";
    return null;
  })();

  const lots = useMemo(() => {
    const m: Record<string, PaddockLot> = {};
    for (const l of lotsQ.data ?? []) if (l.paddock_id && !m[l.paddock_id]) m[l.paddock_id] = l;
    return m;
  }, [lotsQ.data]);

  const selected = paddocks.find((p) => p.id === selectedId) ?? null;
  const hasExamples = paddocks.some((p) => p.is_exemplo);

  // ---- layout
  const padding = useMemo(
    () =>
      desktop
        ? { top: 40, right: selected || editor ? 360 : 40, bottom: 150, left: 376 }
        : { top: 72, right: 24, bottom: 200, left: 24 },
    [desktop, selected, editor],
  );

  // Enquadra os piquetes ao abrir a fazenda (sem animação de entrada).
  useEffect(() => {
    if (!farmId || !paddocksQ.isSuccess || fittedFarm.current === farmId) return;
    const b = boundsOf(paddocks.map((p) => p.geometria));
    if (b) {
      mapRef.current?.fitTo(b);
      fittedFarm.current = farmId;
    }
  }, [farmId, paddocksQ.isSuccess, paddocks]);

  // ---- seleção
  const select = useCallback(
    (id: string | null, fromList = false) => {
      if (editor) return;
      setSelectedId(id);
      if (id && !desktop) setSheetOpen(true);
      if (id && fromList) {
        const p = paddocks.find((x) => x.id === id);
        const b = p && boundsOf([p.geometria]);
        if (b) mapRef.current?.ensureVisible(b);
      }
    },
    [editor, desktop, paddocks],
  );

  // ---- desenho
  const startDrawing = (id?: string, values: FormValues = BLANK) => {
    setSelectedId(id ?? null);
    setEditor({ id, step: "desenho", values, geometry: null });
    setVertices([]);
    setDrawError(null);
    if (!desktop) setSheetOpen(false);
  };

  const addVertex = useCallback((p: Position) => {
    setVertices((v) => [...v, p]);
    setDrawError(null);
  }, []);

  const finishDrawing = useCallback(() => {
    if (vertices.length < 3) {
      setDrawError({ msg: "O contorno precisa de pelo menos 3 pontos. Continue clicando no mapa." });
      return;
    }
    const geometry: PolygonGeometry = { type: "Polygon", coordinates: [[...vertices, vertices[0]]] };
    const r = validatePolygon(geometry);
    if (!r.ok) {
      setDrawError({ msg: r.message!, point: r.problemPoint });
      return;
    }
    setDrawError(null);
    setEditor((e) => (e ? { ...e, step: "dados", geometry } : e));
    if (!desktop) setSheetOpen(true);
  }, [vertices, desktop]);

  const cancelEditor = () => {
    setEditor(null);
    setVertices([]);
    setDrawError(null);
    savePaddock.reset();
  };

  const saveEditor = async () => {
    if (!editor?.geometry) return;
    try {
      const id = await savePaddock.mutateAsync({
        id: editor.id,
        nome: editor.values.nome.trim(),
        tipo_capim: editor.values.tipo_capim.trim() || null,
        status: editor.values.status,
        geometria: editor.geometry,
      });
      setEditor(null);
      setVertices([]);
      setSelectedId(id);
      say("Pasto salvo");
    } catch {
      /* a mensagem aparece no formulário */
    }
  };

  const removePaddock = async () => {
    if (!editor?.id) return;
    try {
      await deletePaddock.mutateAsync(editor.id);
      setEditor(null);
      setSelectedId(null);
      say("Pasto apagado");
    } catch (e) {
      say(`Não foi possível apagar: ${errorMessage(e)}`, "alerta");
    }
  };

  const createExamples = async () => {
    try {
      await savePaddocks.mutateAsync(EXEMPLOS);
      fittedFarm.current = null;
      say("6 Pastos de exemplo criados. Apague quando quiser.");
    } catch (e) {
      say(`Não foi possível criar os exemplos: ${errorMessage(e)}`, "alerta");
    }
  };

  const removeExamples = async () => {
    try {
      const n = await deleteExamples.mutateAsync();
      setSelectedId(null);
      say(n === 1 ? "Pasto de exemplo apagado" : `${n} Pastos de exemplo apagados`);
    } catch (e) {
      say(`Não foi possível apagar os exemplos: ${errorMessage(e)}`, "alerta");
    }
  };

  // ---- teclado: datas, desenho e Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || importOpen || menuOpen) return;
      const el = document.activeElement;
      const onMap = el?.classList.contains("maplibregl-canvas");
      if (editor?.step === "desenho") {
        if (isTyping(el)) return;
        if (e.key === "Enter" && !(el instanceof HTMLButtonElement)) {
          e.preventDefault();
          finishDrawing();
        } else if (e.key === "Backspace" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")) {
          e.preventDefault();
          setVertices((v) => v.slice(0, -1));
        } else if (e.key === "Escape") {
          cancelEditor();
        }
        return;
      }
      if (e.key === "Escape" && selectedId && !editor) {
        setSelectedId(null);
        return;
      }
      // Setas andam entre as datas quando o foco não está num campo nem no mapa.
      if (!isTyping(el) && !onMap && (el === document.body || el?.closest("[data-mapa-raiz]") === el) && scenesQ.data) {
        const next = stepScene(scenesQ.data, date, e.key, e.shiftKey);
        if (next && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          setDate(next);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- guardas de rota
  if (farmsLoading) return <div className="mapa fixed inset-0 bg-nevoa" aria-busy="true" />;
  if (farmsError)
    return (
      <div className="mapa fixed inset-0 flex items-center justify-center bg-nevoa p-6">
        <div className="painel max-w-md p-5">
          <h1 className="text-[20px] font-semibold">Não foi possível carregar suas fazendas</h1>
          <p className="mt-1 text-[14px] text-tinta-suave">{errorMessage(farmsError)}. Confira a conexão e recarregue a página.</p>
        </div>
      </div>
    );
  if (farms.length === 0) return <Navigate to="/nova-fazenda" replace />;

  // ---- conteúdo do painel esquerdo / gaveta
  const listBody = (() => {
    if (paddocksQ.isLoading) return <ListSkeleton />;
    if (paddocksQ.error) {
      const missing = paddocksQ.error instanceof MissingTableError;
      return (
        <div className="px-4 py-4" role="alert">
          <h2 className="text-[16px] font-semibold">Os Pastos não carregaram</h2>
          <p className="mt-1 text-[14px] text-tinta-suave">
            {missing ? paddocksQ.error.message : `${errorMessage(paddocksQ.error)}. Confira a internet e tente de novo.`}
          </p>
          {!missing && (
            <button type="button" className="btn btn-secundario mt-3" onClick={() => paddocksQ.refetch()}>
              Tentar de novo
            </button>
          )}
        </div>
      );
    }
    if (paddocks.length === 0) {
      return (
        <div className="px-4 pt-2 pb-4">
          <h2 className="text-[20px] font-semibold">Desenhe o primeiro Pasto</h2>
          <p className="mt-1 text-[14px] text-tinta-suave">
            Marque os cantos da cerca no mapa ou traga um arquivo KML ou GeoJSON do Google Earth. Com os Pastos no mapa, o vigor de cada um aparece aqui.
          </p>
          {!canEdit && <p className="mt-3 text-[14px] text-tinta-suave">Você pode só ver os Pastos. Peça ao dono da fazenda para desenhá-los.</p>}
          {canEdit && <>
          <div className="mt-4 flex flex-col gap-2">
            <button type="button" className="btn btn-principal" onClick={() => startDrawing()}>
              Desenhar no mapa
            </button>
            <button type="button" className="btn btn-secundario" onClick={() => setImportOpen(true)}>
              Importar arquivo
            </button>
          </div>
          <div className="mt-5 border-t border-nevoa pt-3">
            <button type="button" className="btn btn-leve -ml-3" onClick={createExamples} disabled={savePaddocks.isPending}>
              {savePaddocks.isPending ? "Criando exemplos" : "Usar dados de exemplo"}
            </button>
            <p className="text-[12px] text-tinta-suave">Cria 6 Pastos perto de Rio Verde (GO) para você explorar a tela. Dá para apagar depois.</p>
          </div>
          </>}
        </div>
      );
    }
    return <PaddockList paddocks={paddocks} values={values} colors={colors} valueLabel={indexDef.label} trends={trends} lots={lots} selectedId={selectedId} onSelect={(id) => select(id, true)} />;
  })();

  const listFooter =
    paddocks.length > 0 && !paddocksQ.error ? (
      <div className="border-t border-nevoa px-3 py-2.5">
        {hasExamples && (
          <div className="mb-2.5 flex items-center gap-2 rounded-lg bg-nevoa px-3 py-2 text-[12px]">
            <span className="flex-1">Você está vendo Pastos de exemplo.</span>
            {canDelete ? (
              <button type="button" className="font-semibold underline underline-offset-2" onClick={removeExamples} disabled={deleteExamples.isPending}>
                Apagar exemplos
              </button>
            ) : (
              <span className="text-tinta-suave">O dono ou o gerente pode apagá-los.</span>
            )}
          </div>
        )}
        {canEdit && <div className="flex gap-2">
          <button type="button" className="btn btn-principal flex-1" onClick={() => startDrawing()} disabled={!!editor}>
            Desenhar Pasto
          </button>
          <button type="button" className="btn btn-secundario" onClick={() => setImportOpen(true)} disabled={!!editor}>
            Importar
          </button>
        </div>}
      </div>
    ) : null;

  const farmSelect = (
    <label className="min-w-0 flex-1">
      <span className="sr-only">Fazenda</span>
      <select
        className="campo truncate border-transparent bg-transparent pr-7 text-[16px] font-semibold hover:bg-nevoa"
        value={farmId}
        onChange={(e) => {
          if (e.target.value === "__nova") navigate("/nova-fazenda");
          else selectFarm(e.target.value);
        }}
      >
        {farms.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
        <option value="__nova">Nova fazenda…</option>
      </select>
    </label>
  );

  const detailOrForm = editor?.step === "dados" ? (
    <PaddockForm
      key={editor.id ?? "novo"}
      editing={!!editor.id}
      values={editor.values}
      areaHa={editor.geometry ? polygonAreaHa(editor.geometry) : null}
      existingNames={paddocks.filter((p) => p.id !== editor.id).map((p) => p.nome)}
      saving={savePaddock.isPending}
      deleting={deletePaddock.isPending}
      serverError={savePaddock.error ? errorMessage(savePaddock.error) : null}
      canDelete={canDelete}
      onChange={(values) => setEditor({ ...editor, values })}
      onSave={saveEditor}
      onCancel={cancelEditor}
      onRedraw={() => startDrawing(editor.id, editor.values)}
      onDelete={removePaddock}
    />
  ) : selected && !editor ? (
    <PaddockDetail
      paddock={selected}
      date={date}
      vigor={scene?.stats[selected.id]}
      index={indexId === "ndvi" ? null : { def: indexDef, value: shown?.stats[selected.id]?.value, loading: shownLoading }}
      vigorLoading={sceneLoading}
      series={history.series[selected.id]}
      historyPending={history.total - history.loaded}
      trend={trends[selected.id] ?? null}
      lot={lots[selected.id]}
      relief={reliefQ.relief?.byPaddock[selected.id] ?? null}
      onClose={() => setSelectedId(null)}
      closeLabel={desktop ? "Fechar detalhe" : "Voltar para a lista"}
      onEdit={!canEdit ? undefined : () =>
        setEditor({
          id: selected.id,
          step: "dados",
          values: { nome: selected.nome, tipo_capim: selected.tipo_capim ?? "", status: selected.status },
          geometry: selected.geometria,
        })
      }
    />
  ) : null;

  const drawing = editor
    ? editor.step === "desenho"
      ? { vertices, problemPoint: drawError?.point }
      : editor.geometry
        ? { vertices: editor.geometry.coordinates[0].slice(0, -1) as Position[] }
        : null
    : null;
  const drawingActive = editor?.step === "desenho";

  const toolbar = drawingActive && (
    <DrawToolbar
      vertices={vertices}
      error={drawError?.msg ?? null}
      redrawing={!!editor?.id}
      onCenterPoint={() => addVertex(mapRef.current!.center())}
      onUndo={() => {
        setVertices((v) => v.slice(0, -1));
        setDrawError(null);
      }}
      onCancel={cancelEditor}
      onFinish={finishDrawing}
      className={desktop ? "absolute top-4 left-[352px] z-20 w-[min(560px,calc(100%-352px-16px-360px))] min-w-[400px]" : "absolute inset-x-2 top-2 z-30"}
    />
  );

  const timeline = (
    <SceneTimeline
      scenes={scenesQ.data}
      loading={scenesQ.isLoading}
      error={scenesQ.isError ? errorMessage(scenesQ.error) : null}
      onRetry={() => scenesQ.refetch()}
      noArea={!area && paddocksQ.isSuccess}
      value={date}
      onChange={setDate}
      className={desktop ? "absolute right-4 bottom-4 left-[352px] z-10" : "absolute inset-x-2 bottom-2 z-20"}
    />
  );

  const map = (
    <MapView
      ref={mapRef}
      paddocks={paddocks}
      colors={colors}
      values={values}
      selectedId={selectedId}
      hiddenId={editor?.id && editor.step === "dados" && editor.geometry !== selected?.geometria ? editor.id : null}
      onSelect={(id) => select(id)}
      basemap={basemap}
      onSatelliteError={onSatelliteError}
      drawing={drawing}
      drawingActive={drawingActive}
      onAddVertex={addVertex}
      onFinishDrawing={finishDrawing}
      padding={padding}
      layer={layer}
      detail={effectiveDetail}
      grid={grid}
      gridIds={gridIds}
      trueColor={layer === "cor" ? (trueColorQ.data ?? null) : null}
      tapShowsValue={!desktop}
      relief={reliefOpts}
      publicLayers={publicLayers}
      uf={uf}
      mapbiomasUrl={mapbiomasQ.data ?? null}
      onMapClick={(lon, lat) => (officialOn.length && !drawingActive ? setInfoAt([lon, lat]) : undefined)}
      reliefData={reliefQ.relief}
      onBearing={(b) => setBearing(b)}
    />
  );

  const reliefControl = !drawingActive && paddocks.length > 0 && (
    <ReliefControl
      value={reliefOpts}
      onChange={setReliefOpts}
      layers={publicLayers}
      onLayers={setPublicLayers}
      relief={reliefQ.relief}
      loading={reliefQ.loading}
      error={reliefQ.error ? "Não deu para carregar o relevo agora. Tente de novo em instantes." : layersNotice}
      bearing={bearing}
      onResetNorth={() => mapRef.current?.resetNorth()}
      onOpenModel={() => navigate("/maquete")}
      compact={!desktop}
      className={desktop ? "absolute top-4 left-[352px] z-20" : "absolute top-2 left-[60px] z-20"}
    />
  );

  const officialCard = infoAt && officialOn.length > 0 && !drawingActive && (
    <OfficialInfo
      loading={infoQ.isLoading}
      features={infoQ.data?.features ?? []}
      failed={infoQ.data?.failed ?? []}
      asked={officialOn}
      onClose={() => setInfoAt(null)}
      className={desktop ? "absolute top-[76px] left-[352px] z-20" : "absolute top-[60px] left-2 z-30"}
    />
  );

  const crosshair = drawingActive && (
    <div className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-6 w-6 -translate-x-1/2 -translate-y-1/2" aria-hidden>
      <span className="absolute top-1/2 left-0 h-px w-full bg-tinta/70" />
      <span className="absolute top-0 left-1/2 h-full w-px bg-tinta/70" />
    </div>
  );

  const dialogs = (
    <>
      <ImportDialog
        open={importOpen}
        existingNames={paddocks.map((p) => p.nome)}
        saving={savePaddocks.isPending}
        serverError={savePaddocks.error && importOpen ? errorMessage(savePaddocks.error) : null}
        onClose={() => {
          setImportOpen(false);
          savePaddocks.reset();
        }}
        onSave={async (items) => {
          try {
            await savePaddocks.mutateAsync(items.map((it) => ({ nome: it.name, geometria: it.geometry, tipo_capim: null, status: "ativo" })));
            setImportOpen(false);
            const b = boundsOf(items.map((i) => i.geometry));
            if (b) mapRef.current?.fitTo(b, true);
            say(items.length === 1 ? "Pasto salvo" : `${items.length} Pastos salvos`);
          } catch {
            /* mensagem no diálogo */
          }
        }}
      />
      <AppMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
      <Toast toast={toast} onDone={() => setToast(null)} />
    </>
  );

  // ================= celular =================
  if (!desktop) {
    const sheetContent = detailOrForm ?? (
      <>
        {listBody}
        {listFooter}
      </>
    );
    const expanded = sheetOpen || !!detailOrForm;
    return (
      <div className="mapa fixed inset-0 overflow-hidden bg-nevoa" data-mapa-raiz tabIndex={-1}>
        <h1 className="sr-only">Pastos</h1>
        {map}
        {crosshair}
        {!drawingActive && (
          <>
            <button type="button" className="painel btn btn-icone absolute top-2 left-2 z-20 h-11 w-11" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
              <Menu className="h-5 w-5" aria-hidden />
            </button>
            {reliefControl}
            {officialCard}
            <div className="absolute top-2 right-2 z-30">
              <LayerSwitcher layer={layer} onLayer={setLayer} detail={detail} onDetail={setDetail} basemap={basemap} onBasemap={setBasemap} compact notice={satNotice} status={layerStatus} />
            </div>
          </>
        )}
        {toolbar}
        {!expanded && !drawingActive && <NdviLegend layer={layer} detail={effectiveDetail} date={date} className="absolute bottom-[184px] left-2 z-10 origin-bottom-left scale-90" />}

        {!drawingActive && (
          <section
            aria-label="Pastos"
            className="painel transicao absolute inset-x-2 bottom-[108px] z-20 flex flex-col overflow-hidden transition-[max-height]"
            style={{ maxHeight: expanded ? "calc(100dvh - 108px - 64px)" : 64 }}
          >
            <div className="flex items-center gap-1 px-2 pt-1.5 pb-1">
              {farmSelect}
              {!detailOrForm && (
                <button type="button" className="btn btn-leve shrink-0" aria-expanded={expanded} onClick={() => setSheetOpen((o) => !o)}>
                  {expanded ? "Recolher" : paddocks.length ? `${paddocks.length} Pastos` : "Ver Pastos"}
                </button>
              )}
            </div>
            {expanded && <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{sheetContent}</div>}
          </section>
        )}
        {timeline}
        {dialogs}
      </div>
    );
  }

  // ================= computador =================
  // O painel de camadas tem 2 linhas na cor natural e 3 nas outras (mais o aviso, se houver).
  const detailTop = (layer === "cor" ? 112 : 158) + (layerStatus || satNotice ? 40 : 0);
  return (
    <div className="mapa fixed inset-0 overflow-hidden bg-nevoa" data-mapa-raiz tabIndex={-1}>
      <h1 className="sr-only">Pastos</h1>
      {map}
      {crosshair}

      <aside aria-label="Pastos da fazenda" className="painel absolute top-4 bottom-4 left-4 z-20 flex w-[320px] flex-col">
        <div className="flex items-center gap-1 px-2 pt-2 pb-2">
          <button type="button" className="btn btn-leve btn-icone shrink-0" aria-label="Abrir menu" onClick={() => setMenuOpen(true)}>
            <Menu className="h-5 w-5" aria-hidden />
          </button>
          {farmSelect}
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{listBody}</div>
        {listFooter}
      </aside>

      {reliefControl}
      {officialCard}
      <div className="absolute top-4 right-4 z-30">
        <LayerSwitcher layer={layer} onLayer={setLayer} detail={detail} onDetail={setDetail} basemap={basemap} onBasemap={setBasemap} compact={false} notice={satNotice} status={layerStatus} />
      </div>

      {detailOrForm && (
        <aside aria-label={editor ? "Dados do Pasto" : "Detalhe do Pasto"} className="painel absolute right-4 z-20 w-[320px] overflow-y-auto"
          style={{ top: detailTop, maxHeight: `calc(100% - ${detailTop}px - 140px)` }}
        >
          {detailOrForm}
        </aside>
      )}

      {toolbar}
      <NdviLegend layer={layer} detail={effectiveDetail} date={date} className="absolute bottom-[128px] left-[352px] z-10" />
      {timeline}
      {dialogs}
    </div>
  );
}
