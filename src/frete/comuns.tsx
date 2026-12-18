import { ChevronLeft, ChevronRight } from "lucide-react";
import { NavLink } from "react-router-dom";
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

/** Navegação entre as telas do frete. */
export function AbasFrete() {
  const cls = ({ isActive }: { isActive: boolean }) =>
    `-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition ${isActive ? "border-ouro text-stone-900" : "border-transparent text-stone-500 hover:text-stone-800"}`;
  return (
    <nav aria-label="Frete" className="mb-5 flex gap-1 overflow-x-auto border-b border-stone-300/70">
      <NavLink to="/frete" end className={cls}>Resumo</NavLink>
      <NavLink to="/frete/fretes" className={cls}>Fretes</NavLink>
      <NavLink to="/frete/caminhoes" className={cls}>Caminhões</NavLink>
      <NavLink to="/frete/motoristas" className={cls}>Motoristas</NavLink>
      <NavLink to="/frete/gastos" className={cls}>Gastos do caminhão</NavLink>
    </nav>
  );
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
  const nome = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return (
    <div className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white">
      <button type="button" className="p-2 hover:bg-stone-50" onClick={() => onChange(somaMes(mes, -1))} aria-label="Mês anterior"><ChevronLeft className="h-4 w-4" /></button>
      <span className="min-w-[9.5rem] text-center text-sm font-medium">{nome.charAt(0).toUpperCase() + nome.slice(1)}</span>
      <button type="button" className="p-2 hover:bg-stone-50" onClick={() => onChange(somaMes(mes, 1))} aria-label="Próximo mês"><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}

const nf2fixo = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Sempre com duas casas (1.512,00), como na planilha. */
export const fmt2 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : nf2fixo.format(v));
