import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { hoje } from "@/lib/format";
import { usePode } from "@/farm/FarmProvider";
import { ErrorNote, Loading, PageHeader, Tabs } from "@/components/ui";
import { useConfinamento, useResultados } from "./contexto";
import type { Baia } from "./dados";
import { MapaBaias } from "./MapaBaias";
import { TratoDiario } from "./TratoDiario";
import { Resultados } from "./Resultados";
import { ConfiguracoesConf } from "./Configuracoes";
import { BaiaModal } from "./modais";

type Aba = "baias" | "trato" | "resultados" | "config";
const ABAS: Array<{ id: Aba; label: string }> = [
  { id: "baias", label: "Baias" },
  { id: "trato", label: "Trato diário" },
  { id: "resultados", label: "Resultados" },
  { id: "config", label: "Configurações" },
];

export function ConfinamentoPage() {
  const [params, setParams] = useSearchParams();
  const aba = (ABAS.some((a) => a.id === params.get("aba")) ? params.get("aba") : "baias") as Aba;
  const setAba = (a: Aba) => setParams((p) => { p.set("aba", a); return p; }, { replace: true });
  const [ref, setRef] = useState(hoje());
  const c = useConfinamento(ref);
  const r = useResultados(c);
  const [modal, setModal] = useState<Baia | "nova" | null>(null);
  const editar = usePode().editar("confinamento");

  const peso = (b: Baia) => r.resultados.get(b.id)?.pesoAtual ?? (b.lot_id ? c.lotMap.get(b.lot_id)?.peso_medio_kg ?? null : null);
  const proximaOrdem = (c.baias.data ?? []).reduce((m, b) => Math.max(m, b.ordem + 1), 1);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Confinamento"
        description="Baias, leitura de cocho, trato do dia e o que programar para amanhã. O trato lançado baixa o estoque dos ingredientes."
        actions={editar ? <button className="btn-primary" onClick={() => setModal("nova")}><Plus className="h-4 w-4" /> Nova baia</button> : undefined}
      />
      <Tabs value={aba} onChange={setAba} tabs={ABAS} />
      <ErrorNote error={aba !== "trato" ? c.erro : null} />
      {c.carregando ? (
        <Loading />
      ) : aba === "baias" ? (
        <MapaBaias c={c} peso={peso} editar={editar} onNova={() => setModal("nova")} onEditar={(b) => editar && setModal(b)} />
      ) : aba === "trato" ? (
        <TratoDiario c={c} setRef={setRef} />
      ) : aba === "resultados" ? (
        <Resultados c={c} resultados={r.resultados} carregando={r.carregando} erro={r.erro} />
      ) : (
        <ConfiguracoesConf config={c.cfg.config} salvo={c.cfg.salvo} />
      )}
      <BaiaModal open={modal !== null} onClose={() => setModal(null)} baia={modal === "nova" ? null : modal} proximaOrdem={proximaOrdem} />
    </div>
  );
}
