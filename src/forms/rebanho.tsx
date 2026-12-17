// Formulários do rebanho: entrada, edição, saída e trocas de lote/piquete.
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { run, useActiveAnimals, useFarmMutation, useHeadcounts, useLots, usePaddocks, useSettings, DEFAULT_SETTINGS, type Animal, type Lot } from "@/lib/db";
import { fmtBRL, fmtInt, fmtKg, fmtNum, hoje, parseNum } from "@/lib/format";
import {
  arrobas,
  CATEGORIAS,
  CATEGORIA_LABEL,
  CATEGORIA_SEXO,
  RACAS,
  SEXO_LABEL,
  categoriaSugerida,
  expandirBrincos,
  type Categoria,
  type Sexo,
} from "@/lib/pecuaria";
import { ErrorNote, Field, Grid, Modal } from "@/components/ui";
import { LotSelect, NumInput, PaddockSelect, PartnerSelect } from "@/components/selects";

function useGestor() {
  const { current } = useFarm();
  return canManageMembers(current?.role);
}

function RacaInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <>
      <input className="input" list="racas" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Nelore" />
      <datalist id="racas">{RACAS.map((r) => <option key={r} value={r} />)}</datalist>
    </>
  );
}

// ---------------------------------------------------------------------------
// Entrada de animais (compra ou nascimento), com brinco ou só por quantidade
// ---------------------------------------------------------------------------
export function EntradaAnimaisModal({ open, onClose, lotId: lotInicial }: { open: boolean; onClose: () => void; lotId?: string }) {
  const gestor = useGestor();
  const [modo, setModo] = useState<"brinco" | "quantidade">("brinco");
  const [origem, setOrigem] = useState<"comprado" | "nascido">("comprado");
  const [brincos, setBrincos] = useState("");
  const [qtd, setQtd] = useState("");
  const [data, setData] = useState(hoje());
  const [lotId, setLotId] = useState(lotInicial ?? "");
  const [sexo, setSexo] = useState<Sexo>("M");
  const [categoria, setCategoria] = useState<Categoria>("garrote");
  const [raca, setRaca] = useState("Nelore");
  const [nascimento, setNascimento] = useState("");
  const [peso, setPeso] = useState("");
  const [valor, setValor] = useState("");
  const [valorPor, setValorPor] = useState<"total" | "arroba">("total");
  const [partnerId, setPartnerId] = useState("");
  const [lancar, setLancar] = useState(gestor);
  const cfg = useSettings().data ?? DEFAULT_SETTINGS;
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setErr(null);
      setLotId(lotInicial ?? "");
    }
  }, [open, lotInicial]);

  // Categoria acompanha sexo e idade.
  useEffect(() => {
    const sug = categoriaSugerida(sexo, nascimento || null);
    if (sug) setCategoria(sug);
    else if (CATEGORIA_SEXO[categoria] !== sexo) setCategoria(sexo === "M" ? "garrote" : "novilha");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sexo, nascimento]);

  const lista = useMemo(() => expandirBrincos(brincos), [brincos]);
  const n = modo === "brinco" ? lista.brincos.length : Math.max(0, Math.trunc(parseNum(qtd) ?? 0));
  const pesoMedio = parseNum(peso);
  // Compra por arroba: total = preço da @ x arrobas do lote comprado (peso médio x cabeças).
  const arrobasCompra = pesoMedio && n > 0 ? arrobas(pesoMedio * n, cfg.rendimento_carcaca_pct) : null;
  const valorDigitado = parseNum(valor);
  const valorTotal =
    valorPor === "total" ? valorDigitado : valorDigitado !== null && arrobasCompra ? Math.round(valorDigitado * arrobasCompra * 100) / 100 : null;

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (n === 0) throw new Error(modo === "brinco" ? "Informe pelo menos um brinco." : "Informe a quantidade.");
    if (modo === "brinco" && lista.erro) throw new Error(lista.erro);
    if (modo === "quantidade") {
      if (!lotId) throw new Error("Escolha o lote que vai receber as cabeças.");
      await run(
        supabase.rpc("adjust_lot_headcount", {
          p_lot_id: lotId,
          p_tipo: origem === "nascido" ? "nascimento" : "compra",
          p_quantidade: n,
          p_data: data,
          p_valor_total: valorTotal,
          p_peso_total_kg: pesoMedio ? pesoMedio * n : null,
          p_partner_id: partnerId || null,
          p_motivo: null,
          p_lancar_financeiro: lancar && gestor && origem === "comprado",
        }),
      );
      return;
    }
    const unit = valorTotal !== null && n > 0 ? Math.round((valorTotal / n) * 100) / 100 : null;
    const rows = lista.brincos.map((b) => ({
      farm_id: farmId,
      brinco: b,
      sexo,
      categoria,
      raca: raca.trim() || null,
      nascimento: nascimento || null,
      origem,
      data_entrada: data,
      lot_id: lotId || null,
      peso_entrada_kg: pesoMedio,
      valor_compra: origem === "comprado" ? unit : null,
    }));
    const { error } = await supabase.from("animals").insert(rows);
    if (error) {
      if (/animals_brinco_unico/.test(error.message)) throw new Error("Algum desses brincos já está cadastrado na fazenda.");
      throw error;
    }
    if (lancar && gestor && origem === "comprado" && valorTotal && valorTotal > 0) {
      await run(
        supabase.from("transactions").insert({
          farm_id: farmId,
          tipo: "despesa",
          categoria: "compra_animais",
          descricao: `Compra de ${n} ${n === 1 ? "animal" : "animais"}`,
          valor: valorTotal,
          data,
          lot_id: lotId || null,
          partner_id: partnerId || null,
        }),
      );
    }
  }, () => {
    setBrincos("");
    setQtd("");
    setValor("");
    onClose();
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Entrada de animais"
      wide
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending || n === 0} onClick={() => { setErr(null); salvar.mutate(undefined, { onError: setErr }); }}>
            {salvar.isPending ? "Salvando..." : n > 0 ? `Registrar ${n} ${n === 1 ? "animal" : "animais"}` : "Registrar"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Segment value={origem} onChange={setOrigem} options={[["comprado", "Compra"], ["nascido", "Nascimento"]]} />
          <Segment value={modo} onChange={setModo} options={[["brinco", "Com brinco"], ["quantidade", "Só quantidade"]]} />
        </div>

        {modo === "brinco" ? (
          <Field label="Brincos" hint={lista.erro ? <span className="text-red-700">{lista.erro}</span> : n > 0 ? `${n} ${n === 1 ? "animal" : "animais"}: ${lista.brincos.slice(0, 6).join(", ")}${n > 6 ? "..." : ""}` : "Separe por vírgula ou espaço. Faixas como 101-150 viram um animal por número."}>
            <textarea className="input min-h-[4.5rem] font-mono" value={brincos} onChange={(e) => setBrincos(e.target.value)} placeholder="101-150, 210, 214" />
          </Field>
        ) : (
          <Grid>
            <Field label="Quantidade de cabeças">
              <NumInput value={qtd} onChange={setQtd} placeholder="30" />
            </Field>
            <Field label="Lote" hint="Cabeças sem brinco ficam contadas no lote.">
              <LotSelect value={lotId} onChange={setLotId} vazio="Escolha o lote" />
            </Field>
          </Grid>
        )}

        <Grid cols={3}>
          <Field label="Data de entrada">
            <input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} />
          </Field>
          {modo === "brinco" && (
            <Field label="Lote">
              <LotSelect value={lotId} onChange={setLotId} />
            </Field>
          )}
          <Field label={modo === "brinco" ? "Peso de entrada (média)" : "Peso médio"}>
            <NumInput value={peso} onChange={setPeso} suffix="kg" placeholder="280" />
          </Field>
        </Grid>

        {modo === "brinco" && (
          <Grid cols={3}>
            <Field label="Sexo">
              <select className="input" value={sexo} onChange={(e) => setSexo(e.target.value as Sexo)}>
                <option value="M">Macho</option>
                <option value="F">Fêmea</option>
              </select>
            </Field>
            <Field label="Nascimento" hint="Opcional. Sugere a categoria.">
              <input type="date" className="input" value={nascimento} onChange={(e) => setNascimento(e.target.value)} max={data} />
            </Field>
            <Field label="Categoria">
              <select className="input" value={categoria} onChange={(e) => setCategoria(e.target.value as Categoria)}>
                {CATEGORIAS.filter((c) => CATEGORIA_SEXO[c] === sexo).map((c) => <option key={c} value={c}>{CATEGORIA_LABEL[c]}</option>)}
              </select>
            </Field>
            <Field label="Raça">
              <RacaInput value={raca} onChange={setRaca} />
            </Field>
          </Grid>
        )}

        {origem === "comprado" && (
          <Grid>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="label mb-0">{valorPor === "total" ? "Valor total da compra" : "Preço da arroba"}</span>
                <div className="inline-flex rounded-md border border-stone-300 bg-white p-0.5 text-xs">
                  {([["total", "R$ total"], ["arroba", "R$ por @"]] as const).map(([k, t]) => (
                    <button key={k} type="button" onClick={() => setValorPor(k)} className={`rounded px-2 py-0.5 ${valorPor === k ? "bg-pasto-fundo text-cal" : "text-stone-600 hover:text-stone-900"}`}>{t}</button>
                  ))}
                </div>
              </div>
              <NumInput value={valor} onChange={setValor} suffix={valorPor === "total" ? "R$" : "R$/@"} placeholder="0,00" aria-label={valorPor === "total" ? "Valor total da compra" : "Preço da arroba"} />
              <span className="mt-1 block text-xs text-stone-500">
                {valorPor === "total"
                  ? valorTotal && n > 0 ? `${fmtBRL(valorTotal / n)} por cabeça` : null
                  : !pesoMedio || n === 0
                    ? "Informe o peso de entrada para calcular o total."
                    : `${fmtNum(arrobasCompra, 1)} @ (${fmtInt(n)} cab. de ${fmtKg(pesoMedio, 0)})${valorTotal ? ` = ${fmtBRL(valorTotal)}, ${fmtBRL(valorTotal / n)} por cabeça` : ""}`}
              </span>
            </div>
            <Field label="Vendedor">
              <PartnerSelect value={partnerId} onChange={setPartnerId} tipoNovo="fornecedor" />
            </Field>
          </Grid>
        )}
        {origem === "comprado" && gestor && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={lancar} onChange={(e) => setLancar(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" />
            Lançar a compra como despesa no financeiro
          </label>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

export function Segment<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<[T, string]> }) {
  return (
    <div className="inline-flex rounded-lg border border-stone-300 bg-stone-50 p-0.5" role="radiogroup">
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${value === v ? "bg-white text-stone-900 shadow-sm ring-1 ring-stone-200" : "text-stone-500 hover:text-stone-800"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Edição da ficha do animal
// ---------------------------------------------------------------------------
export function AnimalEditModal({ open, onClose, animal }: { open: boolean; onClose: () => void; animal: Animal }) {
  const femeas = useActiveAnimals();
  const [f, setF] = useState(() => toForm(animal));
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setF(toForm(animal));
      setErr(null);
    }
  }, [open, animal]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  const salvar = useFarmMutation(async () => {
    const { error } = await supabase
      .from("animals")
      .update({
        brinco: f.brinco.trim(),
        nome: f.nome.trim() || null,
        raca: f.raca.trim() || null,
        sexo: f.sexo,
        categoria: f.categoria,
        nascimento: f.nascimento || null,
        pelagem: f.pelagem.trim() || null,
        mae_id: f.mae_id || null,
        pai: f.pai.trim() || null,
        peso_entrada_kg: parseNum(f.peso_entrada_kg),
        observacao: f.observacao.trim() || null,
      })
      .eq("id", animal.id);
    if (error) {
      if (/animals_brinco_unico/.test(error.message)) throw new Error("Já existe outro animal com esse brinco.");
      throw error;
    }
  }, onClose);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Editar animal ${animal.brinco}`}
      wide
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>
            {salvar.isPending ? "Salvando..." : "Salvar"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Grid cols={3}>
          <Field label="Brinco"><input className="input" value={f.brinco} onChange={(e) => set("brinco", e.target.value)} /></Field>
          <Field label="Nome (opcional)"><input className="input" value={f.nome} onChange={(e) => set("nome", e.target.value)} /></Field>
          <Field label="Raça"><RacaInput value={f.raca} onChange={(v) => set("raca", v)} /></Field>
          <Field label="Sexo">
            <select className="input" value={f.sexo} onChange={(e) => { const s = e.target.value as Sexo; setF((x) => ({ ...x, sexo: s, categoria: CATEGORIA_SEXO[x.categoria] === s ? x.categoria : s === "M" ? "garrote" : "novilha" })); }}>
              <option value="M">{SEXO_LABEL.M}</option>
              <option value="F">{SEXO_LABEL.F}</option>
            </select>
          </Field>
          <Field label="Categoria">
            <select className="input" value={f.categoria} onChange={(e) => set("categoria", e.target.value as Categoria)}>
              {CATEGORIAS.filter((c) => CATEGORIA_SEXO[c] === f.sexo).map((c) => <option key={c} value={c}>{CATEGORIA_LABEL[c]}</option>)}
            </select>
          </Field>
          <Field label="Nascimento"><input type="date" className="input" value={f.nascimento} onChange={(e) => set("nascimento", e.target.value)} /></Field>
          <Field label="Pelagem"><input className="input" value={f.pelagem} onChange={(e) => set("pelagem", e.target.value)} placeholder="Branca" /></Field>
          <Field label="Mãe">
            <select className="input" value={f.mae_id} onChange={(e) => set("mae_id", e.target.value)}>
              <option value="">Não informada</option>
              {femeas.data?.filter((a) => a.sexo === "F" && a.id !== animal.id).map((a) => <option key={a.id} value={a.id}>{a.brinco}{a.nome ? ` · ${a.nome}` : ""}</option>)}
            </select>
          </Field>
          <Field label="Pai / sêmen"><input className="input" value={f.pai} onChange={(e) => set("pai", e.target.value)} /></Field>
          <Field label="Peso de entrada"><NumInput value={f.peso_entrada_kg} onChange={(v) => set("peso_entrada_kg", v)} suffix="kg" /></Field>
        </Grid>
        <Field label="Observações"><textarea className="input" rows={2} value={f.observacao} onChange={(e) => set("observacao", e.target.value)} /></Field>
        <p className="text-xs text-stone-500">Para mudar de lote, use "Mudar de lote" na ficha. Assim a troca fica no histórico.</p>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

function toForm(a: Animal) {
  return {
    brinco: a.brinco,
    nome: a.nome ?? "",
    raca: a.raca ?? "",
    sexo: a.sexo,
    categoria: a.categoria,
    nascimento: a.nascimento ?? "",
    pelagem: a.pelagem ?? "",
    mae_id: a.mae_id ?? "",
    pai: a.pai ?? "",
    peso_entrada_kg: a.peso_entrada_kg?.toString().replace(".", ",") ?? "",
    observacao: a.observacao ?? "",
  };
}

// ---------------------------------------------------------------------------
// Mudar animais de lote
// ---------------------------------------------------------------------------
export function MoverAnimaisModal({ open, onClose, ids, onDone }: { open: boolean; onClose: () => void; ids: string[]; onDone?: () => void }) {
  const [lotId, setLotId] = useState("");
  const [data, setData] = useState(hoje());
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => { if (open) setErr(null); }, [open]);
  const salvar = useFarmMutation(async () => {
    await run(supabase.rpc("move_animals", { p_animal_ids: ids, p_lot_id: lotId || null, p_data: data }));
  }, () => { onDone?.(); onClose(); });
  return (
    <Modal open={open} onClose={onClose} title={`Mudar ${ids.length} ${ids.length === 1 ? "animal" : "animais"} de lote`}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Mudar de lote</button></>}>
      <div className="space-y-3">
        <Field label="Lote de destino"><LotSelect value={lotId} onChange={setLotId} vazio="Tirar do lote" /></Field>
        <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Mudar animais de módulo
// O módulo acompanha o lote: o animal passa para um lote que já está no
// módulo de destino, ou para um lote novo criado ali na hora.
// ---------------------------------------------------------------------------
export function MoverModuloModal({ open, onClose, ids, rotulo, onDone }: { open: boolean; onClose: () => void; ids: string[]; rotulo?: string; onDone?: () => void }) {
  const lots = useLots();
  const paddocks = usePaddocks();
  const heads = useHeadcounts();
  const [paddockId, setPaddockId] = useState("");
  const [destino, setDestino] = useState<string>(""); // id do lote ou "novo"
  const [nomeNovo, setNomeNovo] = useState("");
  const [data, setData] = useState(hoje());
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => { if (open) { setErr(null); setPaddockId(""); setDestino(""); setNomeNovo(""); setData(hoje()); } }, [open]);

  const modulo = paddocks.data?.find((p) => p.id === paddockId);
  const lotesAli = useMemo(() => (lots.data ?? []).filter((l) => l.ativo && paddockId && l.paddock_id === paddockId), [lots.data, paddockId]);

  // Ao trocar de módulo: com um lote só, já escolhe ele; sem lote, sugere criar.
  useEffect(() => {
    if (!paddockId) return;
    setDestino(lotesAli.length === 1 ? lotesAli[0].id : lotesAli.length === 0 ? "novo" : "");
    setNomeNovo(modulo ? `Lote ${modulo.nome}` : "");
  }, [paddockId, lotesAli, modulo]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!paddockId) throw new Error("Escolha o módulo de destino.");
    let lotId = destino;
    if (!lotId) throw new Error("Escolha em qual lote do módulo os animais vão ficar.");
    if (lotId === "novo") {
      if (!nomeNovo.trim()) throw new Error("Dê um nome para o lote novo.");
      const r = await run<{ id: string }>(
        supabase.from("lots").insert({ farm_id: farmId, nome: nomeNovo.trim(), data_inicio: data, paddock_id: paddockId, paddock_desde: data }).select("id").single(),
      );
      lotId = r.id;
    }
    await run(supabase.rpc("move_animals", { p_animal_ids: ids, p_lot_id: lotId, p_data: data }));
  }, () => { onDone?.(); onClose(); });

  const titulo = rotulo ? `Mudar ${rotulo} de módulo` : `Mudar ${ids.length} ${ids.length === 1 ? "animal" : "animais"} de módulo`;
  const cab = (id: string) => heads.data?.find((h) => h.lot_id === id)?.cabecas ?? 0;

  return (
    <Modal open={open} onClose={onClose} title={titulo}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Mudar de módulo</button></>}>
      <div className="space-y-4">
        <Grid>
          <Field label="Módulo de destino"><PaddockSelect value={paddockId} onChange={setPaddockId} vazio="Escolha o módulo" /></Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>
        </Grid>

        {paddockId && (
          <fieldset>
            <legend className="label">Fica em qual lote do módulo</legend>
            <div className="divide-y divide-stone-200 overflow-hidden rounded-lg border border-stone-200">
              {lotesAli.map((l) => (
                <label key={l.id} className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm ${destino === l.id ? "bg-stone-50" : "hover:bg-stone-50/60"}`}>
                  <input type="radio" name="destino-modulo" className="h-4 w-4 accent-[#1d2b15]" checked={destino === l.id} onChange={() => setDestino(l.id)} />
                  <span className="flex-1 font-medium">{l.nome}</span>
                  <span className="text-xs text-stone-500">{fmtInt(cab(l.id))} cab.</span>
                </label>
              ))}
              <label className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm ${destino === "novo" ? "bg-stone-50" : "hover:bg-stone-50/60"}`}>
                <input type="radio" name="destino-modulo" className="h-4 w-4 accent-[#1d2b15]" checked={destino === "novo"} onChange={() => setDestino("novo")} />
                <span className="shrink-0">Lote novo</span>
                {destino === "novo" && (
                  <input className="input h-8 min-w-0 flex-1 py-1" value={nomeNovo} onChange={(e) => setNomeNovo(e.target.value)} aria-label="Nome do lote novo" />
                )}
              </label>
            </div>
            <p className="mt-2 text-xs text-stone-500">
              {lotesAli.length
                ? "O módulo acompanha o lote. Os animais entram no lote escolhido e ficam onde ele estiver."
                : "Ainda não tem lote nesse módulo. Os animais formam um lote novo, já colocado lá."}
            </p>
          </fieldset>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Mudar lote de piquete
// ---------------------------------------------------------------------------
export function MoverLoteModal({ open, onClose, lot }: { open: boolean; onClose: () => void; lot: Lot | null }) {
  const [paddockId, setPaddockId] = useState("");
  const [data, setData] = useState(hoje());
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => { if (open) { setErr(null); setPaddockId(""); } }, [open]);
  const salvar = useFarmMutation(async () => {
    await run(supabase.rpc("move_lot", { p_lot_id: lot!.id, p_paddock_id: paddockId || null, p_data: data }));
  }, onClose);
  if (!lot) return null;
  return (
    <Modal open={open} onClose={onClose} title={`Mudar ${lot.nome} de módulo`}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Mudar de módulo</button></>}>
      <div className="space-y-3">
        <Field label="Módulo de destino" hint="O módulo de onde o lote saiu entra em descanso, se ficar vazio.">
          <PaddockSelect value={paddockId} onChange={setPaddockId} vazio="Tirar do módulo" />
        </Field>
        <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Saída: venda ou morte (animais com brinco ou cabeças sem brinco de um lote)
// ---------------------------------------------------------------------------
export function SaidaModal({
  open,
  onClose,
  ids = [],
  lotSemBrinco,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  ids?: string[];
  lotSemBrinco?: Lot | null;
  onDone?: () => void;
}) {
  const gestor = useGestor();
  const lots = useLots();
  const [tipo, setTipo] = useState<"venda" | "morte">("venda");
  const [data, setData] = useState(hoje());
  const [qtd, setQtd] = useState("");
  const [valor, setValor] = useState("");
  const [peso, setPeso] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [motivo, setMotivo] = useState("");
  const [lancar, setLancar] = useState(gestor);
  const [lotId, setLotId] = useState("");
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setErr(null);
      setLotId(lotSemBrinco?.id ?? "");
    }
  }, [open, lotSemBrinco]);

  const porQuantidade = ids.length === 0;
  const lotSel = lots.data?.find((l) => l.id === lotId) ?? null;
  const n = porQuantidade ? Math.trunc(parseNum(qtd) ?? 0) : ids.length;

  const salvar = useFarmMutation(async () => {
    if (porQuantidade) {
      if (!lotSel) throw new Error("Escolha o lote.");
      if (n <= 0) throw new Error("Informe a quantidade.");
      await run(
        supabase.rpc("adjust_lot_headcount", {
          p_lot_id: lotSel.id,
          p_tipo: tipo,
          p_quantidade: n,
          p_data: data,
          p_valor_total: parseNum(valor),
          p_peso_total_kg: parseNum(peso),
          p_partner_id: partnerId || null,
          p_motivo: motivo.trim() || null,
          p_lancar_financeiro: lancar && gestor && tipo === "venda",
        }),
      );
    } else {
      await run(
        supabase.rpc("register_exit", {
          p_animal_ids: ids,
          p_tipo: tipo,
          p_data: data,
          p_valor_total: parseNum(valor),
          p_peso_total_kg: parseNum(peso),
          p_partner_id: partnerId || null,
          p_motivo: motivo.trim() || null,
          p_lancar_financeiro: lancar && gestor && tipo === "venda",
        }),
      );
    }
  }, () => { onDone?.(); onClose(); });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={porQuantidade ? "Saída de cabeças sem brinco" : `Saída de ${ids.length} ${ids.length === 1 ? "animal" : "animais"}`}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>
            {tipo === "venda" ? "Registrar venda" : "Registrar morte"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Segment value={tipo} onChange={setTipo} options={[["venda", "Venda"], ["morte", "Morte"]]} />
        {porQuantidade && (
          <Grid>
            <Field label="Lote"><LotSelect value={lotId} onChange={setLotId} vazio="Escolha o lote" /></Field>
            <Field label="Quantidade" hint={lotSel ? `${lotSel.cabecas_sem_brinco} cabeças sem brinco no lote` : undefined}><NumInput value={qtd} onChange={setQtd} /></Field>
          </Grid>
        )}
        <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>
        {tipo === "venda" ? (
          <>
            <Grid>
              <Field label="Valor total" hint={parseNum(valor) && n > 0 ? `${fmtBRL(parseNum(valor)! / n)} por cabeça` : undefined}><NumInput value={valor} onChange={setValor} suffix="R$" /></Field>
              <Field label="Peso total vivo"><NumInput value={peso} onChange={setPeso} suffix="kg" /></Field>
            </Grid>
            <Field label="Comprador"><PartnerSelect value={partnerId} onChange={setPartnerId} tipos={["comprador", "frigorifico", "outro"]} /></Field>
            {gestor && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={lancar} onChange={(e) => setLancar(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" />
                Lançar a venda como receita no financeiro
              </label>
            )}
          </>
        ) : (
          <Field label="Causa"><input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Picada de cobra, tristeza parasitária..." /></Field>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
