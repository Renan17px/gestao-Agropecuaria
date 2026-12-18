import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, Download, LogOut, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { byId, useFarmQuery, useLots, usePaddocks, usePartners, type Movement } from "@/lib/db";
import { addDays, fmtBRL, fmtData, fmtKg, hoje } from "@/lib/format";
import { MOV_LABEL, causaLabel, type TipoMov } from "@/lib/pecuaria";
import { baixarCsv } from "@/lib/csv";
import { Badge, EmptyState, ErrorNote, Loading, PageHeader, Panel, Stat, Table } from "@/components/ui";
import { EntradaAnimaisModal, SaidaModal } from "@/forms/rebanho";
import { buscarTudo } from "@/lib/buscarTudo";
import { QuemFez } from "@/components/QuemFez";

const PERIODOS = [
  { dias: 30, label: "Últimos 30 dias" },
  { dias: 90, label: "Últimos 90 dias" },
  { dias: 365, label: "Últimos 12 meses" },
  { dias: 3650, label: "Tudo" },
];

const TONE: Record<TipoMov, "pasto" | "ouro" | "perigo" | "neutro" | "escuro"> = {
  compra: "pasto",
  nascimento: "pasto",
  venda: "ouro",
  morte: "perigo",
  perda: "perigo",
  troca_lote: "neutro",
  troca_piquete: "neutro",
  ajuste: "neutro",
  transferencia_saida: "escuro",
  transferencia_entrada: "escuro",
};

