import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { run, useFarmMutation, useMembers } from "@/lib/db";
import { fmtKg, fmtNum, hoje, parseNum } from "@/lib/format";
import { ErrorNote, Field, Grid, Modal, confirmar } from "@/components/ui";
import { DietSelect, LotSelect, NumInput } from "@/components/selects";
import type { Baia, TratoBaia } from "./dados";
import { QuemFez } from "@/components/QuemFez";

const numStr = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

export function MembroSelect({ value, onChange, vazio = "Ninguém" }: { value: string; onChange: (v: string) => void; vazio?: string }) {
  const m = useMembers();
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{vazio}</option>
      {m.data?.map((x) => <option key={x.user_id} value={x.user_id}>{x.full_name ?? "Sem nome"}</option>)}
    </select>
  );
}

// ---------------------------------------------------------------------------
// Baia: cadastro e edição
// ---------------------------------------------------------------------------
export function BaiaModal({ open, onClose, baia, proximaOrdem }: { open: boolean; onClose: () => void; baia: Baia | null; proximaOrdem: number }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const [nome, setNome] = useState("");
  const [qtd, setQtd] = useState("1");
  const [cap, setCap] = useState("");
  const [area, setArea] = useState("");
  const [lote, setLote] = useState("");
  const [entrada, setEntrada] = useState(hoje());
  const [resp, setResp] = useState("");
  const [ordem, setOrdem] = useState("");
  const [ativo, setAtivo] = useState(true);
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setNome(baia?.nome ?? "Baia");
    setQtd("1");
    setCap(numStr(baia?.capacidade_cab));
    setArea(numStr(baia?.area_m2));
    setLote(baia?.lot_id ?? "");
    setEntrada(baia?.entrada_data ?? hoje());
    setResp(baia?.responsavel_id ?? "");
    setOrdem(String(baia?.ordem ?? proximaOrdem));
    setAtivo(baia?.ativo ?? true);
    setObs(baia?.observacao ?? "");
  }, [open, baia, proximaOrdem]);

  const n = baia ? 1 : Math.max(1, Math.min(60, Math.trunc(parseNum(qtd) ?? 1)));

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!nome.trim()) throw new Error("Dê um nome à baia.");
    const comum = {
      capacidade_cab: parseNum(cap) ? Math.trunc(parseNum(cap)!) : null,
      area_m2: parseNum(area),
      responsavel_id: resp || null,
      ativo,
      observacao: obs.trim() || null,
    };
    if (baia) {
      await run(supabase.from("feedlot_pens").update({
        ...comum,
        nome: nome.trim(),
        lot_id: lote || null,
        // Data de entrada só vale com lote; trocar de lote recomeça a contagem.
        entrada_data: lote ? (lote === baia.lot_id ? entrada : entrada || hoje()) : null,
        ordem: Math.trunc(parseNum(ordem) ?? baia.ordem),
      }).eq("id", baia.id));
      return;
    }
    const base = Math.trunc(parseNum(ordem) ?? proximaOrdem);
    const linhas = Array.from({ length: n }, (_, i) => ({
      ...comum,
      farm_id: farmId,
      nome: n > 1 ? `${nome.trim()} ${i + 1}` : nome.trim(),
      lot_id: n === 1 && lote ? lote : null,
      entrada_data: n === 1 && lote ? entrada : null,
      ordem: base + i,
    }));
    await run(supabase.from("feedlot_pens").insert(linhas));
  }, onClose);

  const excluir = useFarmMutation(async () => {
    await run(supabase.from("feedlot_pens").delete().eq("id", baia!.id).select("id").single());
  }, onClose);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={baia ? `Editar ${baia.nome}` : "Nova baia"}
      footer={
        <>
          {baia && gestor && (
            <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar esta baia? Os escores e a programação dela somem; os tratos lançados continuam no lote.") && excluir.mutate(undefined, { onError: setErr })}>
              Apagar
            </button>
          )}
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>
            {n > 1 ? `Criar ${n} baias` : "Salvar baia"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Grid>
          <Field label={!baia && n > 1 ? "Nome (vira Baia 1, Baia 2...)" : "Nome"}><input className="input" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={36} /></Field>
          {!baia ? (
            <Field label="Quantas baias criar" hint="Para criar várias de uma vez, numeradas."><NumInput value={qtd} onChange={setQtd} /></Field>
          ) : (
            <Field label="Ordem no mapa"><NumInput value={ordem} onChange={setOrdem} /></Field>
          )}
          <Field label="Capacidade"><NumInput value={cap} onChange={setCap} suffix="cabeças" /></Field>
          <Field label="Área"><NumInput value={area} onChange={setArea} suffix="m²" /></Field>
        </Grid>
        {n === 1 && (
          <Grid>
            <Field label="Lote na baia" hint="O lote passa a ser de confinamento. Um lote fica em uma baia só."><LotSelect value={lote} onChange={setLote} vazio="Baia vazia" /></Field>
            {lote ? (
              <Field label="Entrada na baia" hint="Dia 0 do confinamento; conta os dias de cocho e a fase.">
                <input type="date" className="input" value={entrada} max={hoje()} onChange={(e) => setEntrada(e.target.value)} />
              </Field>
            ) : <div />}
          </Grid>
        )}
        <Field label="Tratador responsável" hint="Recebe as tarefas de trato desta baia."><MembroSelect value={resp} onChange={setResp} /></Field>
        <Field label="Observações"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        {baia && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} className="h-4 w-4 accent-[#1d2b15]" /> Baia em uso
          </label>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Lançar um trato da baia (baixa o estoque pela receita da dieta)
// ---------------------------------------------------------------------------
export function TratoBaiaModal({
  open,
  onClose,
  baia,
  loteNome,
  data,
  tratoNum,
  kgSugerido,
  dietId,
  cabecas,
  existente,
}: {
  open: boolean;
  onClose: () => void;
  baia: Baia;
  loteNome: string;
  data: string;
  tratoNum: number;
  kgSugerido: number | null;
  dietId: string | null;
  cabecas: number;
  existente: TratoBaia | null;
}) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const [kg, setKg] = useState("");
  const [dieta, setDieta] = useState("");
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setKg(existente ? numStr(Number(existente.quantidade_kg)) : kgSugerido ? numStr(kgSugerido) : "");
    setDieta(existente?.diet_id ?? dietId ?? "");
    setObs(existente?.observacao ?? "");
  }, [open, existente, kgSugerido, dietId]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!baia.lot_id) throw new Error("A baia está vazia.");
    if (!dieta) throw new Error("Escolha a dieta.");
    const q = parseNum(kg);
    if (!q || q <= 0) throw new Error("Informe quantos kg foram fornecidos.");
    const campos = { quantidade_kg: q, diet_id: dieta, observacao: obs.trim() || null };
    if (existente) await run(supabase.from("feedings").update(campos).eq("id", existente.id));
    else
      await run(supabase.from("feedings").insert({
        ...campos,
        farm_id: farmId,
        lot_id: baia.lot_id,
        data,
        n_animais: cabecas > 0 ? cabecas : null,
        pen_id: baia.id,
        trato_num: tratoNum,
      }));
  }, onClose);

  const apagar = useFarmMutation(async () => {
    await run(supabase.from("feedings").delete().eq("id", existente!.id).select("id").single());
  }, onClose);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${tratoNum}º trato · ${baia.nome}`}
      footer={
        <>
          {existente && gestor && <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar este trato? O estoque volta.") && apagar.mutate(undefined, { onError: setErr })}>Apagar</button>}
          <button className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>{existente ? "Salvar" : "Lançar trato"}</button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-stone-600">{loteNome} · {fmtNum(cabecas, 0)} cabeças</p>
        {existente && <QuemFez row={existente} className="text-sm" />}
        <Grid>
          <Field label="Dieta"><DietSelect value={dieta} onChange={setDieta} vazio="Escolha a dieta" rapido={false} /></Field>
          <Field label="Fornecido" hint={kgSugerido ? `Programado para este trato: ${fmtKg(kgSugerido, 0)}` : undefined}><NumInput value={kg} onChange={setKg} suffix="kg" /></Field>
        </Grid>
        <Field label="Observações"><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Atraso, chuva, troca de vagão..." /></Field>
        <p className="text-xs text-stone-500">Os ingredientes da dieta saem do estoque na proporção da receita. Se faltar ingrediente, o trato não é lançado.</p>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
