// Janelas da rotação: planejar/ajustar movimento, mover agora, parâmetros e medição de campo.
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { run, useFarmMutation, type Lot } from "@/lib/db";
import { addDays, hoje, parseNum } from "@/lib/format";
import { ErrorNote, Field, Grid, Modal } from "@/components/ui";
import { RULES, REGRAS_PADRAO, diasPrevistosNoModulo, type Candidato, type RuleDef, type RuleKey, type Regras, type Sugestao } from "./calculos";
import { METODO_LABEL, ndviNaData, type ForageSample, type RotationPlan, type useVigorModulos } from "./dados";

const kg = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n).toLocaleString("pt-BR")} kg MS/ha`);

/** Dados da recomendação gravados junto com o plano (imagem, regra, números, confiança). */
export function retratoDoCandidato(c: Candidato | null, regra: string | null) {
  const e = c?.modulo.estimativa ?? null;
  return {
    regra,
    motivo: c?.texto ?? null,
    imagem_data: e?.dataImagem ?? null,
    ndvi: e ? Math.round(e.ndvi * 10000) / 10000 : null,
    massa_kg_ha: e?.massa.massa ?? null,
    massa_min_kg_ha: e?.massa.min ?? null,
    massa_max_kg_ha: e?.massa.max ?? null,
    confianca: c?.confianca ?? null,
    calibracao: e?.massa.reta ?? null,
    dias_descanso: c?.diasDescanso ?? null,
  };
}

// ---------------------------------------------------------------------------
// Planejar (manual), aceitar com ajuste ou ajustar um plano
// ---------------------------------------------------------------------------
export interface PlanoAlvo {
  lote: Lot | null;
  /** Plano existente (ajustar). */
  plano?: RotationPlan | null;
  /** Sugestão calculada ainda não gravada (aceitar com ajuste). */
  sugestao?: Sugestao | null;
  pesoTotalKg?: number | null;
}

export function PlanoModal({
  alvo,
  onClose,
  lotes,
  candidatosDe,
  regras,
}: {
  alvo: PlanoAlvo | null;
  onClose: () => void;
  lotes: Lot[];
  /** Candidatos (com motivo de exclusão) para o lote, numa data de entrada. */
  candidatosDe: (lotId: string, entrada: string) => Sugestao | null;
  regras: Regras;
}) {
  const open = !!alvo;
  const [lotId, setLotId] = useState("");
  const [paddockId, setPaddockId] = useState("");
  const [entrada, setEntrada] = useState(hoje());
  const [saida, setSaida] = useState("");
  const [obs, setObs] = useState("");
  const [saidaTocada, setSaidaTocada] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (!alvo) return;
    setErr(null);
    setSaidaTocada(false);
    setLotId(alvo.lote?.id ?? alvo.plano?.lot_id ?? "");
    const p = alvo.plano;
    const s = alvo.sugestao;
    setPaddockId(p?.paddock_id ?? s?.escolhido?.modulo.id ?? "");
    setEntrada(p?.entrada_prevista ?? s?.entrada ?? hoje());
    setSaida(p?.saida_prevista ?? s?.saida ?? "");
    setObs(p?.observacao ?? "");
  }, [alvo]);

  const sug = useMemo(() => (lotId ? candidatosDe(lotId, entrada) : null), [lotId, entrada, candidatosDe]);
  const cand = sug?.candidatos.find((c) => c.modulo.id === paddockId) ?? null;

  // Saída sugerida pelo consumo do lote, até a pessoa mexer nela.
  useEffect(() => {
    if (!open || saidaTocada || !cand?.modulo.estimativa || !alvo?.pesoTotalKg) return;
    const d = diasPrevistosNoModulo(cand.modulo.estimativa.massa, cand.modulo.areaHa, alvo.pesoTotalKg, regras);
    if (d != null) setSaida(addDays(entrada, Math.max(1, d)));
  }, [open, saidaTocada, cand, entrada, alvo, regras]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!lotId) throw new Error("Escolha o lote.");
    if (!paddockId) throw new Error("Escolha o Pasto.");
    if (saida && saida < entrada) throw new Error("A saída não pode ser antes da entrada.");
    const plano = alvo?.plano;
    const sugerido = alvo?.sugestao?.escolhido?.modulo.id ?? plano?.paddock_id ?? null;
    const mudou = !!sugerido && (sugerido !== paddockId || (alvo?.sugestao ? alvo.sugestao.entrada !== entrada : plano?.entrada_prevista !== entrada));
    const retrato = paddockId === plano?.paddock_id ? {} : retratoDoCandidato(cand, plano?.regra ?? alvo?.sugestao?.regra ?? null);
    const campos = { paddock_id: paddockId, entrada_prevista: entrada, saida_prevista: saida || null, observacao: obs.trim() || null };

    if (plano) {
      await run(supabase.from("rotation_plans").update({ ...campos, ...retrato, status: "aceito", ajustado: plano.ajustado || mudou }).eq("id", plano.id));
      return;
    }
    // Lote com outro plano em aberto: o novo substitui.
    await run(supabase.from("rotation_plans").update({ status: "cancelado" }).eq("lot_id", lotId).in("status", ["pendente", "aceito"]));
    const deSugestao = !!alvo?.sugestao?.escolhido;
    await run(
      supabase.from("rotation_plans").insert({
        farm_id: farmId,
        lot_id: lotId,
        ...campos,
        ...retratoDoCandidato(cand, deSugestao ? alvo!.sugestao!.regra : "Planejado manualmente"),
        origem: deSugestao ? "sugestao" : "manual",
        ajustado: deSugestao && mudou,
        status: "aceito",
      }),
    );
  }, onClose);

  if (!alvo) return null;
  const titulo = alvo.plano ? "Ajustar próximo movimento" : alvo.sugestao ? "Aceitar com ajuste" : "Planejar movimento";
  const opcoes = sug?.candidatos ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={titulo}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar plano</button>
        </>
      }
    >
      <div className="space-y-3">
        {!alvo.lote && !alvo.plano ? (
          <Field label="Lote">
            <select className="input" value={lotId} onChange={(e) => setLotId(e.target.value)}>
              <option value="">Escolha o lote</option>
              {lotes.map((l) => (
                <option key={l.id} value={l.id}>{l.nome}</option>
              ))}
            </select>
          </Field>
        ) : (
          <p className="text-sm text-stone-600">Lote <strong className="text-stone-900">{alvo.lote?.nome ?? lotes.find((l) => l.id === lotId)?.nome}</strong></p>
        )}
        <Field
          label="Pasto de destino"
          hint={cand ? (cand.ok ? `Atende às regras: ${cand.texto}.` : `Fora das regras: ${cand.texto}. Você pode planejar mesmo assim.`) : undefined}
        >
          <select className="input" value={paddockId} onChange={(e) => { setPaddockId(e.target.value); setSaidaTocada(false); }}>
            <option value="">Escolha o Pasto</option>
            {opcoes.filter((c) => c.motivo !== "atual").map((c) => (
              <option key={c.modulo.id} value={c.modulo.id}>
                {c.ok ? "✓ " : ""}{c.modulo.nome} · {c.ok ? kg(c.modulo.estimativa?.massa.massa) : c.texto}
              </option>
            ))}
          </select>
        </Field>
        <Grid>
          <Field label="Entrada prevista"><input type="date" className="input" value={entrada} onChange={(e) => setEntrada(e.target.value)} /></Field>
          <Field label="Saída prevista" hint={!saidaTocada && saida ? "Calculada pelo consumo do lote." : undefined}>
            <input type="date" className="input" value={saida} min={entrada} onChange={(e) => { setSaida(e.target.value); setSaidaTocada(true); }} />
          </Field>
        </Grid>
        <Field label="Observação"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Opcional" /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Mover agora (executa o plano)
// ---------------------------------------------------------------------------
export function MoverModal({ plano, nomeLote, nomeModulo, onClose }: { plano: RotationPlan | null; nomeLote: string; nomeModulo: string; onClose: () => void }) {
  const [data, setData] = useState(hoje());
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (plano) {
      setErr(null);
      setData(plano.entrada_prevista < hoje() ? plano.entrada_prevista : hoje());
    }
  }, [plano]);
  const mover = useFarmMutation(async () => {
    await run(supabase.rpc("execute_rotation_plan", { p_plan_id: plano!.id, p_data: data }));
  }, onClose);
  if (!plano) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Mover ${nomeLote}`}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={mover.isPending} onClick={() => mover.mutate(undefined, { onError: setErr })}>Confirmar movimento</button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm">O lote vai para <strong>{nomeModulo}</strong>. O Pasto de onde ele sai entra em descanso e a movimentação fica registrada.</p>
        <Field label="Data do movimento"><input type="date" className="input" value={data} max={hoje()} onChange={(e) => setData(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Parâmetros (rule_config)
// ---------------------------------------------------------------------------
export function ParametrosModal({
  open,
  onClose,
  linhas,
  pesoUa,
  podeEditar,
}: {
  open: boolean;
  onClose: () => void;
  linhas: Array<{ chave: string; valor: number }>;
  pesoUa: number;
  podeEditar: boolean;
}) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [err, setErr] = useState<unknown>(null);
  const gravado = useMemo(() => new Map(linhas.map((l) => [l.chave, Number(l.valor)])), [linhas]);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setVals(Object.fromEntries(RULES.map((r) => [r.chave, String(gravado.get(r.chave) ?? r.padrao).replace(".", ",")])));
  }, [open, gravado]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    const upserts: Array<{ farm_id: string; chave: string; valor: number }> = [];
    const apagar: string[] = [];
    for (const r of RULES) {
      const v = parseNum(vals[r.chave]);
      if (v === null) throw new Error(`Informe um valor para "${r.label}".`);
      if (v < r.min || v > r.max) throw new Error(`"${r.label}" deve ficar entre ${r.min.toLocaleString("pt-BR")} e ${r.max.toLocaleString("pt-BR")}.`);
      if (v === r.padrao) {
        if (gravado.has(r.chave)) apagar.push(r.chave);
      } else if (gravado.get(r.chave) !== v) upserts.push({ farm_id: farmId, chave: r.chave, valor: v });
    }
    const v = (k: RuleKey) => parseNum(vals[k]) ?? REGRAS_PADRAO[k];
    if (v("massa_saida_kg_ha") >= v("massa_entrada_kg_ha")) throw new Error("O alvo de saída precisa ser menor que o alvo de entrada.");
    if (upserts.length) await run(supabase.from("rule_config").upsert(upserts, { onConflict: "farm_id,chave" }));
    if (apagar.length) await run(supabase.from("rule_config").delete().eq("farm_id", farmId).in("chave", apagar));
  }, onClose);

  const grupos = useMemo(() => {
    const g = new Map<string, RuleDef[]>();
    for (const r of RULES) g.set(r.grupo, [...(g.get(r.grupo) ?? []), r]);
    return [...g.entries()];
  }, []);

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Parâmetros da rotação"
      footer={
        podeEditar ? (
          <>
            <button className="btn-ghost mr-auto" onClick={() => setVals(Object.fromEntries(RULES.map((r) => [r.chave, String(r.padrao).replace(".", ",")])))}>Voltar ao padrão</button>
            <button className="btn-ghost" onClick={onClose}>Cancelar</button>
            <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar parâmetros</button>
          </>
        ) : (
          <button className="btn-secondary livre" onClick={onClose}>Fechar</button>
        )
      }
    >
      <div className="space-y-6">
        <p className="text-sm text-stone-600">
          São pontos de partida para calibrar por capim, região e época. Valem só para esta fazenda.
          {!podeEditar && " Só o dono ou o gerente podem alterar."}
        </p>
        {grupos.map(([grupo, regras]) => (
          <section key={grupo}>
            <h3 className="mb-2 text-sm font-semibold">{grupo}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {regras.map((r) => (
                <Field key={r.chave} label={r.label} hint={<>{r.ajuda} <span className="text-stone-400">Padrão: {r.padrao.toLocaleString("pt-BR")}.</span></>}>
                  <div className="flex items-center gap-2">
                    <input className="input" inputMode="decimal" disabled={!podeEditar} value={vals[r.chave] ?? ""} onChange={(e) => setVals((s) => ({ ...s, [r.chave]: e.target.value }))} />
                    <span className="shrink-0 text-xs text-stone-500">{r.unidade}</span>
                  </div>
                </Field>
              ))}
              {grupo === "Consumo e lotação" && (
                <Field label="Peso de 1 UA" hint="Muda em Configurações (vale para todo o sistema).">
                  <div className="flex items-center gap-2">
                    <input className="input" disabled value={pesoUa.toLocaleString("pt-BR")} />
                    <span className="shrink-0 text-xs text-stone-500">kg de peso vivo</span>
                  </div>
                </Field>
              )}
            </div>
          </section>
        ))}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Medição de campo (massa de forragem)
