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
  categoriaDoSexo,
  categoriaSugerida,
  ehEquino,
  expandirBrincos,
  type Categoria,
  type Sexo,
} from "@/lib/pecuaria";
import { ErrorNote, Field, Grid, Modal } from "@/components/ui";
import { CausaSelect, LotSelect, NumInput, PaddockSelect, PartnerSelect } from "@/components/selects";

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

  // Categoria e sexo andam juntos; o nascimento sugere a categoria do bovino.
  const mudarSexo = (s: Sexo) => { setSexo(s); setCategoria(categoriaDoSexo(categoria, s, nascimento || null)); };
  const mudarNascimento = (d: string) => {
    setNascimento(d);
    const sug = ehEquino(categoria) ? null : categoriaSugerida(sexo, d || null);
    if (sug) setCategoria(sug);
  };
  const mudarCategoria = (c: Categoria) => { setCategoria(c); setSexo(CATEGORIA_SEXO[c]); };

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
              <select className="input" value={sexo} onChange={(e) => mudarSexo(e.target.value as Sexo)}>
                <option value="M">Macho</option>
                <option value="F">Fêmea</option>
              </select>
            </Field>
            <Field label="Nascimento" hint="Opcional. Sugere a categoria.">
              <input type="date" className="input" value={nascimento} onChange={(e) => mudarNascimento(e.target.value)} max={data} />
            </Field>
            <Field label="Categoria">
              <CategoriaSelect value={categoria} onChange={mudarCategoria} />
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
            <select className="input" value={f.sexo} onChange={(e) => { const s = e.target.value as Sexo; setF((x) => ({ ...x, sexo: s, categoria: categoriaDoSexo(x.categoria, s, x.nascimento || null) })); }}>
              <option value="M">{SEXO_LABEL.M}</option>
              <option value="F">{SEXO_LABEL.F}</option>
            </select>
          </Field>
          <Field label="Categoria">
            <CategoriaSelect value={f.categoria} onChange={(c) => setF((x) => ({ ...x, categoria: c, sexo: CATEGORIA_SEXO[c] }))} />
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
// Mudar animais de lote (o Pasto só muda se a pessoa marcar)
// ---------------------------------------------------------------------------
export function MoverAnimaisModal({ open, onClose, ids, onDone }: { open: boolean; onClose: () => void; ids: string[]; onDone?: () => void }) {
  const lots = useLots();
  const paddocks = usePaddocks();
  const [lotId, setLotId] = useState("");
  const [levarPasto, setLevarPasto] = useState(false);
  const [data, setData] = useState(hoje());
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => { if (open) { setErr(null); setLevarPasto(false); } }, [open]);
  const lot = lots.data?.find((l) => l.id === lotId);
  const pastoDoLote = lot?.paddock_id ? paddocks.data?.find((p) => p.id === lot.paddock_id) : undefined;
  const salvar = useFarmMutation(async () => {
    await run(supabase.rpc("move_animals", { p_animal_ids: ids, p_lot_id: lotId || null, p_data: data }));
    if (levarPasto && pastoDoLote) {
      await run(supabase.rpc("move_animals_paddock", { p_animal_ids: ids, p_paddock_id: pastoDoLote.id, p_data: data }));
    }
  }, () => { onDone?.(); onClose(); });
  return (
    <Modal open={open} onClose={onClose} title={`Mudar ${ids.length} ${ids.length === 1 ? "animal" : "animais"} de lote`}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Mudar de lote</button></>}>
      <div className="space-y-3">
        <Field label="Lote de destino"><LotSelect value={lotId} onChange={setLotId} vazio="Tirar do lote" /></Field>
        <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        {pastoDoLote ? (
          <label className="flex items-start gap-2.5 rounded-lg border border-stone-200 px-3 py-2.5 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#1d2b15]" checked={levarPasto} onChange={(e) => setLevarPasto(e.target.checked)} />
            <span>
              Levar também para o Pasto do lote, <strong className="font-medium">{pastoDoLote.nome}</strong>
              <span className="block text-xs text-stone-500">Sem marcar, os animais continuam no Pasto onde estão.</span>
            </span>
          </label>
        ) : (
          <p className="text-xs text-stone-500">Os animais continuam no Pasto onde estão.</p>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Mudar animais de Pasto (o lote só muda se a pessoa marcar)
// ---------------------------------------------------------------------------
export function MoverPastoModal({ open, onClose, ids, rotulo, onDone }: { open: boolean; onClose: () => void; ids: string[]; rotulo?: string; onDone?: () => void }) {
  const lots = useLots();
  const paddocks = usePaddocks();
  const heads = useHeadcounts();
  const [paddockId, setPaddockId] = useState("");
  const [trocarLote, setTrocarLote] = useState(false);
  const [destino, setDestino] = useState<string>(""); // id do lote ou "novo"
  const [nomeNovo, setNomeNovo] = useState("");
  const [data, setData] = useState(hoje());
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => { if (open) { setErr(null); setPaddockId(""); setTrocarLote(false); setDestino(""); setNomeNovo(""); setData(hoje()); } }, [open]);

  const pasto = paddocks.data?.find((p) => p.id === paddockId);
  const lotesAli = useMemo(() => (lots.data ?? []).filter((l) => l.ativo && paddockId && l.paddock_id === paddockId), [lots.data, paddockId]);

  // Ao trocar de Pasto: com um lote só ali, já sugere ele; sem lote, sugere criar.
  useEffect(() => {
    if (!paddockId) return;
    setDestino(lotesAli.length === 1 ? lotesAli[0].id : lotesAli.length === 0 ? "novo" : "");
    setNomeNovo(pasto ? `Lote ${pasto.nome}` : "");
  }, [paddockId, lotesAli, pasto]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    let lotId: string | null = null;
    if (trocarLote && paddockId) {
      if (!destino) throw new Error("Escolha o lote de destino ou desmarque a troca de lote.");
      if (destino === "novo") {
        if (!nomeNovo.trim()) throw new Error("Dê um nome para o lote novo.");
        lotId = (await run<{ id: string }>(
          supabase.from("lots").insert({ farm_id: farmId, nome: nomeNovo.trim(), data_inicio: data, paddock_id: paddockId, paddock_desde: data }).select("id").single(),
        )).id;
      } else lotId = destino;
    }
    await run(supabase.rpc("move_animals_paddock", { p_animal_ids: ids, p_paddock_id: paddockId || null, p_data: data }));
    if (lotId) await run(supabase.rpc("move_animals", { p_animal_ids: ids, p_lot_id: lotId, p_data: data }));
  }, () => { onDone?.(); onClose(); });

  const titulo = rotulo ? `Mudar ${rotulo} de Pasto` : `Mudar ${ids.length} ${ids.length === 1 ? "animal" : "animais"} de Pasto`;
  const cab = (id: string) => heads.data?.find((h) => h.lot_id === id)?.cabecas ?? 0;

  return (
    <Modal open={open} onClose={onClose} title={titulo}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Mudar de Pasto</button></>}>
      <div className="space-y-4">
        <Grid>
          <Field label="Pasto de destino"><PaddockSelect value={paddockId} onChange={setPaddockId} vazio="Tirar do Pasto" /></Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>
        </Grid>

        {paddockId ? (
          <div className="rounded-lg border border-stone-200">
            <label className="flex items-start gap-2.5 px-3 py-2.5 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#1d2b15]" checked={trocarLote} onChange={(e) => setTrocarLote(e.target.checked)} />
              <span>
                Trocar de lote também
                <span className="block text-xs text-stone-500">Sem marcar, os animais mudam de Pasto e continuam no lote atual.</span>
              </span>
            </label>
            {trocarLote && (
              <div className="divide-y divide-stone-200 border-t border-stone-200">
                {lotesAli.map((l) => (
                  <label key={l.id} className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm ${destino === l.id ? "bg-stone-50" : "hover:bg-stone-50/60"}`}>
                    <input type="radio" name="destino-pasto" className="h-4 w-4 accent-[#1d2b15]" checked={destino === l.id} onChange={() => setDestino(l.id)} />
                    <span className="flex-1 font-medium">{l.nome}</span>
                    <span className="text-xs text-stone-500">{fmtInt(cab(l.id))} cab.</span>
                  </label>
                ))}
                <label className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm ${destino === "novo" ? "bg-stone-50" : "hover:bg-stone-50/60"}`}>
                  <input type="radio" name="destino-pasto" className="h-4 w-4 accent-[#1d2b15]" checked={destino === "novo"} onChange={() => setDestino("novo")} />
                  <span className="shrink-0">Lote novo neste Pasto</span>
                  {destino === "novo" && (
                    <input className="input h-8 min-w-0 flex-1 py-1" value={nomeNovo} onChange={(e) => setNomeNovo(e.target.value)} aria-label="Nome do lote novo" />
                  )}
                </label>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-stone-500">Os animais saem do Pasto e continuam no lote atual.</p>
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
    <Modal open={open} onClose={onClose} title={`Mudar ${lot.nome} de Pasto`}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Mudar de Pasto</button></>}>
      <div className="space-y-3">
        <Field label="Pasto de destino" hint="O Pasto de onde o lote saiu entra em descanso, se ficar vazio.">
          <PaddockSelect value={paddockId} onChange={setPaddockId} vazio="Tirar do Pasto" />
        </Field>
        <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Saída: venda, morte ou perda (animais com brinco ou cabeças sem brinco de um lote)
// ---------------------------------------------------------------------------
type TipoSaida = "venda" | "morte" | "perda";

export function SaidaModal({
  open,
  onClose,
  ids = [],
  rotulo,
  lotSemBrinco,
  tipoInicial = "venda",
  soBaixa = false,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  ids?: string[];
  /** Texto do título quando é um animal só (ex.: o brinco). */
  rotulo?: string;
  lotSemBrinco?: Lot | null;
  tipoInicial?: TipoSaida;
  /** Esconde a venda: só morte ou perda. */
  soBaixa?: boolean;
  onDone?: () => void;
}) {
  const gestor = useGestor();
  const lots = useLots();
  const [tipo, setTipo] = useState<TipoSaida>(tipoInicial);
  const [data, setData] = useState(hoje());
  const [qtd, setQtd] = useState("");
  const [valor, setValor] = useState("");
  const [peso, setPeso] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [motivo, setMotivo] = useState("");
  const [causa, setCausa] = useState("");
  const [lancar, setLancar] = useState(gestor);
  const [lotId, setLotId] = useState("");
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setErr(null);
      setTipo(tipoInicial);
      setCausa("");
      setMotivo("");
      setLotId(lotSemBrinco?.id ?? "");
    }
  }, [open, lotSemBrinco, tipoInicial]);

  const porQuantidade = ids.length === 0;
  const lotSel = lots.data?.find((l) => l.id === lotId) ?? null;
  const n = porQuantidade ? Math.trunc(parseNum(qtd) ?? 0) : ids.length;
  const baixa = tipo !== "venda";

  const salvar = useFarmMutation(async () => {
    if (baixa && !causa) throw new Error(tipo === "morte" ? "Escolha a causa da morte." : "Escolha o que aconteceu.");
    if (data > hoje()) throw new Error("A data não pode ser no futuro.");
    if (porQuantidade) {
      if (!lotSel) throw new Error("Escolha o lote.");
      if (n <= 0) throw new Error("Informe a quantidade.");
      await run(
        supabase.rpc("adjust_lot_headcount", {
          p_lot_id: lotSel.id,
          p_tipo: tipo,
          p_quantidade: n,
          p_data: data,
          p_valor_total: baixa ? null : parseNum(valor),
          p_peso_total_kg: parseNum(peso),
          p_partner_id: baixa ? null : partnerId || null,
          p_motivo: motivo.trim() || null,
          p_lancar_financeiro: lancar && gestor && tipo === "venda",
          p_causa: baixa ? causa : null,
        }),
      );
    } else {
      await run(
        supabase.rpc("register_exit", {
          p_animal_ids: ids,
          p_tipo: tipo,
          p_data: data,
          p_valor_total: baixa ? null : parseNum(valor),
          p_peso_total_kg: parseNum(peso),
          p_partner_id: baixa ? null : partnerId || null,
          p_motivo: motivo.trim() || null,
          p_lancar_financeiro: lancar && gestor && tipo === "venda",
          p_causa: baixa ? causa : null,
        }),
      );
    }
  }, () => { onDone?.(); onClose(); });

  const quem = rotulo ?? (ids.length === 1 ? "1 animal" : `${ids.length} animais`);
  const titulo = porQuantidade
    ? soBaixa ? "Baixa de cabeças sem brinco" : "Saída de cabeças sem brinco"
    : soBaixa ? `Dar baixa em ${quem}` : `Saída de ${quem}`;
  const opcoes: Array<[TipoSaida, string]> = soBaixa
    ? [["morte", "Morte"], ["perda", "Perda"]]
    : [["venda", "Venda"], ["morte", "Morte"], ["perda", "Perda"]];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={titulo}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className={baixa ? "btn-danger" : "btn-primary"} disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>
            {tipo === "venda" ? "Registrar venda" : tipo === "morte" ? "Registrar morte" : "Registrar perda"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Segment value={tipo} onChange={(t) => { setTipo(t); setCausa(""); }} options={opcoes} />
        {porQuantidade && (
          <Grid>
            <Field label="Lote"><LotSelect value={lotId} onChange={setLotId} vazio="Escolha o lote" /></Field>
            <Field label="Quantidade" hint={lotSel ? `${lotSel.cabecas_sem_brinco} cabeças sem brinco no lote` : undefined}><NumInput value={qtd} onChange={setQtd} /></Field>
          </Grid>
        )}
        <Field label={baixa ? (tipo === "morte" ? "Data da morte" : "Data em que deu falta") : "Data"}>
          <input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} />
        </Field>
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
          <>
            <Grid>
              <Field label={tipo === "morte" ? "Causa" : "O que aconteceu"}><CausaSelect tipo={tipo} value={causa} onChange={setCausa} /></Field>
              <Field label="Peso estimado" hint="Opcional. Ajuda a medir o prejuízo."><NumInput value={peso} onChange={setPeso} suffix="kg" /></Field>
            </Grid>
            <Field label="Detalhes">
              <input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={tipo === "morte" ? "Achada no Pasto da baixada, veterinário confirmou..." : "Cerca caída no Pasto 4, procurado por 3 dias..."} />
            </Field>
            <p className="text-xs text-stone-500">
              {tipo === "morte" ? "O animal sai do rebanho ativo e fica na lista de Perdas e mortes com o histórico." : "O animal sai do rebanho ativo. Se ele aparecer, o dono ou o gerente desfaz a baixa em Perdas e mortes."}
            </p>
          </>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Categoria: todas as opções; escolher a categoria acerta o sexo.
// ---------------------------------------------------------------------------
function CategoriaSelect({ value, onChange }: { value: Categoria; onChange: (c: Categoria) => void }) {
  const op = (c: Categoria) => <option key={c} value={c}>{CATEGORIA_LABEL[c]}</option>;
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value as Categoria)}>
      <optgroup label="Bovinos">{CATEGORIAS.filter((c) => !ehEquino(c)).map(op)}</optgroup>
      <optgroup label="Equinos">{CATEGORIAS.filter(ehEquino).map(op)}</optgroup>
    </select>
  );
}
