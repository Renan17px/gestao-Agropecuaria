import { AREAS, MODELOS, NIVEL_LABEL, permissoesEfetivas, type Area, type Nivel } from "@/lib/permissoes";
import type { FarmRole } from "@/lib/types";

const NIVEIS: Nivel[] = ["nenhum", "ver", "editar"];

/** Áreas que esta pessoa pode receber (notas fiscais só para gerente). */
function areasDoPapel(role: FarmRole) {
  return AREAS.filter((a) => !a.soGestor || role === "gerente");
}

/** Tabela "o que essa pessoa vê e mexe", área por área. */
export function PermissoesEditor({
  role,
  value,
  onChange,
  disabled,
}: {
  role: FarmRole;
  value: Record<Area, Nivel>;
  onChange: (v: Record<Area, Nivel>) => void;
  disabled?: boolean;
}) {
  const set = (area: Area, nivel: Nivel) => onChange({ ...value, [area]: nivel });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-stone-500">Começar de um modelo:</span>
        {MODELOS.map((m) => (
          <button
            key={m.id}
            type="button"
            className="rounded-full border border-stone-300 px-2.5 py-1 text-stone-700 hover:bg-stone-50 disabled:opacity-60"
            disabled={disabled}
            onClick={() => onChange({ ...m.permissoes, notas_fiscais: role === "gerente" ? m.permissoes.notas_fiscais : "nenhum" })}
          >
            {m.label}
          </button>
        ))}
      </div>

      <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
        {areasDoPapel(role).map((a) => {
          const niveis = a.id === "relatorios" ? NIVEIS.filter((n) => n !== "editar") : NIVEIS;
          const atual = a.id === "relatorios" && value[a.id] === "editar" ? "ver" : value[a.id];
          return (
            <li key={a.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{a.label}</p>
                <p className="text-xs text-stone-500">{a.descricao}</p>
              </div>
              <div role="radiogroup" aria-label={a.label} className="inline-flex shrink-0 rounded-lg border border-stone-300 p-0.5">
                {niveis.map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={atual === n}
                    disabled={disabled}
                    onClick={() => set(a.id, n)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition disabled:opacity-60 ${
                      atual === n
                        ? n === "nenhum"
                          ? "bg-stone-700 text-white"
                          : n === "ver"
                            ? "bg-ouro/90 text-black"
                            : "bg-pasto-fundo text-cal"
                        : "text-stone-600 hover:bg-stone-100"
                    }`}
                  >
                    {a.id === "relatorios" && n === "ver" ? "Vê" : NIVEL_LABEL[n]}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-stone-500">
        "Só vê" mostra a tela sem os botões de lançar e mudar. Apagar registros continua só com o dono e o gerente.
        {role === "vaqueiro" && " Notas fiscais e Configurações ficam só com o dono e o gerente."}
      </p>
    </div>
  );
}

/** Resumo de uma linha: "Vê e mexe: Rebanho, Manejo · Só vê: Estoque". */
export function resumoPermissoes(role: FarmRole, permissoes: Parameters<typeof permissoesEfetivas>[1]) {
  if (role === "dono") return "Vê e mexe em tudo";
  const ef = permissoesEfetivas(role, permissoes);
  const grupo = (n: Nivel) =>
    areasDoPapel(role)
      .filter((a) => ef[a.id] === n || (a.id === "relatorios" && n === "ver" && ef[a.id] === "editar"))
      .filter((a) => !(a.id === "relatorios" && n === "editar"))
      .map((a) => a.label);
  const partes = [
    ["Vê e mexe", grupo("editar")],
    ["Só vê", grupo("ver")],
    ["Não vê", grupo("nenhum")],
  ] as const;
  const todas = areasDoPapel(role).length;
  if (grupo("editar").length + (ef.relatorios !== "nenhum" ? 1 : 0) === todas) return "Vê e mexe em tudo";
  return partes
    .filter(([, l]) => l.length)
    .map(([t, l]) => `${t}: ${l.join(", ")}`)
    .join(" · ");
}
