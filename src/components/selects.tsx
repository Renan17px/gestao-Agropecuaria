import type { SelectHTMLAttributes } from "react";
import { useLots, usePaddocks, usePartners, useStockItems } from "@/lib/db";
import { PARCEIRO_LABEL, type TipoParceiro } from "@/lib/pecuaria";

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value"> & {
  value: string;
  onChange: (v: string) => void;
  vazio?: string;
};

export function LotSelect({ value, onChange, vazio = "Sem lote", ...rest }: Props) {
  const lots = useLots();
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">{vazio}</option>
      {lots.data?.map((l) => (
        <option key={l.id} value={l.id}>{l.nome}</option>
      ))}
    </select>
  );
}

export function PaddockSelect({ value, onChange, vazio = "Sem piquete", ...rest }: Props) {
  const p = usePaddocks();
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">{vazio}</option>
      {p.data?.filter((x) => x.status !== "inativo" || x.id === value).map((x) => (
        <option key={x.id} value={x.id}>
          {x.nome}{x.area_ha ? ` (${x.area_ha.toLocaleString("pt-BR")} ha)` : ""}
        </option>
      ))}
    </select>
  );
}

export function PartnerSelect({ value, onChange, vazio = "Nenhum", tipos, ...rest }: Props & { tipos?: TipoParceiro[] }) {
  const p = usePartners();
  const rows = (p.data ?? []).filter((x) => (x.ativo || x.id === value) && (!tipos || tipos.includes(x.tipo) || x.id === value));
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">{vazio}</option>
      {rows.map((x) => (
        <option key={x.id} value={x.id}>{x.nome} · {PARCEIRO_LABEL[x.tipo]}</option>
      ))}
    </select>
  );
}

export function StockItemSelect({ value, onChange, vazio = "Escolha um item", filtro, ...rest }: Props & { filtro?: (i: { categoria: string; unidade: string }) => boolean }) {
  const p = useStockItems();
  const rows = (p.data ?? []).filter((x) => (x.ativo || x.id === value) && (!filtro || filtro(x)));
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">{vazio}</option>
      {rows.map((x) => (
        <option key={x.id} value={x.id}>{x.nome} ({x.unidade})</option>
      ))}
    </select>
  );
}

/** Número em pt-BR, aceita vírgula. */
export function NumInput({
  value,
  onChange,
  suffix,
  ...rest
}: { value: string; onChange: (v: string) => void; suffix?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <div className="relative">
      <input
        inputMode="decimal"
        className={`input ${suffix ? "pr-12" : ""}`}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,-]/g, ""))}
        {...rest}
      />
      {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-stone-500">{suffix}</span>}
    </div>
  );
}
