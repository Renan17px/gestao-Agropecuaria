// Campos que só aceitam número, cada um no formato do que guarda.
import { useEffect, useState } from "react";

const fmt = (v: number, casas: number) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(v);

interface Base {
  id?: string;
  value: number | null;
  onChange: (n: number | null) => void;
  placeholder?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

function Moldura({ prefixo, sufixo, children }: { prefixo?: string; sufixo?: string; children: React.ReactNode }) {
  return (
    <div className="relative">
      {prefixo && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-stone-500" aria-hidden>{prefixo}</span>}
      {children}
      {sufixo && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-stone-500" aria-hidden>{sufixo}</span>}
    </div>
  );
}

/** Dinheiro: só dígitos; os centavos entram pela direita (1260000 vira 12.600,00). */
export function Dinheiro({ value, onChange, placeholder, ...rest }: Base) {
  return (
    <Moldura prefixo="R$">
      <input
        {...rest}
        className="input pl-10 tabular-nums"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder ?? "0,00"}
        value={value ? fmt(value, 2) : ""}
        onChange={(e) => {
          const d = e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 13);
          onChange(d ? Number(d) / 100 : null);
        }}
      />
    </Moldura>
  );
}

const paraTexto = (v: number | null) => (v == null ? "" : String(v).replace(".", ","));

/** Número com vírgula (peso, litros, %): só dígitos e uma vírgula, até `casas` decimais. */
export function Decimal({ value, onChange, casas = 2, sufixo, ...rest }: Base & { casas?: number; sufixo?: string }) {
  const [texto, setTexto] = useState(() => paraTexto(value));
  useEffect(() => {
    const atual = texto && texto !== "," ? Number(texto.replace(",", ".")) : null;
    if (atual !== value) setTexto(paraTexto(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Moldura sufixo={sufixo}>
      <input
        {...rest}
        className={`input tabular-nums ${sufixo ? "pr-10" : ""}`}
        inputMode="decimal"
        autoComplete="off"
        value={texto}
        onChange={(e) => {
          let s = e.target.value.replace(/\./g, ",").replace(/[^\d,]/g, "");
          const i = s.indexOf(",");
          if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/,/g, "").slice(0, casas);
          setTexto(s);
          onChange(s && s !== "," ? Number(s.replace(",", ".")) : null);
        }}
      />
    </Moldura>
  );
}

/** Inteiro (KM, ano): só dígitos. */
export function Inteiro({ value, onChange, sufixo, milhar = true, max = 9, ...rest }: Base & { sufixo?: string; milhar?: boolean; max?: number }) {
  return (
    <Moldura sufixo={sufixo}>
      <input
        {...rest}
        className={`input tabular-nums ${sufixo ? "pr-10" : ""}`}
        inputMode="numeric"
        autoComplete="off"
        value={value == null ? "" : milhar ? fmt(value, 0) : String(value)}
        onChange={(e) => {
          const d = e.target.value.replace(/\D/g, "").slice(0, max);
          onChange(d ? Number(d) : null);
        }}
      />
    </Moldura>
  );
}

/** Só dígitos com máscara (CPF, telefone, CNH). Guarda só os dígitos. */
export function Mascara({ id, value, onChange, mascara, placeholder }: { id?: string; value: string; onChange: (s: string) => void; mascara: string; placeholder?: string }) {
  const max = (mascara.match(/9/g) || []).length;
  let out = "";
  let i = 0;
  for (const ch of mascara) {
    if (i >= value.length) break;
    out += ch === "9" ? value[i++] : ch;
  }
  return (
    <input
      id={id}
      className="input tabular-nums"
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder ?? mascara.replace(/9/g, "0")}
      value={out}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, max))}
    />
  );
}

export const fmtCpf = (s: string) => s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
export const fmtTel = (s: string) => (s.length === 11 ? s.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3") : s.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3"));
