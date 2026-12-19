import { useEffect, useRef, useState, type SelectHTMLAttributes } from "react";
import { Check, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useFarm } from "@/farm/FarmProvider";
import { supabase } from "@/lib/supabase";
import { errorMessage } from "@/lib/errors";
import { hoje } from "@/lib/format";
import { useDiets, useLots, usePaddocks, usePartners, useStockItems } from "@/lib/db";
import { CAUSAS_MORTE, CAUSAS_PERDA, PARCEIRO_LABEL, type TipoBaixa, type TipoParceiro } from "@/lib/pecuaria";

const NOVO = "__novo__";

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value"> & {
  value: string;
  onChange: (v: string) => void;
  vazio?: string;
};

/**
 * Troca o select por um campo de nome para cadastrar na hora, sem sair do formulário.
 * Enter cria, Esc volta para a lista.
 */
function CadastroRapido({
  placeholder,
  criar,
  duplicado,
  onCriado,
  onCancelar,
}: {
  placeholder: string;
  criar: (nome: string, farmId: string) => PromiseLike<{ data: { id: string } | null; error: unknown }>;
  duplicado: string;
  onCriado: (id: string) => void;
  onCancelar: () => void;
}) {
  const { current } = useFarm();
  const qc = useQueryClient();
  const [nome, setNome] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => campo.current?.focus(), []);

  async function salvar() {
    const n = nome.trim();
    if (!n) return setErro("Digite o nome.");
    if (!current) return;
    setSalvando(true);
    setErro(null);
    const { data, error } = await criar(n, current.id);
    setSalvando(false);
    if (error || !data) {
      const code = (error as { code?: string } | null)?.code;
      return setErro(code === "23505" ? duplicado : errorMessage(error));
    }
    await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "my-farms" });
    onCriado(data.id);
  }

  return (
    <div>
      <div className="flex gap-1.5">
        <input
          ref={campo}
          className="input min-w-0 flex-1 border-pasto"
          placeholder={placeholder}
          value={nome}
          maxLength={80}
          disabled={salvando}
          onChange={(e) => setNome(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); void salvar(); }
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancelar(); }
          }}
        />
        <button type="button" className="btn-primary btn-sm shrink-0 px-2.5" onClick={() => void salvar()} disabled={salvando} aria-label="Criar" title="Criar">
          <Check className="h-4 w-4" />
        </button>
        <button type="button" className="btn-secondary btn-sm shrink-0 px-2.5" onClick={onCancelar} disabled={salvando} aria-label="Cancelar" title="Cancelar">
          <X className="h-4 w-4" />
        </button>
      </div>
      {erro && <span className="mt-1 block text-xs text-red-700">{erro}</span>}
    </div>
  );
}

export function LotSelect({ value, onChange, vazio = "Sem lote", rapido = true, ...rest }: Props & { rapido?: boolean }) {
  const lots = useLots();
  const [novo, setNovo] = useState(false);
  if (novo)
    return (
      <CadastroRapido
        placeholder="Nome do novo lote"
        duplicado="Já existe um lote ativo com esse nome."
        criar={(nome, farmId) => supabase.from("lots").insert({ farm_id: farmId, nome, data_inicio: hoje() }).select("id").single()}
        onCriado={(id) => { setNovo(false); onChange(id); }}
        onCancelar={() => setNovo(false)}
      />
    );
  return (
    <select className="input" value={value} onChange={(e) => (e.target.value === NOVO ? setNovo(true) : onChange(e.target.value))} {...rest}>
      <option value="">{vazio}</option>
      {lots.data?.map((l) => (
        <option key={l.id} value={l.id}>{l.nome}</option>
      ))}
      {rapido && <option value={NOVO}>+ Novo lote…</option>}
    </select>
  );
}

export function PaddockSelect({ value, onChange, vazio = "Sem Pasto", ...rest }: Props) {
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

export function PartnerSelect({
  value,
  onChange,
  vazio = "Nenhum",
  tipos,
  tipoNovo,
  rapido = true,
  ...rest
}: Props & { tipos?: TipoParceiro[]; tipoNovo?: TipoParceiro; rapido?: boolean }) {
  const p = usePartners();
  const [novo, setNovo] = useState(false);
  const rows = (p.data ?? []).filter((x) => (x.ativo || x.id === value) && (!tipos || tipos.includes(x.tipo) || x.id === value));
  const tipo: TipoParceiro = tipoNovo ?? tipos?.[0] ?? "outro";
  if (novo)
    return (
      <CadastroRapido
        placeholder={`Nome (${PARCEIRO_LABEL[tipo].toLowerCase()})`}
        duplicado="Já existe um parceiro com esse nome."
        criar={(nome, farmId) => supabase.from("partners").insert({ farm_id: farmId, nome, tipo }).select("id").single()}
        onCriado={(id) => { setNovo(false); onChange(id); }}
        onCancelar={() => setNovo(false)}
      />
    );
  return (
    <select className="input" value={value} onChange={(e) => (e.target.value === NOVO ? setNovo(true) : onChange(e.target.value))} {...rest}>
      <option value="">{vazio}</option>
      {rows.map((x) => (
        <option key={x.id} value={x.id}>{x.nome} · {PARCEIRO_LABEL[x.tipo]}</option>
      ))}
      {rapido && <option value={NOVO}>+ Cadastrar novo…</option>}
    </select>
  );
}

export function DietSelect({ value, onChange, vazio = "Nenhuma", rapido = true, ...rest }: Props & { rapido?: boolean }) {
  const diets = useDiets();
  const [novo, setNovo] = useState(false);
  if (novo)
    return (
      <CadastroRapido
        placeholder="Nome da nova dieta"
        duplicado="Já existe uma dieta com esse nome."
        criar={(nome, farmId) => supabase.from("diets").insert({ farm_id: farmId, nome }).select("id").single()}
        onCriado={(id) => { setNovo(false); onChange(id); }}
        onCancelar={() => setNovo(false)}
      />
    );
  return (
    <select className="input" value={value} onChange={(e) => (e.target.value === NOVO ? setNovo(true) : onChange(e.target.value))} {...rest}>
      <option value="">{vazio}</option>
      {diets.data?.filter((d) => d.ativo || d.id === value).map((d) => (
        <option key={d.id} value={d.id}>{d.nome}</option>
      ))}
      {rapido && <option value={NOVO}>+ Nova dieta…</option>}
    </select>
  );
}

export function StockItemSelect({ value, onChange, vazio = "Escolha um item", filtro, ...rest }: Props & { filtro?: (i: { categoria: string; unidade: string; destino?: string }) => boolean }) {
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

/** Causa da baixa: a lista muda entre morte e perda. */
export function CausaSelect({ tipo, value, onChange, ...rest }: Omit<Props, "vazio"> & { tipo: TipoBaixa }) {
  const lista = tipo === "perda" ? CAUSAS_PERDA : CAUSAS_MORTE;
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">Escolha a causa</option>
      {Object.entries(lista).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}
