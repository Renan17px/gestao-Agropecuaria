import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Layers, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { byId, run, useDiets, useFarmMutation, useLots, usePaddocks, useSettings, DEFAULT_SETTINGS, type Lot } from "@/lib/db";
import { useLotStats } from "@/lib/lotes";
import { diasEntre, fmtKg, fmtNum, hoje, parseNum } from "@/lib/format";
import { SISTEMA_LABEL, lotacao, unidadesAnimais, type Sistema } from "@/lib/pecuaria";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, PageHeader } from "@/components/ui";
import { DietSelect, NumInput, PaddockSelect } from "@/components/selects";
import { AlternarPeso, useModoPeso } from "@/components/PesoLote";

export function Lotes() {
  const lots = useLots();
  const paddocks = usePaddocks();
  const diets = useDiets();
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const [modoPeso, setModoPeso] = useModoPeso();
  const { stats, isLoading, error } = useLotStats();
  const [novo, setNovo] = useState(false);
  const padMap = byId(paddocks.data);
  const dietMap = byId(diets.data);

  const total = [...stats.values()].reduce((s, x) => s + x.cabecas, 0);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Lotes"
        description={total > 0 ? `${total.toLocaleString("pt-BR")} cabeças em ${lots.data?.length ?? 0} lotes ativos.` : "Grupos de animais manejados juntos, no mesmo Pasto e com a mesma dieta."}
        actions={
          <>
            {(lots.data?.length ?? 0) > 0 && (
              <span className="flex items-center gap-2 text-sm text-stone-500">Peso <AlternarPeso value={modoPeso} onChange={setModoPeso} /></span>
            )}
            <button className="btn-primary" onClick={() => setNovo(true)}><Plus className="h-4 w-4" /> Novo lote</button>
          </>
        }
      />
      <ErrorNote error={lots.error || error} />
      {lots.isLoading || isLoading ? (
        <Loading />
      ) : !lots.data?.length ? (
        <div className="painel">
          <EmptyState
            icon={<Layers className="h-9 w-9" />}
            title="Nenhum lote ainda"
            text="Crie lotes como Recria, Engorda ou Vacas de cria. Depois coloque os animais e o Pasto de cada um."
            action={<button className="btn-primary" onClick={() => setNovo(true)}><Plus className="h-4 w-4" /> Criar o primeiro lote</button>}
          />
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {lots.data.map((l) => {
            const s = stats.get(l.id);
            const pad = l.paddock_id ? padMap.get(l.paddock_id) : null;
            const ua = unidadesAnimais(s?.pesoTotal ?? null, cfg.peso_ua_kg);
            const lot = lotacao(ua, pad?.area_ha ?? null);
            return (
              <li key={l.id}>
                <Link to={`/lotes/${l.id}`} className="painel group flex h-full flex-col p-5 transition hover:border-stone-400">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{l.nome}</p>
                      <p className="truncate text-sm text-stone-500">{[l.categoria, SISTEMA_LABEL[l.sistema]].filter(Boolean).join(" · ")}</p>
                    </div>
                    {l.diet_id && <Badge tone="ouro" className="!block max-w-[50%] shrink-0 truncate">{dietMap.get(l.diet_id)?.nome ?? "dieta"}</Badge>}
                  </div>
                  <p className="mt-5 flex items-baseline gap-2">
                    <span className="numero text-4xl">{(s?.cabecas ?? 0).toLocaleString("pt-BR")}</span>
                    <span className="text-sm text-stone-500">cabeças</span>
                  </p>
                  <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-stone-100 pt-3 text-sm">
                    <div>
                      <dt className="text-xs text-stone-500">{modoPeso === "total" ? "Peso total" : "Peso médio"}</dt>
                      <dd className="numero-sm">{fmtKg(modoPeso === "total" ? s?.pesoTotal : s?.pesoMedio, 0)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-stone-500">GMD</dt>
                      <dd className={`numero-sm ${s?.gmd !== null && (s?.gmd ?? 0) < 0 ? "text-red-700" : ""}`}>{s?.gmd !== null && s?.gmd !== undefined ? `${fmtNum(s.gmd, 2)} kg` : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-stone-500">UA/ha</dt>
                      <dd className="numero-sm">{fmtNum(lot, 2)}</dd>
                    </div>
                  </dl>
                  <p className="mt-3 text-sm text-stone-600">
                    {pad ? (
                      <>
                        {pad.nome}
                        {l.paddock_desde && <span className="text-stone-400"> · há {Math.max(0, diasEntre(l.paddock_desde, hoje()))} dias</span>}
                      </>
                    ) : (
                      <span className="text-stone-400">Sem Pasto</span>
                    )}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <LoteModal open={novo} onClose={() => setNovo(false)} />
    </div>
  );
}

export function LoteModal({ open, onClose, lot, onSaved }: { open: boolean; onClose: () => void; lot?: Lot; onSaved?: (id: string) => void }) {
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState("");
  const [sistema, setSistema] = useState<Sistema>("pasto");
  const [paddockId, setPaddockId] = useState("");
  const [dietId, setDietId] = useState("");
  const [alvo, setAlvo] = useState("");
  const [inicio, setInicio] = useState(hoje());
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setNome(lot?.nome ?? "");
    setCategoria(lot?.categoria ?? "");
    setSistema(lot?.sistema ?? "pasto");
    setPaddockId(lot?.paddock_id ?? "");
    setDietId(lot?.diet_id ?? "");
    setAlvo(lot?.peso_alvo_kg ? String(lot.peso_alvo_kg).replace(".", ",") : "");
    setInicio(lot?.data_inicio ?? hoje());
    setObs(lot?.observacao ?? "");
  }, [open, lot]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!nome.trim()) throw new Error("Dê um nome ao lote.");
    const campos = {
      nome: nome.trim(),
      categoria: categoria.trim() || null,
      sistema,
      diet_id: dietId || null,
      peso_alvo_kg: parseNum(alvo),
      data_inicio: inicio,
      observacao: obs.trim() || null,
    };
    if (lot) {
      await run(supabase.from("lots").update(campos).eq("id", lot.id));
      if ((lot.paddock_id ?? "") !== paddockId) {
        await run(supabase.rpc("move_lot", { p_lot_id: lot.id, p_paddock_id: paddockId || null, p_data: hoje() }));
      }
      return lot.id;
    }
    const r = await run(
      supabase.from("lots").insert({ ...campos, farm_id: farmId, paddock_id: paddockId || null, paddock_desde: paddockId ? inicio : null }).select("id").single(),
    );
    return (r as { id: string }).id;
  }, (id) => {
    onSaved?.(id as string);
    onClose();
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={lot ? `Editar ${lot.nome}` : "Novo lote"}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: (e) => setErr(/lots_nome_unico/.test(String((e as Error).message)) ? new Error("Já existe um lote ativo com esse nome.") : e) })}>
            {lot ? "Salvar" : "Criar lote"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Grid>
          <Field label="Nome"><input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Engorda 2027" /></Field>
          <Field label="Categoria"><input className="input" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Garrotes, vacas de cria..." /></Field>
          <Field label="Sistema">
            <select className="input" value={sistema} onChange={(e) => setSistema(e.target.value as Sistema)}>
              {Object.entries(SISTEMA_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Pasto"><PaddockSelect value={paddockId} onChange={setPaddockId} /></Field>
          <Field label="Dieta / suplemento" hint="Dieta nova entra só com o nome; os ingredientes ficam em Dietas e trato.">
            <DietSelect value={dietId} onChange={setDietId} />
          </Field>
          <Field label="Peso-alvo de saída" hint="Usado na projeção de abate."><NumInput value={alvo} onChange={setAlvo} suffix="kg" placeholder="540" /></Field>
          <Field label="Formado em"><input type="date" className="input" value={inicio} onChange={(e) => setInicio(e.target.value)} /></Field>
        </Grid>
        <Field label="Observações"><textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
