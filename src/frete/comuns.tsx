import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useUltimoFrete } from "./dados";
import { Badge } from "@/components/ui";
import { STATUS_LABEL, type StatusFrete } from "./tipos";

/** A sobra (ou falta) numa placa de rodovia: o número que o dono procura primeiro. */
export function Placa({ rotulo, valor, sub, falta }: { rotulo: string; valor: string; sub?: string; falta?: boolean }) {
  return (
    <div className={`w-full shrink-0 rounded-2xl p-1.5 text-white sm:w-auto sm:min-w-[18rem] ${falta ? "bg-barro" : "bg-campo-700"}`}>
      <div className="rounded-xl border-[3px] border-white px-6 py-4">
        <div className="text-sm font-medium">{rotulo}</div>
        <div className="numero mt-1 text-[2.6rem] whitespace-nowrap">{valor}</div>
        {sub && <div className="mt-1 text-sm text-white/85">{sub}</div>}
      </div>
    </div>
  );
}

export function EtiquetaStatus({ status }: { status: StatusFrete }) {
  return <Badge tone={status === "pago" ? "pasto" : status === "finalizado" ? "ouro" : "neutro"}>{STATUS_LABEL[status]}</Badge>;
}

/** "2026-09" -> primeiro e último dia do mês. */
export function limitesMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(a, m, 0).getDate();
  return { de: `${mes}-01`, ate: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

export function mesAtual() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function somaMes(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function SeletorMes({ mes, onChange }: { mes: string; onChange: (m: string) => void }) {
  return (
    <div className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white">
      <button type="button" className="p-2 hover:bg-stone-50" onClick={() => onChange(somaMes(mes, -1))} aria-label="Mês anterior"><ChevronLeft className="h-4 w-4" /></button>
      <span className="min-w-[9.5rem] text-center text-sm font-medium">{nomeMes(mes)}</span>
      <button type="button" className="p-2 hover:bg-stone-50" onClick={() => onChange(somaMes(mes, 1))} aria-label="Próximo mês"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}

const nf2fixo = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Sempre com duas casas (1.512,00), como na planilha. */
export const fmt2 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : nf2fixo.format(v));

const CHAVE_MES = "transportes-mes";
/** Lembra o mês olhado por último (ex.: o mês do frete recém-salvo). */
export function lembrarMes(mes: string) {
  try { sessionStorage.setItem(CHAVE_MES, mes); } catch { /* sem storage */ }
}
/** Mês das telas de resumo, fretes e gastos: vem do endereço (?mes=), senão do último usado, senão o atual. */
export function useMes(): [string, (m: string) => void] {
  const [params, setParams] = useSearchParams();
  let salvo: string | null = null;
  try { salvo = sessionStorage.getItem(CHAVE_MES); } catch { /* sem storage */ }
  const daUrl = params.get("mes");
  const mes = daUrl && /^\d{4}-\d{2}$/.test(daUrl) ? daUrl : salvo && /^\d{4}-\d{2}$/.test(salvo) ? salvo : mesAtual();
  const setMes = useCallback((m: string) => {
    lembrarMes(m);
    setParams((p) => { const n = new URLSearchParams(p); n.set("mes", m); return n; }, { replace: true });
  }, [setParams]);
  return [mes, setMes];
}

export const nomeMes = (mes: string) => {
  const n = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return n.charAt(0).toUpperCase() + n.slice(1);
};

/** Quando o mês escolhido está vazio, mostra onde está o último frete lançado. */
export function AvisoOutroMes({ mes, onIr }: { mes: string; onIr: (m: string) => void }) {
  const ultimo = useUltimoFrete();
  const m = ultimo.data?.slice(0, 7);
  if (!m || m === mes) return null;
  return (
    <span className="mt-3 block text-sm text-stone-700">
      O último frete lançado é de {nomeMes(m).toLowerCase()}.{" "}
      <button type="button" className="font-semibold text-capim-escuro underline" onClick={() => onIr(m)}>Ver {nomeMes(m).toLowerCase()}</button>
    </span>
  );
}
