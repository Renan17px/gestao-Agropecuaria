// Formulários de manejo: pesagem, sanidade e reprodução.
import { useEffect, useMemo, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { run, useActiveAnimals, useFarmMutation, useHeadcounts, useLots, useStockBalance, useStockItems, type HealthEvent } from "@/lib/db";
import { fmtData, fmtKg, fmtNum, hoje, parseNum } from "@/lib/format";
import { REPRO_LABEL, SANIDADE_LABEL, UNIDADES, previsaoParto, type Sexo, type TipoRepro, type TipoSanidade, type Unidade } from "@/lib/pecuaria";
import { ErrorNote, Field, Grid, Modal } from "@/components/ui";
import { LotSelect, NumInput } from "@/components/selects";
import { Segment } from "./rebanho";

// ---------------------------------------------------------------------------
// Pesagem
// ---------------------------------------------------------------------------
export function PesagemModal({ open, onClose, animalId, lotId }: { open: boolean; onClose: () => void; animalId?: string; lotId?: string }) {
  const animais = useActiveAnimals();
  const [modo, setModo] = useState<"individual" | "amostra">(lotId && !animalId ? "amostra" : "individual");
  const [data, setData] = useState(hoje());
  const [loteAmostra, setLoteAmostra] = useState(lotId ?? "");
  const [pesoMedio, setPesoMedio] = useState("");
  const [nAmostra, setNAmostra] = useState("");
  const [linhas, setLinhas] = useState<Array<{ animal_id: string; brinco: string; peso: string }>>([]);
  const [brinco, setBrinco] = useState("");
  const [peso, setPeso] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const brincoRef = useRef<HTMLInputElement>(null);

  const porBrinco = useMemo(() => new Map((animais.data ?? []).map((a) => [a.brinco.trim().toUpperCase(), a])), [animais.data]);
  const fixo = animalId ? animais.data?.find((a) => a.id === animalId) : null;

  useEffect(() => {
    if (open) {
      setErr(null);
      setLinhas([]);
      setPeso("");
      setBrinco("");
      setModo(lotId && !animalId ? "amostra" : "individual");
      setLoteAmostra(lotId ?? "");
    }
  }, [open, lotId, animalId]);

  function adicionar() {
    setErr(null);
    const a = fixo ?? porBrinco.get(brinco.trim().toUpperCase());
    const p = parseNum(peso);
    if (!a) return setErr(new Error(`Brinco ${brinco || "?"} não encontrado entre os animais ativos.`));
    if (!p || p <= 0) return setErr(new Error("Informe o peso."));
    setLinhas((l) => [...l.filter((x) => x.animal_id !== a.id), { animal_id: a.id, brinco: a.brinco, peso: peso }]);
    setBrinco("");
    setPeso("");
    brincoRef.current?.focus();
  }

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (modo === "amostra") {
      const p = parseNum(pesoMedio);
      const n = Math.trunc(parseNum(nAmostra) ?? 0);
      if (!loteAmostra) throw new Error("Escolha o lote.");
      if (!p || p <= 0) throw new Error("Informe o peso médio.");
      if (n < 1) throw new Error("Informe quantos animais foram pesados.");
      await run(supabase.from("weighings").insert({ farm_id: farmId, data, lot_id: loteAmostra, peso_kg: p, n_animais: n }));
      return;
    }
    let rows = linhas;
    if (fixo && parseNum(peso)) rows = [{ animal_id: fixo.id, brinco: fixo.brinco, peso }];
    if (rows.length === 0) throw new Error("Adicione pelo menos uma pesagem.");
    await run(supabase.from("weighings").insert(rows.map((r) => ({ farm_id: farmId, data, animal_id: r.animal_id, peso_kg: parseNum(r.peso) }))));
  }, onClose);

  const total = fixo ? (parseNum(peso) ? 1 : 0) : linhas.length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={fixo ? `Pesar ${fixo.brinco}` : "Registrar pesagem"}
      wide={!fixo}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>
            {modo === "amostra" ? "Salvar pesagem" : total > 1 ? `Salvar ${total} pesagens` : "Salvar pesagem"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!fixo && <Segment value={modo} onChange={setModo} options={[["individual", "Por animal"], ["amostra", "Amostra do lote"]]} />}
        <Field label="Data da pesagem"><input type="date" className="input sm:w-48" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>

        {modo === "amostra" ? (
          <Grid cols={3}>
            <Field label="Lote"><LotSelect value={loteAmostra} onChange={setLoteAmostra} vazio="Escolha o lote" /></Field>
            <Field label="Peso médio"><NumInput value={pesoMedio} onChange={setPesoMedio} suffix="kg" /></Field>
            <Field label="Animais pesados"><NumInput value={nAmostra} onChange={setNAmostra} /></Field>
          </Grid>
        ) : fixo ? (
          <Field label="Peso"><NumInput value={peso} onChange={setPeso} suffix="kg" autoFocus /></Field>
        ) : (
          <>
            <form
              className="grid grid-cols-[1fr_1fr_auto] items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                adicionar();
              }}
            >
              <Field label="Brinco">
                <input ref={brincoRef} className="input" list="brincos-ativos" value={brinco} onChange={(e) => setBrinco(e.target.value)} />
              </Field>
              <Field label="Peso"><NumInput value={peso} onChange={setPeso} suffix="kg" /></Field>
              <button className="btn-secondary">Adicionar</button>
              <datalist id="brincos-ativos">{animais.data?.map((a) => <option key={a.id} value={a.brinco} />)}</datalist>
            </form>
            <p className="text-xs text-stone-500">Digite o brinco, o peso e aperte Enter. Repita para o próximo animal.</p>
            {linhas.length > 0 && (
              <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
                {linhas.map((l) => (
                  <li key={l.animal_id} className="flex items-center justify-between px-3 py-1.5 text-sm">
                    <span className="font-medium">{l.brinco}</span>
                    <span className="flex items-center gap-3">
                      <span className="numero-sm">{fmtKg(parseNum(l.peso))}</span>
                      <button onClick={() => setLinhas((x) => x.filter((y) => y.animal_id !== l.animal_id))} className="text-stone-400 hover:text-red-700" aria-label={`Remover ${l.brinco}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Sanidade
// ---------------------------------------------------------------------------
export function SanidadeModal({
  open,
  onClose,
  animalId,
  lotId,
  evento,
}: {
  open: boolean;
  onClose: () => void;
  animalId?: string;
  lotId?: string;
  /** Quando vem preenchido, o formulário edita essa aplicação em vez de criar outra. */
  evento?: HealthEvent | null;
}) {
  const animais = useActiveAnimals();
  const heads = useHeadcounts();
  const itens = useStockItems();
  const saldos = useStockBalance();
  const [alvo, setAlvo] = useState<"lote" | "animal">(animalId ? "animal" : "lote");
  const [lote, setLote] = useState(lotId ?? "");
  const [brinco, setBrinco] = useState("");
  const [tipo, setTipo] = useState<TipoSanidade>("vacina");
  const [dose, setDose] = useState("");
  const [data, setData] = useState(hoje());
  const [n, setN] = useState("");
  const [proxima, setProxima] = useState("");
  const [carencia, setCarencia] = useState("");
  const [itemId, setItemId] = useState("");
  const [qtd, setQtd] = useState("");
  const [resp, setResp] = useState("");
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const [novo, setNovo] = useState<{ nome: string; unidade: Unidade } | null>(null);

  const editando = !!evento;
  const fixoId = evento?.animal_id ?? animalId;
  const fixo = fixoId ? (animais.data?.find((a) => a.id === fixoId) ?? null) : null;
  const item = itens.data?.find((i) => i.id === itemId);
  const saldo = saldos.data?.find((b) => b.item_id === itemId)?.saldo ?? 0;
  // Na edição, a quantidade já lançada volta ao saldo antes de comparar.
  const saldoDisponivel = Number(saldo) + (evento && evento.item_id === itemId ? Number(evento.quantidade_usada ?? 0) : 0);
  const produtosSanidade = (itens.data ?? []).filter((i) => i.categoria === "sanidade" && (i.ativo || i.id === itemId));

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setNovo(null);
    if (evento) {
      setAlvo(evento.animal_id ? "animal" : "lote");
      setLote(evento.lot_id ?? "");
      setTipo(evento.tipo);
      setDose(evento.dose ?? "");
      setData(evento.data);
      setN(String(evento.n_animais));
      setProxima(evento.proxima_dose ?? "");
      setCarencia(evento.carencia_dias !== null ? String(evento.carencia_dias) : "");
      setItemId(evento.item_id ?? "");
      setQtd(evento.quantidade_usada !== null ? String(evento.quantidade_usada).replace(".", ",") : "");
      setResp(evento.responsavel ?? "");
      setObs(evento.observacao ?? "");
    } else {
      setAlvo(animalId ? "animal" : "lote");
      setLote(lotId ?? "");
    }
  }, [open, animalId, lotId, evento]);

  // Sugere o nº de animais pelo tamanho do lote (só ao criar).
  useEffect(() => {
    if (!editando && alvo === "lote" && lote) {
      const h = heads.data?.find((x) => x.lot_id === lote);
      if (h) setN(String(h.cabecas || ""));
    }
  }, [alvo, lote, heads.data, editando]);

  const criarProduto = useFarmMutation(
    async (v: { nome: string; unidade: Unidade }, farmId) =>
      (await run<{ id: string }>(supabase.from("stock_items").insert({ farm_id: farmId, nome: v.nome.trim(), categoria: "sanidade", unidade: v.unidade }).select("id").single())).id,
    (id) => {
      setItemId(id);
      setNovo(null);
    },
  );

  const salvar = useFarmMutation(async (_: void, farmId) => {
    let animal_id: string | null = null;
    let lot_id: string | null = null;
    if (alvo === "animal") {
      const a = fixo ?? animais.data?.find((x) => x.brinco.trim().toUpperCase() === brinco.trim().toUpperCase());
      if (!a) throw new Error("Animal não encontrado.");
      animal_id = a.id;
    } else {
      if (!lote) throw new Error("Escolha o lote.");
      lot_id = lote;
    }
    // Aplicações antigas, lançadas antes do vínculo com o estoque, podem continuar sem item.
    const semItemPermitido = editando && !evento!.item_id;
    if (!itemId && !semItemPermitido) throw new Error("Escolha o produto do estoque.");
    const q = parseNum(qtd);
    if (itemId && !(q && q > 0)) throw new Error("Informe a quantidade usada.");
    const campos = {
      data,
      tipo,
      produto: item?.nome ?? evento?.produto ?? "",
      dose: dose.trim() || null,
      animal_id,
      lot_id,
      n_animais: alvo === "animal" ? 1 : Math.max(1, Math.trunc(parseNum(n) ?? 1)),
      proxima_dose: proxima || null,
      carencia_dias: parseNum(carencia),
      item_id: itemId || null,
      quantidade_usada: itemId ? q : null,
      responsavel: resp.trim() || null,
      observacao: obs.trim() || null,
    };
    // O banco refaz a baixa no estoque sozinho quando a aplicação é criada ou editada.
    if (evento) await run(supabase.from("health_events").update(campos).eq("id", evento.id).select("id").single());
    else await run(supabase.from("health_events").insert({ farm_id: farmId, ...campos }));
  }, () => {
    setDose("");
    setProxima("");
    setItemId("");
    setQtd("");
    setObs("");
    onClose();
  });

  const titulo = editando ? "Editar aplicação" : fixo ? `Sanidade de ${fixo.brinco}` : "Registrar sanidade";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={titulo}
      wide
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>
            {editando ? "Salvar alterações" : "Salvar"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!fixo && <Segment value={alvo} onChange={setAlvo} options={[["lote", "Lote inteiro"], ["animal", "Um animal"]]} />}
        <Grid cols={3}>
          {!fixo && alvo === "lote" && <Field label="Lote"><LotSelect value={lote} onChange={setLote} vazio="Escolha o lote" /></Field>}
          {!fixo && alvo === "animal" && (
            <Field label="Brinco">
              <input className="input" list="brincos-san" value={brinco} onChange={(e) => setBrinco(e.target.value)} />
              <datalist id="brincos-san">{animais.data?.map((a) => <option key={a.id} value={a.brinco} />)}</datalist>
            </Field>
          )}
          {!fixo && alvo === "lote" && <Field label="Animais tratados"><NumInput value={n} onChange={setN} /></Field>}
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        </Grid>

        <div className="rounded-lg border border-stone-200 bg-stone-50/60 p-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
            <div>
              <span className="label">Produto do estoque</span>
              {novo ? (
                <div className="flex gap-1.5">
                  <input
                    autoFocus
                    className="input min-w-0 flex-1 border-pasto"
                    placeholder="Nome do produto"
                    value={novo.nome}
                    onChange={(e) => setNovo({ ...novo, nome: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); if (novo.nome.trim()) criarProduto.mutate(novo, { onError: setErr }); }
                      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setNovo(null); }
                    }}
                  />
                  <select className="input w-24" value={novo.unidade} onChange={(e) => setNovo({ ...novo, unidade: e.target.value as Unidade })} aria-label="Unidade">
                    {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                  <button type="button" className="btn-primary btn-sm shrink-0" disabled={!novo.nome.trim() || criarProduto.isPending} onClick={() => criarProduto.mutate(novo, { onError: setErr })}>Criar</button>
                  <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => setNovo(null)}>Cancelar</button>
                </div>
              ) : (
                <select
                  className="input"
                  value={itemId}
                  onChange={(e) => (e.target.value === "__novo__" ? setNovo({ nome: "", unidade: "mL" }) : setItemId(e.target.value))}
                >
                  <option value="">{editando && !evento!.item_id ? `${evento!.produto} (lançado sem estoque)` : "Escolha o produto"}</option>
                  {produtosSanidade.map((i) => {
                    const sd = saldos.data?.find((b) => b.item_id === i.id)?.saldo ?? 0;
                    return <option key={i.id} value={i.id}>{i.nome} ({fmtNum(Number(sd), 1)} {i.unidade} em estoque)</option>;
                  })}
                  <option value="__novo__">+ Cadastrar produto novo…</option>
                </select>
              )}
            </div>
            <div>
              <span className="label">Quantidade usada</span>
              <NumInput value={qtd} onChange={setQtd} suffix={item?.unidade ?? ""} disabled={!itemId} placeholder={itemId ? "0" : "—"} />
            </div>
          </div>
          <p className="mt-2 text-xs text-stone-500">
            {item
              ? (parseNum(qtd) ?? 0) > saldoDisponivel
                ? <span className="text-red-700">O estoque tem só {fmtNum(saldoDisponivel, 1)} {item.unidade}. Dá para salvar, mas o saldo fica negativo; lance a entrada em Estoque.</span>
                : <>Sai do estoque ao salvar. Saldo depois: {fmtNum(saldoDisponivel - (parseNum(qtd) ?? 0), 1)} {item.unidade}.</>
              : produtosSanidade.length
                ? "Só aparecem os itens de sanidade do Estoque. A quantidade usada sai do estoque ao salvar."
                : "Nenhum produto de sanidade no Estoque ainda. Cadastre aqui mesmo em \"+ Cadastrar produto novo\" e lance a entrada depois em Estoque."}
          </p>
        </div>

        <Grid cols={3}>
          <Field label="Tipo">
            <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoSanidade)}>
              {Object.entries(SANIDADE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Dose"><input className="input" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="1 mL / 50 kg" /></Field>
          <Field label="Carência"><NumInput value={carencia} onChange={setCarencia} suffix="dias" /></Field>
          <Field label="Próxima dose" hint="Aparece no painel quando estiver perto."><input type="date" className="input" value={proxima} onChange={(e) => setProxima(e.target.value)} min={data} /></Field>
          <Field label="Responsável"><input className="input" value={resp} onChange={(e) => setResp(e.target.value)} /></Field>
        </Grid>
        <Field label="Observações"><textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Reprodução
// ---------------------------------------------------------------------------
export function ReproModal({ open, onClose, animalId }: { open: boolean; onClose: () => void; animalId?: string }) {
  const animais = useActiveAnimals();
  const lots = useLots();
  const [brinco, setBrinco] = useState("");
  const [tipo, setTipo] = useState<TipoRepro>("cobertura");
  const [data, setData] = useState(hoje());
  const [touro, setTouro] = useState("");
  const [resultado, setResultado] = useState<"prenhe" | "vazia">("prenhe");
  const [prev, setPrev] = useState("");
  const [obs, setObs] = useState("");
  const [bezBrinco, setBezBrinco] = useState("");
  const [bezSexo, setBezSexo] = useState<Sexo>("M");
  const [bezPeso, setBezPeso] = useState("");
  const [err, setErr] = useState<unknown>(null);

  const fixo = animalId ? animais.data?.find((a) => a.id === animalId) : null;
  const femeas = (animais.data ?? []).filter((a) => a.sexo === "F");

  useEffect(() => { if (open) setErr(null); }, [open]);
  useEffect(() => {
    if (tipo === "cobertura" || tipo === "inseminacao") setPrev(previsaoParto(data));
    else if (tipo !== "diagnostico") setPrev("");
  }, [tipo, data]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    const mae = fixo ?? femeas.find((a) => a.brinco.trim().toUpperCase() === brinco.trim().toUpperCase());
    if (!mae) throw new Error("Fêmea não encontrada entre os animais ativos.");
    let bezerro_id: string | null = null;
    if (tipo === "parto" && bezBrinco.trim()) {
      const bez = await run(
        supabase
          .from("animals")
          .insert({
            farm_id: farmId,
            brinco: bezBrinco.trim(),
            sexo: bezSexo,
            categoria: bezSexo === "M" ? "bezerro" : "bezerra",
            raca: null,
            nascimento: data,
            data_entrada: data,
            origem: "nascido",
            mae_id: mae.id,
            pai: touro.trim() || null,
            lot_id: mae.lot_id,
            peso_entrada_kg: parseNum(bezPeso),
          })
          .select("id")
          .single(),
      );
      bezerro_id = (bez as { id: string }).id;
    }
    await run(
      supabase.from("repro_events").insert({
        farm_id: farmId,
        animal_id: mae.id,
        data,
        tipo,
        touro: touro.trim() || null,
        resultado: tipo === "diagnostico" ? resultado : null,
        previsao_parto: (tipo === "diagnostico" && resultado === "prenhe") || tipo === "cobertura" || tipo === "inseminacao" ? prev || null : null,
        bezerro_id,
        observacao: obs.trim() || null,
      }),
    );
  }, () => {
    setBezBrinco("");
    setBezPeso("");
    setObs("");
    onClose();
  });

  const loteMae = fixo?.lot_id ? lots.data?.find((l) => l.id === fixo.lot_id)?.nome : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={fixo ? `Reprodução de ${fixo.brinco}` : "Registrar reprodução"}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar</button>
        </>
      }
    >
      <div className="space-y-3">
        {!fixo && (
          <Field label="Fêmea (brinco)">
            <input className="input" list="femeas" value={brinco} onChange={(e) => setBrinco(e.target.value)} />
            <datalist id="femeas">{femeas.map((a) => <option key={a.id} value={a.brinco} />)}</datalist>
          </Field>
        )}
        <Grid>
          <Field label="Evento">
            <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoRepro)}>
              {Object.entries(REPRO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>
        </Grid>
        {(tipo === "cobertura" || tipo === "inseminacao" || tipo === "parto") && (
          <Field label={tipo === "inseminacao" ? "Sêmen / touro" : "Touro"}><input className="input" value={touro} onChange={(e) => setTouro(e.target.value)} /></Field>
        )}
        {tipo === "diagnostico" && (
          <Segment value={resultado} onChange={setResultado} options={[["prenhe", "Prenhe"], ["vazia", "Vazia"]]} />
        )}
        {(tipo === "cobertura" || tipo === "inseminacao" || (tipo === "diagnostico" && resultado === "prenhe")) && (
          <Field label="Previsão de parto" hint={tipo !== "diagnostico" ? `Calculada com 290 dias de gestação: ${fmtData(prev)}` : "Pelo tamanho do feto, se o veterinário informou."}>
            <input type="date" className="input" value={prev} onChange={(e) => setPrev(e.target.value)} />
          </Field>
        )}
        {tipo === "parto" && (
          <div className="rounded-lg border border-stone-200 bg-cal/50 p-3">
            <p className="mb-2 text-sm font-medium">Cadastrar o bezerro {loteMae ? `(entra no lote ${loteMae})` : "(no lote da mãe)"}</p>
            <Grid cols={3}>
              <Field label="Brinco"><input className="input" value={bezBrinco} onChange={(e) => setBezBrinco(e.target.value)} placeholder="Opcional" /></Field>
              <Field label="Sexo">
                <select className="input" value={bezSexo} onChange={(e) => setBezSexo(e.target.value as Sexo)}>
                  <option value="M">Macho</option>
                  <option value="F">Fêmea</option>
                </select>
              </Field>
              <Field label="Peso ao nascer"><NumInput value={bezPeso} onChange={setBezPeso} suffix="kg" /></Field>
            </Grid>
          </div>
        )}
        <Field label="Observações"><textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
