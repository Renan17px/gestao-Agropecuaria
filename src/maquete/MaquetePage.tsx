import { createElement, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Box, Download, Smartphone, X } from "lucide-react";
import { useFarm } from "@/farm/FarmProvider";
import { usePaddocks, type Paddock } from "@/mapa/data/paddocks";
import { useRelief } from "@/mapa/relevo/useRelief";
import { defaultSceneDate, useFarmArea, useScenes, useSceneVigor, useTrueColor } from "@/mapa/vigor/useVigor";
import { formatSceneDate } from "@/mapa/ndvi";
import { EMPTY_OSM, loadOsm } from "./osm";
import { paintTexture, type Pintura } from "./textura";
import { Maquete } from "./cena";
import { canQuickLook, download, fileSafe, openQuickLook, toGlb, toUsdz } from "./exportar";
import { useMediaQuery } from "@/mapa/useMediaQuery";

const PINTURAS: Array<{ id: Pintura; label: string }> = [
  { id: "satelite", label: "Satélite" },
  { id: "vigor", label: "Vigor" },
  { id: "relevo", label: "Relevo" },
];

function hojeNaFazenda(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}
const fmtHora = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

/** Maquete 3D da fazenda, gerada sozinha a partir dos Pastos e de dados públicos. */
export default function MaquetePage() {
  const { current } = useFarm();
  const paddocksQ = usePaddocks(current?.id);
  const paddocks = useMemo(() => paddocksQ.data ?? [], [paddocksQ.data]);
  return <MaqueteView nome={current?.name ?? "Fazenda"} paddocks={paddocks} loading={!current || paddocksQ.isLoading} />;
}