export function Movimentacoes() {
  const lots = useLots(false);
  const paddocks = usePaddocks();
  const partners = usePartners();
  const [dias, setDias] = useState(90);
  const [tipo, setTipo] = useState<"" | TipoMov>("");
  const [modal, setModal] = useState<null | "entrada" | "saida">(null);

  const q = useFarmQuery<Array<Movement & { animals: { brinco: string } | null }>>("movements", (f) =>
    buscarTudo("Movimentações", () => supabase
      .from("movements")
      .select("*, animals(brinco)")
      .eq("farm_id", f)
      .gte("data", addDays(hoje(), -dias))
      .order("data", { ascending: false })
      .order("created_at", { ascending: false })
      , { teto: 5000 }),
  [dias]);

  const rows = useMemo(() => (q.data ?? []).filter((m) => !tipo || m.tipo === tipo), [q.data, tipo]);
  const resumo = useMemo(() => {
    const soma = (t: TipoMov[]) => (q.data ?? []).filter((m) => t.includes(m.tipo)).reduce((s, m) => s + m.quantidade, 0);
    return { entradas: soma(["compra"]), nascimentos: soma(["nascimento"]), vendas: soma(["venda"]), mortes: soma(["morte", "perda"]), transfEntrada: soma(["transferencia_entrada"]), transfSaida: soma(["transferencia_saida"]) };
  }, [q.data]);

  const lotMap = byId(lots.data);
  const padMap = byId(paddocks.data);
  const parMap = byId(partners.data);

  const detalhe = (m: Movement) => {
    if (m.tipo === "troca_piquete")
      return `${m.paddock_origem_id ? padMap.get(m.paddock_origem_id)?.nome ?? "?" : "sem Pasto"} → ${m.paddock_destino_id ? padMap.get(m.paddock_destino_id)?.nome ?? "?" : "sem Pasto"}`;
    if (m.tipo === "troca_lote")
      return `${m.lot_origem_id ? lotMap.get(m.lot_origem_id)?.nome ?? "?" : "sem lote"} → ${m.lot_id ? lotMap.get(m.lot_id)?.nome ?? "?" : "sem lote"}`;
    return [m.partner_id && parMap.get(m.partner_id)?.nome, (m.tipo === "morte" || m.tipo === "perda") && m.causa && causaLabel(m.tipo, m.causa), m.motivo].filter(Boolean).join(" · ") || "";
  };
  const loteDe = (m: Movement) => {
    const id = m.lot_id ?? m.lot_origem_id;
    return id ? lotMap.get(id)?.nome : null;
  };

  function exportar() {
    baixarCsv("movimentacoes", ["Data", "Tipo", "Animal", "Lote", "Cabeças", "Peso total (kg)", "Valor (R$)", "Detalhe"], rows.map((m) => [fmtData(m.data), MOV_LABEL[m.tipo], m.animals?.brinco ?? "", loteDe(m) ?? "", m.quantidade, m.peso_total_kg, m.valor_total, detalhe(m)]));
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Movimentações"
        description="Tudo que entrou, saiu ou mudou de lugar no rebanho. Trocas de lote e de Pasto são registradas sozinhas."
        actions={
          <>
            <button className="btn-secondary livre" onClick={exportar} disabled={!rows.length}><Download className="h-4 w-4" /> Exportar</button>
            <button className="btn-secondary" onClick={() => setModal("saida")}><LogOut className="h-4 w-4" /> Saída sem brinco</button>
            <button className="btn-primary" onClick={() => setModal("entrada")}><Plus className="h-4 w-4" /> Entrada</button>
          </>
        }
      />

      <Panel className="mb-5">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          <Stat label="Compras" value={resumo.entradas.toLocaleString("pt-BR")} sub="cabeças no período" tone="pasto" />
          <Stat label="Nascimentos" value={resumo.nascimentos.toLocaleString("pt-BR")} sub="cabeças no período" tone="pasto" />
          <Stat label="Vendas" value={resumo.vendas.toLocaleString("pt-BR")} sub="cabeças no período" tone="ouro" />
          <Stat label="Mortes e perdas" value={resumo.mortes.toLocaleString("pt-BR")} sub="cabeças no período" tone={resumo.mortes > 0 ? "perigo" : undefined} />
        </div>
        {(resumo.transfEntrada > 0 || resumo.transfSaida > 0) && (
          <p className="mt-4 border-t border-stone-100 pt-3 text-sm text-stone-600">
            Transferências entre fazendas no período: {resumo.transfEntrada.toLocaleString("pt-BR")} {resumo.transfEntrada === 1 ? "cabeça chegou" : "cabeças chegaram"} e {resumo.transfSaida.toLocaleString("pt-BR")} {resumo.transfSaida === 1 ? "saiu" : "saíram"}.
          </p>
        )}
      </Panel>

      <div className="mb-4 flex flex-wrap gap-2">
        <select className="input w-auto" value={dias} onChange={(e) => setDias(Number(e.target.value))} aria-label="Período">
          {PERIODOS.map((p) => <option key={p.dias} value={p.dias}>{p.label}</option>)}
        </select>
        <select className="input w-auto" value={tipo} onChange={(e) => setTipo(e.target.value as TipoMov | "")} aria-label="Tipo">
          <option value="">Todos os tipos</option>
          {Object.entries(MOV_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <p className="ml-auto self-center text-xs text-stone-500">Venda de animais com brinco: selecione em <Link to="/animais" className="underline">Animais</Link>. Morte ou perda: <Link to="/perdas-e-mortes" className="underline">Perdas e mortes</Link>.</p>
      </div>

      <ErrorNote error={q.error} />
      <Panel flush>
        {q.isLoading ? (
          <Loading />
        ) : (
          <Table
            head={<tr><th>Data</th><th>Tipo</th><th>Animal ou lote</th><th className="num">Cabeças</th><th className="num hidden sm:table-cell">Peso</th><th className="num hidden sm:table-cell">Valor</th><th className="hidden md:table-cell">Detalhe</th></tr>}
            empty={rows.length === 0 && <EmptyState icon={<ArrowLeftRight className="h-8 w-8" />} title="Nenhuma movimentação no período" />}
          >
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="whitespace-nowrap">{fmtData(m.data)}<QuemFez row={m} /></td>
                <td><Badge tone={TONE[m.tipo]}>{MOV_LABEL[m.tipo]}</Badge></td>
                <td>
                  {m.animal_id ? (
                    <Link to={`/animais/${m.animal_id}`} className="numero-sm underline decoration-stone-300 underline-offset-2 hover:decoration-stone-700">{m.animals?.brinco ?? "animal"}</Link>
                  ) : null}
                  {m.animal_id && loteDe(m) ? <span className="text-stone-500"> · </span> : null}
                  {loteDe(m) && <span className="text-stone-600">{loteDe(m)}</span>}
                </td>
                <td className="num">{m.quantidade}</td>
                <td className="num hidden sm:table-cell">{fmtKg(m.peso_total_kg, 0)}</td>
                <td className="num hidden sm:table-cell">{fmtBRL(m.valor_total)}</td>
                <td className="hidden text-stone-600 md:table-cell">{detalhe(m)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <EntradaAnimaisModal open={modal === "entrada"} onClose={() => setModal(null)} />
      <SaidaModal open={modal === "saida"} onClose={() => setModal(null)} />
    </div>
  );
}
