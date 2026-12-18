// Formulários de manejo: pesagem, sanidade, reprodução, castração, troca de lote e sêmen.
import { useEffect, useMemo, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { run, useActiveAnimals, useFarmMutation, useHeadcounts, useLots, useMembers, useSemen, useStockBalance, useStockItems, type HealthEvent, type Semen } from "@/lib/db";
import { useAuth } from "@/auth/AuthProvider";
import { fmtBRL, fmtData, fmtKg, fmtNum, hoje, parseNum } from "@/lib/format";
import { METODO_CASTRACAO_LABEL, RACAS, REPRO_LABEL, SANIDADE_LABEL, expandirBrincos, previsaoParto, type MetodoCastracao, type Sexo, type TipoRepro, type TipoSanidade } from "@/lib/pecuaria";
import { ErrorNote, Field, Grid, Modal } from "@/components/ui";
import { LotSelect, NumInput, PartnerSelect } from "@/components/selects";
import { MoverAnimaisModal, SaidaModal, Segment } from "./rebanho";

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
  const members = useMembers();
  const { user } = useAuth();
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

  const editando = !!evento;
  const fixoId = evento?.animal_id ?? animalId;
  const fixo = fixoId ? (animais.data?.find((a) => a.id === fixoId) ?? null) : null;
  const item = itens.data?.find((i) => i.id === itemId);
  // Quanto do item dá para usar. Na edição, a quantidade já lançada volta ao saldo.
  const disponivel = (id: string) =>
    Math.max(0, Number(saldos.data?.find((b) => b.item_id === id)?.saldo ?? 0) + (evento && evento.item_id === id ? Number(evento.quantidade_usada ?? 0) : 0));
  const saldoDisponivel = itemId ? disponivel(itemId) : 0;
  // Só os produtos de sanidade que têm saldo (e o já escolhido, ao editar).
  const produtosSanidade = (itens.data ?? []).filter((i) => i.categoria === "sanidade" && (i.id === itemId || (i.ativo && disponivel(i.id) > 0)));
  const temSanidadeSemSaldo = (itens.data ?? []).some((i) => i.categoria === "sanidade" && i.ativo);
  const pessoas = (members.data ?? []).map((m) => m.full_name?.trim()).filter((x): x is string => !!x);
  const responsaveis = resp && !pessoas.includes(resp) ? [resp, ...pessoas] : pessoas;
  const meuNome = members.data?.find((m) => m.user_id === user?.id)?.full_name?.trim() ?? "";
  const qtdNum = parseNum(qtd) ?? 0;
  const acimaDoSaldo = !!item && qtdNum > saldoDisponivel + 1e-9;

  useEffect(() => {
    if (!open) return;
    setErr(null);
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
      setResp(meuNome);
    }
    // meuNome entra só para preencher quando a lista de pessoas chega.
  }, [open, animalId, lotId, evento, meuNome]);

  // Sugere o nº de animais pelo tamanho do lote (só ao criar).
  useEffect(() => {
    if (!editando && alvo === "lote" && lote) {
      const h = heads.data?.find((x) => x.lot_id === lote);
      if (h) setN(String(h.cabecas || ""));
    }
  }, [alvo, lote, heads.data, editando]);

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
    if (itemId && q! > saldoDisponivel + 1e-9) throw new Error(`O estoque tem só ${fmtNum(saldoDisponivel, 2)} ${item?.unidade ?? ""} de ${item?.nome ?? "produto"}.`);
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
      responsavel: resp || null,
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
              <select className="input" value={itemId} onChange={(e) => { setItemId(e.target.value); setQtd(""); }}>
                <option value="">{editando && !evento!.item_id ? `${evento!.produto} (lançado sem estoque)` : "Escolha o produto"}</option>
                {produtosSanidade.map((i) => (
                  <option key={i.id} value={i.id}>{i.nome} · {fmtNum(disponivel(i.id), 2)} {i.unidade} disponíveis</option>
                ))}
              </select>
            </div>
            <div>
              <span className="label">Quantidade usada</span>
              <NumInput
                value={qtd}
                onChange={(v) => setQtd((parseNum(v) ?? 0) > saldoDisponivel ? String(+saldoDisponivel.toFixed(3)).replace(".", ",") : v)}
                suffix={item?.unidade ?? ""}
                disabled={!itemId}
                placeholder={itemId ? `até ${fmtNum(saldoDisponivel, 2)}` : "—"}
                aria-invalid={acimaDoSaldo}
              />
            </div>
          </div>
          <p className="mt-2 text-xs text-stone-500">
            {item ? (
              <>
                Máximo {fmtNum(saldoDisponivel, 2)} {item.unidade}, o que tem no estoque.{" "}
                <button type="button" className="underline decoration-stone-300 underline-offset-2 hover:text-stone-800" onClick={() => setQtd(String(+saldoDisponivel.toFixed(3)).replace(".", ","))}>Usar tudo</button>
                {" · "}Saldo depois: {fmtNum(Math.max(0, saldoDisponivel - qtdNum), 2)} {item.unidade}.
              </>
            ) : produtosSanidade.length ? (
              "Só aparecem os produtos de sanidade com saldo no Estoque. O que for usado sai do estoque ao salvar."
            ) : temSanidadeSemSaldo ? (
              "Os produtos de sanidade estão sem saldo. Lance a entrada em Estoque para aparecerem aqui."
            ) : (
              "Nenhum produto de sanidade no Estoque ainda. Cadastre o produto e lance a entrada em Estoque."
            )}
          </p>
        </div>

        <Grid cols={3}>
          <Field label="Tipo">
            <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoSanidade)}>
              {Object.entries(SANIDADE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Dose por animal"><input className="input" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="1 mL / 50 kg" /></Field>
          <Field label="Carência"><NumInput value={carencia} onChange={setCarencia} suffix="dias" /></Field>
          <Field label="Próxima dose" hint="Aparece no painel quando estiver perto."><input type="date" className="input" value={proxima} onChange={(e) => setProxima(e.target.value)} min={data} /></Field>
          <Field label="Responsável">
            <select className="input" value={resp} onChange={(e) => setResp(e.target.value)}>
              <option value="">Ninguém</option>
              {responsaveis.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
            </select>
          </Field>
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
  const [semenId, setSemenId] = useState("");
  const semen = useSemen();
  const [bezBrinco, setBezBrinco] = useState("");
  const [bezSexo, setBezSexo] = useState<Sexo>("M");
  const [bezPeso, setBezPeso] = useState("");
  const [err, setErr] = useState<unknown>(null);

  const fixo = animalId ? animais.data?.find((a) => a.id === animalId) : null;
  const femeas = (animais.data ?? []).filter((a) => a.sexo === "F");

  useEffect(() => { if (open) { setErr(null); setSemenId(""); } }, [open]);
  const semenComSaldo = (semen.data ?? []).filter((x) => x.ativo && x.saldo > 0);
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
        semen_id: tipo === "inseminacao" ? semenId || null : null,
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
        {tipo === "inseminacao" && (
          <Field
            label="Sêmen do botijão"
            hint={semenComSaldo.length ? "Gasta 1 dose do Controle de sêmen." : "Nenhum sêmen com doses no Controle de sêmen. Pode escrever o touro abaixo."}
          >
            <select
              className="input"
              value={semenId}
              onChange={(e) => {
                setSemenId(e.target.value);
                const s = semen.data?.find((x) => x.id === e.target.value);
                if (s) setTouro(s.touro);
              }}
            >
              <option value="">Não usar o controle de sêmen</option>
              {semenComSaldo.map((x) => <option key={x.id} value={x.id}>{x.touro}{x.raca ? ` (${x.raca})` : ""} · {x.saldo} {x.saldo === 1 ? "dose" : "doses"}</option>)}
            </select>
          </Field>
        )}
        {(tipo === "cobertura" || tipo === "inseminacao" || tipo === "parto") && (
          <Field label="Touro"><input className="input" value={touro} onChange={(e) => setTouro(e.target.value)} disabled={tipo === "inseminacao" && !!semenId} /></Field>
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

// ---------------------------------------------------------------------------
// Escolher vários animais: por brinco (aceita faixas "100-120") ou o lote todo
// ---------------------------------------------------------------------------
type AnimalAtivo = NonNullable<ReturnType<typeof useActiveAnimals>["data"]>[number];

function useEscolhaAnimais(open: boolean, filtro?: (a: AnimalAtivo) => boolean, motivoFora = "Ficaram de fora") {
  const animais = useActiveAnimals();
  const [modo, setModo] = useState<"brinco" | "lote">("brinco");
  const [texto, setTexto] = useState("");
  const [lote, setLote] = useState("");
  useEffect(() => {
    if (open) {
      setTexto("");
      setLote("");
    }
  }, [open]);

  const r = useMemo(() => {
    const todos = animais.data ?? [];
    const validos = filtro ? todos.filter(filtro) : todos;
    if (modo === "lote") {
      const doLote = lote ? todos.filter((a) => a.lot_id === lote) : [];
      const sel = doLote.filter((a) => !filtro || filtro(a));
      return { sel, avisos: [] as string[], erro: null as string | null, foraDoFiltro: doLote.length - sel.length };
    }
    const { brincos, erro } = expandirBrincos(texto);
    if (erro) return { sel: [], avisos: [], erro, foraDoFiltro: 0 };
    const porBrinco = new Map(todos.map((a) => [a.brinco.trim().toUpperCase(), a]));
    const okIds = new Set(validos.map((a) => a.id));
    const sel: AnimalAtivo[] = [];
    const naoAchados: string[] = [];
    const fora: string[] = [];
    for (const b of brincos) {
      const a = porBrinco.get(b.toUpperCase());
      if (!a) naoAchados.push(b);
      else if (!okIds.has(a.id)) fora.push(b);
      else sel.push(a);
    }
    const avisos = [
      naoAchados.length ? `Não encontrado entre os animais ativos: ${naoAchados.slice(0, 8).join(", ")}${naoAchados.length > 8 ? "..." : ""}` : "",
      fora.length ? `${motivoFora}: ${fora.slice(0, 8).join(", ")}${fora.length > 8 ? "..." : ""}` : "",
    ].filter(Boolean);
    return { sel, avisos, erro: null, foraDoFiltro: fora.length };
  }, [animais.data, filtro, modo, texto, lote, motivoFora]);

  const campos = (
    <div className="space-y-2">
      <Segment value={modo} onChange={setModo} options={[["brinco", "Por brinco"], ["lote", "Lote inteiro"]]} />
      {modo === "brinco" ? (
        <Field label="Brincos" hint="Separe por vírgula ou espaço. Faixas valem: 100-120.">
          <input className="input" list="brincos-escolha" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="101, 102, 110-115" />
          <datalist id="brincos-escolha">{animais.data?.filter((a) => !filtro || filtro(a)).slice(0, 2000).map((a) => <option key={a.id} value={a.brinco} />)}</datalist>
        </Field>
      ) : (
        <Field label="Lote"><LotSelect value={lote} onChange={setLote} vazio="Escolha o lote" rapido={false} /></Field>
      )}
      <p className="text-xs text-stone-600">
        {r.erro ? <span className="text-red-700">{r.erro}</span> : `${r.sel.length} ${r.sel.length === 1 ? "animal escolhido" : "animais escolhidos"}`}
        {modo === "lote" && r.foraDoFiltro > 0 && ` (${r.foraDoFiltro} do lote não entram)`}
      </p>
      {r.avisos.map((a) => <p key={a} className="text-xs text-amber-800">{a}</p>)}
    </div>
  );
  return { ids: r.sel.map((a) => a.id), sel: r.sel, campos };
}

// ---------------------------------------------------------------------------
// Castração
// ---------------------------------------------------------------------------
const podeCastrar = (a: AnimalAtivo) => a.sexo === "M" && !a.castrado;

export function CastracaoModal({ open, onClose, animalId }: { open: boolean; onClose: () => void; animalId?: string }) {
  const animais = useActiveAnimals();
  const members = useMembers();
  const { user } = useAuth();
  const escolha = useEscolhaAnimais(open && !animalId, podeCastrar, "Já castrados ou fêmeas, ficam de fora");
  const [data, setData] = useState(hoje());
  const [metodo, setMetodo] = useState<MetodoCastracao>("cirurgica");
  const [resp, setResp] = useState("");
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const fixo = animalId ? animais.data?.find((a) => a.id === animalId) ?? null : null;
  const pessoas = (members.data ?? []).map((m) => m.full_name?.trim()).filter((x): x is string => !!x);
  const meuNome = members.data?.find((m) => m.user_id === user?.id)?.full_name?.trim() ?? "";

  useEffect(() => {
    if (open) {
      setErr(null);
      setObs("");
      setResp(meuNome);
    }
  }, [open, meuNome]);

  const ids = fixo ? [fixo.id] : escolha.ids;
  const touros = (fixo ? [fixo] : escolha.sel).filter((a) => a.categoria === "touro").length;

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (ids.length === 0) throw new Error("Escolha pelo menos um macho que ainda não foi castrado.");
    if (data > hoje()) throw new Error("A data não pode ser no futuro.");
    await run(
      supabase.from("castrations").insert(
        ids.map((id) => ({ farm_id: farmId, animal_id: id, data, metodo, responsavel: resp || null, observacao: obs.trim() || null })),
      ),
    );
  }, onClose);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={fixo ? `Castrar ${fixo.brinco}` : "Registrar castração"}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending || ids.length === 0} onClick={() => salvar.mutate(undefined, { onError: setErr })}>
            {ids.length > 1 ? `Castrar ${ids.length} animais` : "Salvar castração"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!fixo && escolha.campos}
        {!fixo && <p className="-mt-2 text-xs text-stone-500">Só entram machos ativos que ainda não foram castrados.</p>}
        <Grid>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>
          <Field label="Método">
            <select className="input" value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoCastracao)}>
              {Object.entries(METODO_CASTRACAO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Responsável">
            <select className="input" value={resp} onChange={(e) => setResp(e.target.value)}>
              <option value="">Ninguém</option>
              {(resp && !pessoas.includes(resp) ? [resp, ...pessoas] : pessoas).map((nome) => <option key={nome} value={nome}>{nome}</option>)}
            </select>
          </Field>
        </Grid>
        {touros > 0 && <p className="text-xs text-stone-600">{touros === 1 ? "1 touro passa" : `${touros} touros passam`} para a categoria boi.</p>}
        <Field label="Observações"><textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Troca de lote em massa: escolhe os animais e usa o mesmo modal da tela Animais
// ---------------------------------------------------------------------------
export function TrocaLoteModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const escolha = useEscolhaAnimais(open);
  const [ids, setIds] = useState<string[] | null>(null);
  useEffect(() => { if (open) setIds(null); }, [open]);
  if (ids) return <MoverAnimaisModal open={open} onClose={onClose} ids={ids} />;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Troca de lote"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={escolha.ids.length === 0} onClick={() => setIds(escolha.ids)}>Escolher o lote de destino</button>
        </>
      }
    >
      <div className="space-y-3">
        {escolha.campos}
        <p className="text-xs text-stone-500">Para mudar só o Pasto, use a tela de Animais ou o mapa.</p>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Sêmen: cadastro do touro/partida e movimentações de doses
// ---------------------------------------------------------------------------
export function SemenModal({ open, onClose, semen }: { open: boolean; onClose: () => void; semen?: Semen | null }) {
  const [f, setF] = useState({ touro: "", raca: "", registro: "", partner_id: "", partida: "", botijao: "", caneca: "", valor_dose: "", observacao: "" });
  const [doses, setDoses] = useState("");
  const [data, setData] = useState(hoje());
  const [err, setErr] = useState<unknown>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setDoses("");
    setData(hoje());
    setF({
      touro: semen?.touro ?? "",
      raca: semen?.raca ?? "",
      registro: semen?.registro ?? "",
      partner_id: semen?.partner_id ?? "",
      partida: semen?.partida ?? "",
      botijao: semen?.botijao ?? "",
      caneca: semen?.caneca ?? "",
      valor_dose: semen?.valor_dose != null ? String(semen.valor_dose).replace(".", ",") : "",
      observacao: semen?.observacao ?? "",
    });
  }, [open, semen]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!f.touro.trim()) throw new Error("Informe o nome do touro.");
    const campos = {
      touro: f.touro.trim(),
      raca: f.raca.trim() || null,
      registro: f.registro.trim() || null,
      partner_id: f.partner_id || null,
      partida: f.partida.trim() || null,
      botijao: f.botijao.trim() || null,
      caneca: f.caneca.trim() || null,
      valor_dose: parseNum(f.valor_dose),
      observacao: f.observacao.trim() || null,
    };
    if (semen) {
      await run(supabase.from("semen").update(campos).eq("id", semen.id).select("id").single());
      return;
    }
    const n = Math.trunc(parseNum(doses) ?? 0);
    if (n < 0) throw new Error("Doses inválidas.");
    const novo = await run<{ id: string }>(supabase.from("semen").insert({ farm_id: farmId, ...campos }).select("id").single());
    if (n > 0) {
      await run(
        supabase.from("semen_moves").insert({
          farm_id: farmId,
          semen_id: novo.id,
          data,
          tipo: "entrada",
          doses: n,
          valor_total: campos.valor_dose != null ? Math.round(campos.valor_dose * n * 100) / 100 : null,
        }),
      );
    }
  }, onClose);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={semen ? `Editar sêmen de ${semen.touro}` : "Cadastrar sêmen"}
      wide
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar</button>
        </>
      }
    >
      <div className="space-y-4">
        <Grid cols={3}>
          <Field label="Touro"><input className="input" value={f.touro} onChange={(e) => set("touro")(e.target.value)} placeholder="Nome do touro" /></Field>
          <Field label="Raça"><input className="input" list="racas-semen" value={f.raca} onChange={(e) => set("raca")(e.target.value)} /></Field>
          <Field label="Registro"><input className="input" value={f.registro} onChange={(e) => set("registro")(e.target.value)} placeholder="RGD, RGN..." /></Field>
          <Field label="Central ou fornecedor"><PartnerSelect value={f.partner_id} onChange={set("partner_id")} tipos={["fornecedor", "outro"]} /></Field>
          <Field label="Partida"><input className="input" value={f.partida} onChange={(e) => set("partida")(e.target.value)} /></Field>
          <Field label="Valor por dose"><NumInput value={f.valor_dose} onChange={set("valor_dose")} suffix="R$" /></Field>
          <Field label="Botijão"><input className="input" value={f.botijao} onChange={(e) => set("botijao")(e.target.value)} /></Field>
          <Field label="Caneca"><input className="input" value={f.caneca} onChange={(e) => set("caneca")(e.target.value)} /></Field>
        </Grid>
        <datalist id="racas-semen">{RACAS.map((r) => <option key={r} value={r} />)}</datalist>
        {!semen && (
          <div className="rounded-lg border border-stone-200 bg-stone-50/60 p-3">
            <Grid>
              <Field label="Doses que chegaram"><NumInput value={doses} onChange={setDoses} suffix="doses" /></Field>
              <Field label="Data da entrada"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>
            </Grid>
            <p className="mt-2 text-xs text-stone-500">
              {parseNum(doses) && parseNum(f.valor_dose) ? `Total ${fmtBRL(parseNum(doses)! * parseNum(f.valor_dose)!)}. ` : ""}
              Cada inseminação com este sêmen gasta 1 dose sozinha.
            </p>
          </div>
        )}
        <Field label="Observações"><textarea className="input" rows={2} value={f.observacao} onChange={(e) => set("observacao")(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

export function SemenMovModal({ open, onClose, semen }: { open: boolean; onClose: () => void; semen: (Semen & { saldo: number }) | null }) {
  const [tipo, setTipo] = useState<"entrada" | "descarte">("entrada");
  const [doses, setDoses] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje());
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setErr(null);
      setTipo("entrada");
      setDoses("");
      setValor("");
      setObs("");
    }
  }, [open]);

  const n = Math.trunc(parseNum(doses) ?? 0);
  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!semen) return;
    if (n <= 0) throw new Error("Informe as doses.");
    if (tipo === "descarte" && n > semen.saldo) throw new Error(`O botijão tem só ${semen.saldo} doses de ${semen.touro}.`);
    const v = parseNum(valor) ?? (semen.valor_dose != null ? Math.round(Number(semen.valor_dose) * n * 100) / 100 : null);
    await run(
      supabase.from("semen_moves").insert({
        farm_id: farmId,
        semen_id: semen.id,
        data,
        tipo,
        doses: n,
        valor_total: tipo === "entrada" ? v : null,
        observacao: obs.trim() || null,
      }),
    );
  }, onClose);

  if (!semen) return null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Doses de ${semen.touro}`}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>{tipo === "entrada" ? "Lançar entrada" : "Lançar descarte"}</button>
        </>
      }
    >
      <div className="space-y-3">
        <Segment value={tipo} onChange={setTipo} options={[["entrada", "Entrada"], ["descarte", "Descarte"]]} />
        <p className="text-sm text-stone-600">Saldo atual: <strong className="font-medium">{semen.saldo} {semen.saldo === 1 ? "dose" : "doses"}</strong></p>
        <Grid>
          <Field label="Doses"><NumInput value={doses} onChange={setDoses} suffix="doses" /></Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} max={hoje()} /></Field>
        </Grid>
        {tipo === "entrada" && (
          <Field label="Valor total" hint={semen.valor_dose != null && !valor ? `Em branco usa ${fmtBRL(Number(semen.valor_dose))} por dose.` : undefined}>
            <NumInput value={valor} onChange={setValor} suffix="R$" />
          </Field>
        )}
        <Field label={tipo === "descarte" ? "Motivo" : "Observações"}>
          <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder={tipo === "descarte" ? "Palheta quebrada, botijão secou..." : ""} />
        </Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Dar baixa (morte ou perda): escolhe os animais e abre o formulário de saída
// ---------------------------------------------------------------------------
export function BaixaModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const escolha = useEscolhaAnimais(open);
  const [modo, setModo] = useState<"brinco" | "sem">("brinco");
  const [passo, setPasso] = useState<null | string[]>(null);
  useEffect(() => {
    if (open) {
      setPasso(null);
      setModo("brinco");
    }
  }, [open]);
  if (passo) return <SaidaModal open={open} onClose={onClose} ids={passo} soBaixa tipoInicial="morte" rotulo={passo.length === 1 ? escolha.sel[0]?.brinco : undefined} />;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Dar baixa por morte ou perda"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={modo === "brinco" && escolha.ids.length === 0} onClick={() => setPasso(modo === "brinco" ? escolha.ids : [])}>Continuar</button>
        </>
      }
    >
      <div className="space-y-4">
        <Segment value={modo} onChange={setModo} options={[["brinco", "Animais com brinco"], ["sem", "Cabeças sem brinco"]]} />
        {modo === "brinco" ? escolha.campos : <p className="text-sm text-stone-600">No próximo passo você escolhe o lote e quantas cabeças sem brinco saíram.</p>}
      </div>
    </Modal>
  );
}