export function MaqueteView({ nome, paddocks, loading }: { nome: string; paddocks: Paddock[]; loading: boolean }) {
  const desktop = useMediaQuery("(min-width: 768px)");
  const reliefQ = useRelief(paddocks, true);
  const relief = reliefQ.relief;
  const area = useFarmArea(paddocks);
  const scenesQ = useScenes(area);
  const date = useMemo(() => (scenesQ.data ? defaultSceneDate(scenesQ.data) : null), [scenesQ.data]);
  const ndviQ = useSceneVigor(area, date, "ndvi");
  const trueColorQ = useTrueColor(area, date, true);

  const box = useMemo(() => {
    if (!relief) return null;
    const c = relief.grid.corners;
    return [c[0][0], c[2][1], c[2][0], c[0][1]] as [number, number, number, number];
  }, [relief]);
  const osmQ = useQuery({
    queryKey: ["maquete-osm", box?.map((v) => v.toFixed(4)).join(",")],
    queryFn: ({ signal }) => loadOsm(box!, signal),
    enabled: !!box,
    staleTime: Infinity,
    retry: 1,
  });
  const osm = osmQ.data ?? EMPTY_OSM;

  const [pintura, setPintura] = useState<Pintura>("satelite");
  const [exagero, setExagero] = useState(3);
  const [arvores, setArvores] = useState(true);
  const [construcoes, setConstrucoes] = useState(true);
  const [nomes, setNomes] = useState(true);
  const [linhas, setLinhas] = useState(true);
  const [dia, setDia] = useState(hojeNaFazenda);
  const [hora, setHora] = useState(15);
  const [painting, setPainting] = useState(false);
  const [satNotice, setSatNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [arUrl, setArUrl] = useState<string | null>(null);
  const [xr, setXr] = useState(false);
  const [counts, setCounts] = useState({ arvores: 0, construcoes: 0 });
  const [sheet, setSheet] = useState(false);

  const holder = useRef<HTMLDivElement>(null);
  const maq = useRef<Maquete | null>(null);

  useEffect(() => {
    const m = new Maquete(holder.current!);
    maq.current = m;
    (window as unknown as { __maquete?: Maquete }).__maquete = m;
    return () => {
      m.dispose();
      maq.current = null;
    };
  }, []);

  useEffect(() => {
    maq.current?.setRightInset(desktop ? 312 : 0);
  }, [desktop]);

  useEffect(() => {
    void (navigator as Navigator & { xr?: { isSessionSupported(m: string): Promise<boolean> } }).xr
      ?.isSessionSupported("immersive-ar")
      .then(setXr)
      .catch(() => setXr(false));
  }, []);

  // Terreno, árvores e construções
  const ndvi = ndviQ.data?.grid ?? null;
  useEffect(() => {
    const m = maq.current;
    if (!m || !relief) return;
    m.setTerrain(relief.grid, relief.range, ndvi, osm);
    setCounts(m.counts());
  }, [relief, ndvi, osm]);

  useEffect(() => {
    maq.current?.setOptions({ exagero, arvores, construcoes, dia, hora });
  }, [exagero, arvores, construcoes, dia, hora, relief]);

  // Pintura
  const trueColor = trueColorQ.data ?? null;
  useEffect(() => {
    if (!relief) return;
    const ctl = new AbortController();
    setPainting(true);
    paintTexture(
      { grid: relief.grid, range: relief.range, paddocks, osm, ndvi, trueColor, pintura, nomes, linhas },
      ctl.signal,
    )
      .then(({ canvas, satelliteOk }) => {
        if (ctl.signal.aborted) return;
        maq.current?.setTexture(canvas);
        setSatNotice(pintura === "satelite" && !satelliteOk ? "O satélite de fundo não carregou; mostrando o relevo em volta dos Pastos." : null);
      })
      .finally(() => !ctl.signal.aborted && setPainting(false));
    return () => ctl.abort();
  }, [relief, paddocks, osm, ndvi, trueColor, pintura, nomes, linhas]);

  const ready = !!relief;

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      console.error(e);
      alert("Não deu para preparar o arquivo da maquete. Tente de novo.");
    } finally {
      setBusy(null);
    }
  }
  const verNaMesa = () =>
    run("Preparando a maquete para a mesa…", async () => {
      const root = maq.current!.exportRoot();
      if (canQuickLook()) openQuickLook(await toUsdz(root));
      else setArUrl(URL.createObjectURL(await toGlb(root)));
    });

  const status = loading
    ? "Carregando os Pastos…"
    : !paddocks.length
      ? null
      : reliefQ.loading
        ? "Baixando o relevo da fazenda…"
        : reliefQ.error
          ? "Não deu para carregar o relevo agora. Tente de novo em instantes."
          : painting
            ? "Pintando a maquete…"
            : ndviQ.isFetching && !ndvi
              ? "Procurando a mata na imagem do satélite…"
              : null;

  const panel = (
    <div className="flex flex-col gap-3 text-[14px]">
      <div>
        <p className="text-[12px] text-tinta-suave">Pintura</p>
        <div role="radiogroup" aria-label="Pintura" className="mt-1 flex gap-0.5 rounded-[10px] bg-nevoa p-0.5">
          {PINTURAS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={pintura === o.id}
              onClick={() => setPintura(o.id)}
              className={`transicao min-h-8 flex-1 rounded-lg px-2 text-[13px] transition-colors ${pintura === o.id ? "bg-papel font-semibold shadow-[0_1px_2px_rgb(31_42_36/0.12)]" : "text-tinta-suave hover:text-tinta"}`}
            >
              {o.label}
            </button>
          ))}
        </div>
        {pintura === "vigor" && date && <p className="mt-1 text-[12px] text-tinta-suave">NDVI da imagem de {formatSceneDate(date, true)}.</p>}
        {satNotice && <p className="mt-1 text-[12px] text-barro-texto">{satNotice}</p>}
      </div>

      <div>
        <label htmlFor="mq-exagero" className="flex justify-between text-[12px] text-tinta-suave">
          <span>Exagerar a altura</span>
          <span className="num">{exagero === 1 ? "altura real" : `${exagero}×`}</span>
        </label>
        <input id="mq-exagero" type="range" min={1} max={10} step={1} value={exagero} onChange={(e) => setExagero(Number(e.target.value))} className="w-full accent-[#3E7B4F]" />
      </div>

      <div>
        <label htmlFor="mq-hora" className="flex justify-between text-[12px] text-tinta-suave">
          <span>Sol às</span>
          <span className="num">{fmtHora(hora)}</span>
        </label>
        <input id="mq-hora" type="range" min={5.5} max={18.5} step={0.25} value={hora} onChange={(e) => setHora(Number(e.target.value))} className="w-full accent-[#3E7B4F]" />
        <label className="mt-1 flex items-center justify-between gap-2 text-[12px] text-tinta-suave">
          <span>no dia</span>
          <input type="date" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} className="campo h-8 w-auto py-0 text-[13px]" />
        </label>
      </div>

      <fieldset className="flex flex-col gap-1.5 border-t border-nevoa pt-3">
        <legend className="sr-only">O que mostrar</legend>
        {[
          { v: arvores, set: setArvores, label: "Árvores", hint: counts.arvores ? `${counts.arvores.toLocaleString("pt-BR")} onde o satélite vê mata` : "Aparecem onde o satélite vê mata fora dos Pastos" },
          { v: construcoes, set: setConstrucoes, label: "Construções", hint: counts.construcoes ? `${counts.construcoes} do OpenStreetMap` : "Nenhuma mapeada no OpenStreetMap nesta área" },
          { v: linhas, set: setLinhas, label: "Rios, represas e estradas", hint: "Do OpenStreetMap" },
          { v: nomes, set: setNomes, label: "Nomes dos Pastos", hint: "" },
        ].map((o) => (
          <label key={o.label} className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#3E7B4F]" checked={o.v} onChange={(e) => o.set(e.target.checked)} />
            <span className="leading-snug">
              {o.label}
              {o.hint && <span className="block text-[12px] text-tinta-suave">{o.hint}</span>}
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-1.5 border-t border-nevoa pt-3">
        {(xr || canQuickLook()) && (
          <button type="button" className="btn btn-primario w-full justify-center gap-2" disabled={!ready || !!busy} onClick={verNaMesa}>
            <Smartphone className="h-4 w-4" aria-hidden /> Ver na mesa (câmera)
          </button>
        )}
        <div className="flex gap-1.5">
          <button
            type="button"
            className="btn btn-secundario flex-1 justify-center gap-1.5"
            disabled={!ready || !!busy}
            onClick={() => run("Gerando o arquivo…", async () => download(await toUsdz(maq.current!.exportRoot()), `maquete-${fileSafe(nome)}.usdz`))}
            title="Abre sem internet no iPhone e iPad (Arquivos), inclusive na mesa"
          >
            <Download className="h-4 w-4" aria-hidden /> iPhone
          </button>
          <button
            type="button"
            className="btn btn-secundario flex-1 justify-center gap-1.5"
            disabled={!ready || !!busy}
            onClick={() => run("Gerando o arquivo…", async () => download(await toGlb(maq.current!.exportRoot()), `maquete-${fileSafe(nome)}.glb`))}
            title="Abre sem internet no Android e no computador (Visualizador 3D)"
          >
            <Download className="h-4 w-4" aria-hidden /> Android/PC
          </button>
        </div>
        <p className="text-[11px] leading-snug text-tinta-suave">
          Baixe para abrir sem internet. A maquete tem 80 cm de largura na mesa.
        </p>
        {busy && <p role="status" className="text-[12px] text-tinta-suave">{busy}</p>}
      </div>

      <p className="border-t border-nevoa pt-2 text-[11px] leading-snug text-tinta-suave">
        Gerada sozinha a partir dos Pastos: relevo SRTM (~30 m), satélite Sentinel-2, mata pelo NDVI e construções, rios e estradas do OpenStreetMap
        (© colaboradores do OpenStreetMap). Onde há mata, o relevo mede a copa das árvores.
      </p>
    </div>
  );

  return (
    <div className="mapa fixed inset-0 overflow-hidden bg-[#E9ECE4]">
      <h1 className="sr-only">Maquete 3D de {nome}</h1>
      <div ref={holder} className="absolute inset-0" />

      <div className="absolute top-3 left-3 z-20 flex items-center gap-2">
        <Link to="/mapa" className="painel btn btn-icone h-11 w-11" aria-label="Voltar para os Pastos">
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </Link>
        <div className="painel px-3 py-1.5">
          <p className="text-[12px] text-tinta-suave">Maquete 3D</p>
          <p className="max-w-[50vw] truncate text-[15px] font-semibold">{nome}</p>
        </div>
      </div>

      {status && (
        <p role="status" className="painel absolute top-20 left-3 z-20 px-3 py-2 text-[13px]">
          {status}
        </p>
      )}
      {!loading && !paddocks.length && (
        <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="painel max-w-sm p-5 text-center">
            <Box className="mx-auto h-8 w-8 text-tinta-suave" aria-hidden />
            <p className="mt-2 font-semibold">Desenhe os Pastos primeiro</p>
            <p className="mt-1 text-[14px] text-tinta-suave">A maquete é montada sozinha a partir do contorno dos Pastos.</p>
            <Link to="/mapa" className="btn btn-primario mt-3">Ir para os Pastos</Link>
          </div>
        </div>
      )}

      {desktop ? (
        <aside aria-label="Ajustes da maquete" className="painel absolute top-3 right-3 bottom-3 z-20 w-[300px] overflow-y-auto p-3">
          {panel}
        </aside>
      ) : (
        <section aria-label="Ajustes da maquete" className="painel absolute inset-x-2 bottom-2 z-20 flex max-h-[70dvh] flex-col overflow-hidden">
          <button type="button" className="btn btn-leve w-full justify-between" aria-expanded={sheet} onClick={() => setSheet((s) => !s)}>
            <span>Ajustes, sol e baixar</span>
            <span className="text-[12px] text-tinta-suave">{sheet ? "Recolher" : "Abrir"}</span>
          </button>
          {sheet && <div className="overflow-y-auto px-3 pb-3">{panel}</div>}
        </section>
      )}

      {arUrl && <ArViewer url={arUrl} onClose={() => { URL.revokeObjectURL(arUrl); setArUrl(null); }} />}
    </div>
  );
}

/** Android: realidade aumentada pelo navegador (WebXR), com o model-viewer carregado só aqui. */
function ArViewer({ url, onClose }: { url: string; onClose(): void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void import("@google/model-viewer").then(() => setReady(true));
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#E9ECE4]" role="dialog" aria-label="Maquete na mesa">
      <div className="flex items-center justify-between p-3">
        <p className="text-[14px]">Aponte a câmera para a mesa e toque no botão abaixo.</p>
        <button type="button" className="btn btn-leve btn-icone" aria-label="Fechar" onClick={onClose}>
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
      {ready &&
        createElement(
          "model-viewer",
          {
            src: url,
            ar: true,
            "ar-modes": "webxr scene-viewer quick-look",
            "ar-placement": "floor",
            "camera-controls": true,
            "shadow-intensity": "1",
            style: { width: "100%", flex: 1 },
          },
          createElement("button", { slot: "ar-button", className: "btn btn-primario absolute bottom-6 left-1/2 -translate-x-1/2" }, "Colocar na mesa"),
        )}
    </div>
  );
}
