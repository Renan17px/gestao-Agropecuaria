import { useMemo, useState } from "react";
import { Plus, Warehouse } from "lucide-react";
import { fmtInt, fmtKg, fmtNum } from "@/lib/format";
import { EmptyState, Stat } from "@/components/ui";
import { ajusteDoEscore } from "./calculos";
import type { Confinamento } from "./contexto";
import type { Baia } from "./dados";

type Modo = "escore" | "dieta" | "fase" | "tarefas" | "responsavel";
const MODOS: Array<{ id: Modo; label: string }> = [
  { id: "escore", label: "Escore" },
  { id: "dieta", label: "Dieta" },
  { id: "fase", label: "Fase" },
  { id: "tarefas", label: "Tarefas" },
  { id: "responsavel", label: "Tratador" },
];

// Cores próprias para categorias (dieta, fase, tratador): tons de campo, ouro e terra.
const CATEGORICAS = ["#3e7b4f", "#cda84a", "#8a5a3b", "#5f7f9a", "#9a6b8f", "#6f8f3a", "#b4503a", "#2f5d3a"];
const VAZIA = "#e7e5e4";

interface Pintura {
  cor: string;
  texto: string;
}

export function MapaBaias({ c, peso, editar, onNova, onEditar }: { c: Confinamento; peso: (b: Baia) => number | null; editar: boolean; onNova: () => void; onEditar: (b: Baia) => void }) {
  const [modo, setModo] = useState<Modo>("escore");

  const totalCab = c.ocupadas.reduce((s, b) => s + c.cabecas(b), 0);
  const pesoMedio = useMemo(() => {
    let soma = 0, n = 0;
    for (const b of c.ocupadas) {
      const p = peso(b);
      const cab = c.cabecas(b);
      if (p !== null && cab > 0) { soma += p * cab; n += cab; }
    }
    return n > 0 ? soma / n : null;
  }, [c, peso]);
  const lidos = c.ocupadas.filter((b) => c.diaDe(b.id, c.ref)?.escore != null).length;
  const abertasHoje = (c.tarefas.data ?? []).filter((t) => t.data_prevista === c.ref && t.status !== "feita").length;

  // Legendas das categorias
  const dietasUsadas = useMemo(() => {
    const ids: string[] = [];
    for (const b of c.ocupadas) {
      const d = c.diaDe(b.id, c.ref)?.diet_id ?? null;
      if (d && !ids.includes(d)) ids.push(d);
    }
    return ids;
  }, [c]);
  const tratadores = useMemo(() => {
    const ids: string[] = [];
    for (const b of c.ativas) if (b.responsavel_id && !ids.includes(b.responsavel_id)) ids.push(b.responsavel_id);
    return ids;
  }, [c.ativas]);

  function pintar(b: Baia): Pintura {
    if (!b.lot_id) return { cor: VAZIA, texto: "Vazia" };
    const hojeDia = c.diaDe(b.id, c.ref);
    switch (modo) {
      case "escore": {
        if (hojeDia?.escore == null) return { cor: "#d6d3d1", texto: "Sem leitura" };
        const aj = ajusteDoEscore(c.cfg.config.escala, hojeDia.escore) ?? 0;
        const nota = `Nota ${fmtNum(hojeDia.escore, 1)}`;
        if (aj > 0) return { cor: "#cda84a", texto: `${nota} · faltou` };
        if (aj < 0) return { cor: "#b4503a", texto: `${nota} · sobrou` };
        return { cor: "#3e7b4f", texto: `${nota} · no ponto` };
      }
      case "dieta": {
        const d = hojeDia?.diet_id ?? null;
        if (!d) return { cor: "#d6d3d1", texto: "Sem programação" };
        return { cor: CATEGORICAS[dietasUsadas.indexOf(d) % CATEGORICAS.length], texto: c.dietMap.get(d)?.nome ?? "Dieta" };
      }
      case "fase": {
        const f = c.fase(b);
        if (!f) return { cor: "#d6d3d1", texto: "Sem data de entrada" };
        return { cor: CATEGORICAS[f.indice % CATEGORICAS.length], texto: f.fase.nome };
      }
      case "tarefas": {
        const ts = (c.tarefas.data ?? []).filter((t) => t.pen_id === b.id && t.data_prevista === c.ref);
        if (!ts.length) return { cor: "#d6d3d1", texto: "Sem tarefas hoje" };
        const abertas = ts.filter((t) => t.status !== "feita").length;
        return abertas ? { cor: "#cda84a", texto: `${abertas} de ${ts.length} abertas` } : { cor: "#3e7b4f", texto: "Tudo feito" };
      }
      case "responsavel": {
        if (!b.responsavel_id) return { cor: "#d6d3d1", texto: "Sem tratador" };
        return { cor: CATEGORICAS[tratadores.indexOf(b.responsavel_id) % CATEGORICAS.length], texto: c.nomes.get(b.responsavel_id) ?? "Membro" };
      }
    }
  }

  const legenda: Array<{ cor: string; texto: string }> =
    modo === "escore"
      ? [{ cor: "#cda84a", texto: "Cocho limpo: faltou comida" }, { cor: "#3e7b4f", texto: "No ponto" }, { cor: "#b4503a", texto: "Sobrou no cocho" }, { cor: "#d6d3d1", texto: "Sem leitura hoje" }]
      : modo === "dieta"
        ? dietasUsadas.map((d, i) => ({ cor: CATEGORICAS[i % CATEGORICAS.length], texto: c.dietMap.get(d)?.nome ?? "Dieta" }))
        : modo === "fase"
          ? c.cfg.config.fases.map((f, i) => ({ cor: CATEGORICAS[i % CATEGORICAS.length], texto: `${f.nome} (${f.ate === null ? `dia ${f.de} em diante` : `dias ${f.de} a ${f.ate}`})` }))
          : modo === "tarefas"
            ? [{ cor: "#3e7b4f", texto: "Tudo feito" }, { cor: "#cda84a", texto: "Com tarefa aberta" }, { cor: "#d6d3d1", texto: "Sem tarefas hoje" }]
            : tratadores.map((t, i) => ({ cor: CATEGORICAS[i % CATEGORICAS.length], texto: c.nomes.get(t) ?? "Membro" }));

  return (
    <div className="space-y-5">
      <div className="painel grid grid-cols-2 gap-x-6 gap-y-5 p-5 md:grid-cols-5">
        <Stat label="Animais confinados" value={fmtInt(totalCab)} />
        <Stat label="Baias ocupadas" value={`${c.ocupadas.length}/${c.ativas.length}`} />
        <Stat label="Peso médio projetado" value={pesoMedio !== null ? fmtKg(pesoMedio, 0) : "—"} sub="pela última pesagem e o ganho diário" />
        <Stat label="Escores lidos hoje" value={`${lidos}/${c.ocupadas.length}`} tone={c.ocupadas.length && lidos < c.ocupadas.length ? "ouro" : undefined} />
        <Stat label="Tarefas abertas hoje" value={fmtInt(abertasHoje)} tone={abertasHoje ? "ouro" : undefined} />
      </div>

      {c.ativas.length === 0 ? (
        <div className="painel">
          <EmptyState
            icon={<Warehouse className="h-9 w-9" />}
            title="Nenhuma baia cadastrada"
            text="Cadastre as baias do confinamento (dá para criar várias de uma vez) e coloque um lote em cada uma."
            action={editar ? <button className="btn-primary" onClick={onNova}><Plus className="h-4 w-4" /> Cadastrar baias</button> : undefined}
          />
        </div>
      ) : (
        <section className="painel p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex max-w-full flex-wrap rounded-lg bg-stone-100 p-0.5" role="group" aria-label="Colorir baias por">
              {MODOS.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setModo(m.id)}
                  aria-pressed={modo === m.id}
                  className={`rounded-md px-3 py-1.5 text-sm ${modo === m.id ? "bg-white font-medium text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900"}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {editar && <p className="text-xs text-stone-500">Toque numa baia para editar ou trocar o lote.</p>}
          </div>

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {c.ativas.map((b) => {
              const p = pintar(b);
              const cab = c.cabecas(b);
              const ocup = b.capacidade_cab ? Math.min(1, cab / b.capacidade_cab) : null;
              const dia = c.dia(b);
              return (
                <li key={b.id}>
                  <button
                    onClick={() => onEditar(b)}
                    className={`group relative block w-full overflow-hidden rounded-lg border text-left transition hover:shadow-md ${b.lot_id ? "border-stone-200 bg-white" : "border-dashed border-stone-300 bg-stone-50"}`}
                  >
                    <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: p.cor }} aria-hidden="true" />
                    <div className="py-3 pl-4 pr-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold">{b.nome}</span>
                        {dia !== null && <span className="numero-sm shrink-0 text-xs text-stone-500">dia {dia}</span>}
                      </div>
                      <p className="mt-0.5 truncate text-sm text-stone-600">{b.lot_id ? c.lotMap.get(b.lot_id)?.nome ?? "Lote" : "Sem lote"}</p>
                      <div className="mt-2 flex items-center gap-2 text-xs text-stone-500">
                        <span className="numero-sm text-stone-800">{fmtInt(cab)}</span>
                        <span>{b.capacidade_cab ? `de ${fmtInt(b.capacidade_cab)} cab` : "cab"}</span>
                      </div>
                      {ocup !== null && (
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-stone-100">
                          <div className="h-full rounded-full bg-stone-400" style={{ width: `${ocup * 100}%` }} />
                        </div>
                      )}
                      <p className="mt-2 flex items-center gap-1.5 truncate text-xs font-medium" style={{ color: p.cor === VAZIA || p.cor === "#d6d3d1" ? "#78716c" : p.cor }}>
                        <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: p.cor }} aria-hidden="true" />
                        {p.texto}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {legenda.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-stone-100 pt-3 text-xs text-stone-600">
              {legenda.map((l) => (
                <li key={l.texto} className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.cor }} aria-hidden="true" />
                  {l.texto}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