// ---------------------------------------------------------------------------
export function MedicaoModal({
  open,
  onClose,
  modulos,
  vigor,
  pctMin,
  inicial,
}: {
  open: boolean;
  onClose: () => void;
  modulos: Array<{ id: string; nome: string; tipo_capim: string | null }>;
  vigor: ReturnType<typeof useVigorModulos>;
  pctMin: number;
  inicial?: string | null;
}) {
  const qc = useQueryClient();
  const [paddockId, setPaddockId] = useState("");
  const [data, setData] = useState(hoje());
  const [massa, setMassa] = useState("");
  const [metodo, setMetodo] = useState<ForageSample["metodo"]>("corte");
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErr(null);
      setAviso(null);
      setPaddockId(inicial ?? "");
      setMassa("");
      setObs("");
      setData(hoje());
    }
  }, [open, inicial]);

  const mod = modulos.find((m) => m.id === paddockId);

  const salvar = useFarmMutation(
    async (_: void, farmId) => {
      const m = parseNum(massa);
      if (!paddockId) throw new Error("Escolha o Pasto.");
      if (m === null || m <= 0 || m >= 30000) throw new Error("Informe a massa seca em kg por hectare (ex.: 3200).");
      if (data > hoje()) throw new Error("A data não pode ser no futuro.");
      const img = await ndviNaData(vigor.area, vigor.scenes, paddockId, data, pctMin, (key, fn) =>
        qc.fetchQuery({ queryKey: key, queryFn: fn, staleTime: Infinity }),
      ).catch(() => null);
      await run(
        supabase.from("forage_samples").insert({
          farm_id: farmId,
          paddock_id: paddockId,
          data,
          massa_kg_ha: m,
          metodo,
          observacao: obs.trim() || null,
          ndvi: img?.ndvi ?? null,
          imagem_data: img?.imagem_data ?? null,
        }),
      );
      return img;
    },
    (img) =>
      img
        ? onClose()
        : setAviso("Medição salva, mas não havia imagem sem nuvem até 10 dias da data. Ela fica no histórico e não entra na calibração."),
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Lançar medição de campo"
      footer={
        aviso ? (
          <button className="btn-primary" onClick={onClose}>Entendi</button>
        ) : (
          <>
            <button className="btn-ghost" onClick={onClose}>Cancelar</button>
            <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>
              {salvar.isPending ? "Buscando a imagem do dia..." : "Salvar medição"}
            </button>
          </>
        )
      }
    >
      {aviso ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{aviso}</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-stone-600">
            Cada medição é comparada com o NDVI do Pasto na imagem mais próxima da data. Com medições suficientes do mesmo capim, a fazenda passa a usar a própria reta em vez da genérica.
          </p>
          <Field label="Pasto" hint={mod ? `Capim: ${mod.tipo_capim ?? "não informado (cadastre na tela Pastos)"}` : undefined}>
            <select className="input" value={paddockId} onChange={(e) => setPaddockId(e.target.value)}>
              <option value="">Escolha o Pasto</option>
              {modulos.map((m) => (
                <option key={m.id} value={m.id}>{m.nome}</option>
              ))}
            </select>
          </Field>
          <Grid>
            <Field label="Data da medição"><input type="date" className="input" value={data} max={hoje()} onChange={(e) => setData(e.target.value)} /></Field>
            <Field label="Massa seca (kg MS/ha)"><input className="input" inputMode="decimal" value={massa} onChange={(e) => setMassa(e.target.value)} placeholder="ex.: 3200" /></Field>
          </Grid>
          <Field label="Método">
            <select className="input" value={metodo} onChange={(e) => setMetodo(e.target.value as ForageSample["metodo"])}>
              {Object.entries(METODO_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </Field>
          <Field label="Observação"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Opcional" /></Field>
          <ErrorNote error={err} />
        </div>
      )}
    </Modal>
  );
}

