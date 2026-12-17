import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { importPaddockFile, type ImportedPolygon } from "../geo/importFile";
import { validatePolygon } from "../geo/validate";
import { formatHa } from "../ndvi";

export interface ImportItem extends ImportedPolygon {
  key: number;
  include: boolean;
}

interface Props {
  open: boolean;
  existingNames: string[];
  saving: boolean;
  serverError: string | null;
  onClose(): void;
  onSave(items: ImportedPolygon[]): void;
}

export function ImportDialog({ open, existingNames, saving, serverError, onClose, onSave }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileId = useId();
  const [items, setItems] = useState<ImportItem[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    if (open) {
      setItems([]);
      setWarnings([]);
      setError(null);
      setFileName(null);
    }
  }, [open]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setError(null);
    try {
      const r = await importPaddockFile(file);
      let n = existingNames.length;
      setItems(r.polygons.map((p, i) => ({ ...p, name: p.name || `Piquete ${++n}`, key: i, include: true })));
      setWarnings(r.warnings);
    } catch (e) {
      setItems([]);
      setWarnings([]);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const lower = (s: string) => s.trim().toLocaleLowerCase("pt-BR");
  const existing = new Set(existingNames.map(lower));
  const problems = items.map((it, i) => {
    const v = validatePolygon(it.geometry);
    if (!v.ok) return { area: v.areaHa, msg: v.message! };
    if (!it.name.trim()) return { area: v.areaHa, msg: "Dê um nome a este piquete." };
    if (existing.has(lower(it.name))) return { area: v.areaHa, msg: "Já existe um piquete com esse nome. Troque o nome." };
    if (items.some((o, j) => j < i && o.include && lower(o.name) === lower(it.name))) return { area: v.areaHa, msg: "Nome repetido no arquivo. Troque o nome." };
    return { area: v.areaHa, msg: null };
  });
  const ready = items.filter((it, i) => it.include && !problems[i].msg);
  const blocked = items.some((it, i) => it.include && problems[i].msg);

  return (
    <dialog
      ref={ref}
      aria-labelledby="importar-titulo"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="mapa painel m-auto w-[min(520px,calc(100vw-24px))] max-h-[min(640px,calc(100dvh-24px))] overflow-hidden bg-papel p-0 text-tinta backdrop:bg-tinta/30"
    >
      <div className="flex max-h-[inherit] flex-col">
        <header className="flex items-start gap-2 px-5 pt-4">
          <div className="flex-1">
            <h2 id="importar-titulo" className="text-[20px] font-semibold">
              Importar piquetes
            </h2>
            <p className="mt-0.5 text-[14px] text-tinta-suave">Arquivo KML (Google Earth) ou GeoJSON. Cada área do arquivo vira um piquete.</p>
          </div>
          <button type="button" className="btn btn-leve btn-icone -mr-2" aria-label="Fechar" onClick={onClose}>
            <X className="h-5 w-5" aria-hidden />
          </button>
        </header>

        <div className="px-5 pt-3">
          <label htmlFor={fileId} className="btn btn-secundario cursor-pointer focus-within:outline-2 focus-within:outline-capim">
            {fileName ? "Escolher outro arquivo" : "Escolher arquivo"}
            <input id={fileId} type="file" accept=".kml,.geojson,.json,application/vnd.google-earth.kml+xml,application/geo+json" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          {fileName && <span className="ml-3 text-[14px] text-tinta-suave">{fileName}</span>}
          {error && (
            <p role="alert" className="mt-2 text-[14px] text-barro-texto">
              {error}
            </p>
          )}
          {warnings.map((w) => (
            <p key={w} className="mt-2 text-[12px] text-palha-texto">
              {w}
            </p>
          ))}
        </div>

        {items.length > 0 && (
          <ul className="mt-3 min-h-0 flex-1 overflow-y-auto border-t border-nevoa" aria-label="Piquetes encontrados">
            {items.map((it, i) => (
              <li key={it.key} className="flex items-start gap-3 border-b border-nevoa px-5 py-2.5">
                <input
                  type="checkbox"
                  className="mt-2.5 h-4 w-4 accent-[var(--color-capim)]"
                  checked={it.include}
                  aria-label={`Importar ${it.name || "piquete sem nome"}`}
                  onChange={(e) => setItems(items.map((x) => (x.key === it.key ? { ...x, include: e.target.checked } : x)))}
                />
                <div className="min-w-0 flex-1">
                  <label className="sr-only" htmlFor={`imp-${it.key}`}>
                    Nome do piquete {i + 1}
                  </label>
                  <input
                    id={`imp-${it.key}`}
                    className="campo"
                    value={it.name}
                    maxLength={60}
                    disabled={!it.include}
                    onChange={(e) => setItems(items.map((x) => (x.key === it.key ? { ...x, name: e.target.value } : x)))}
                  />
                  <p className={`num mt-1 text-[12px] ${problems[i].msg && it.include ? "text-barro-texto" : "text-tinta-suave"}`}>
                    {formatHa(problems[i].area)}
                    {it.include && problems[i].msg ? ` · ${problems[i].msg}` : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {serverError && (
          <p role="alert" className="px-5 pt-3 text-[14px] text-barro-texto">
            {serverError}
          </p>
        )}

        <footer className="flex items-center gap-2 px-5 py-4">
          {blocked && <p className="text-[12px] text-tinta-suave">Corrija ou desmarque os itens com problema.</p>}
          <span className="flex-1" />
          <button type="button" className="btn btn-leve" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-principal"
            disabled={saving || blocked || ready.length === 0}
            onClick={() => onSave(ready.map(({ name, geometry }) => ({ name: name.trim(), geometry })))}
          >
            {saving ? "Salvando" : ready.length > 1 ? `Salvar ${ready.length} piquetes` : "Salvar piquete"}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
