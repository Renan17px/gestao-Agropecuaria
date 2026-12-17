// Linha do tempo de entrada e saída por Pasto: o que passou, o que está
// acontecendo e o que está planejado.
import { useMemo } from "react";
import { addDays, diasEntre, fmtDataCurta } from "@/lib/format";
import type { Ocupacao_ } from "./calculos";
import type { RotationPlan } from "./dados";

export interface LinhaTimeline {
  id: string;
  nome: string;
  /** Data a partir da qual o Pasto terá cumprido o descanso mínimo (se estiver vazio). */
  prontoEm: string | null;
}

interface Segmento {
  tipo: "passado" | "atual" | "previsto" | "aceito" | "pendente";
  de: string;
  ate: string;
  texto: string;
  title: string;
}

interface Props {
  linhas: LinhaTimeline[];
  ocupacoes: Ocupacao_[];
  planos: RotationPlan[];
  /** Saída prevista do lote que está em cada Pasto hoje. */
  saidaPrevista: Map<string, string>;
  nomeLote: (id: string) => string;
  hoje: string;
  diasAntes?: number;
  diasDepois?: number;
}

export function Timeline({ linhas, ocupacoes, planos, saidaPrevista, nomeLote, hoje, diasAntes = 60, diasDepois = 45 }: Props) {
  const ini = addDays(hoje, -diasAntes);
  const fim = addDays(hoje, diasDepois);
  const total = diasAntes + diasDepois;
  const x = (d: string) => Math.min(100, Math.max(0, (diasEntre(ini, d) / total) * 100));

  const meses = useMemo(() => {
    const out: Array<{ pos: number; label: string }> = [];
    let d = ini;
    for (let i = 0; i <= total; i += 1) {
      if (d.endsWith("-01") || i === 0) out.push({ pos: (i / total) * 100, label: fmtDataCurta(d) });
      d = addDays(d, 1);
    }
    // Marcas a cada ~15 dias para ter referência
    return out.filter((m, i) => i === 0 || m.pos - out[i - 1].pos > 6);
  }, [ini, total]);

  const porModulo = useMemo(() => {
    const m = new Map<string, Segmento[]>();
    const push = (id: string, v: Segmento) => {
      const arr = m.get(id) ?? [];
      arr.push(v);
      m.set(id, arr);
    };
    for (const o of ocupacoes) {
      const de = o.inicio ?? ini;
      if (o.fim) {
        if (o.fim < ini) continue;
        push(o.paddockId, { tipo: "passado", de, ate: o.fim, texto: nomeLote(o.lotId), title: `${nomeLote(o.lotId)}: ${o.inicio ? fmtDataCurta(o.inicio) : "antes"} a ${fmtDataCurta(o.fim)}` });
      } else {
        push(o.paddockId, { tipo: "atual", de, ate: hoje, texto: nomeLote(o.lotId), title: `${nomeLote(o.lotId)} desde ${o.inicio ? fmtDataCurta(o.inicio) : "—"}` });
        const s = saidaPrevista.get(o.paddockId);
        if (s && s > hoje) push(o.paddockId, { tipo: "previsto", de: hoje, ate: s, texto: "", title: `Saída prevista ${fmtDataCurta(s)} (estimativa)` });
      }
    }
    for (const p of planos) {
      if (p.status !== "aceito" && p.status !== "pendente") continue;
      const ate = p.saida_prevista ?? addDays(p.entrada_prevista, 3);
      push(p.paddock_id, {
        tipo: p.status,
        de: p.entrada_prevista,
        ate,
        texto: nomeLote(p.lot_id),
        title: `${p.status === "pendente" ? "Sugestão" : "Planejado"}: ${nomeLote(p.lot_id)} de ${fmtDataCurta(p.entrada_prevista)}${p.saida_prevista ? ` a ${fmtDataCurta(p.saida_prevista)}` : ""}`,
      });
    }
    return m;
  }, [ocupacoes, planos, saidaPrevista, nomeLote, hoje, ini]);

  const estilo: Record<string, string> = {
    passado: "bg-campo-200 text-campo-900",
    atual: "bg-campo-600 text-white",
    previsto: "bg-campo-600/25 bg-[repeating-linear-gradient(135deg,transparent_0_5px,rgb(255_255_255/0.55)_5px_9px)]",
    aceito: "border-2 border-ouro bg-ouro/25 text-[#5f4510]",
    pendente: "border-2 border-dashed border-ouro bg-white text-[#5f4510]",
  };

  if (!linhas.length) return null;
  const hojeX = x(hoje);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="relative ml-36 h-6 border-b border-stone-200 text-[0.6875rem] text-stone-500">
          {meses.map((m) => (
            <span key={m.pos} className="absolute top-1 -translate-x-1/2 whitespace-nowrap" style={{ left: `${m.pos}%` }}>{m.label}</span>
          ))}
        </div>
        <ul>
          {linhas.map((l) => (
            <li key={l.id} className="flex items-center border-b border-stone-100 last:border-0">
              <span className="w-36 shrink-0 truncate py-2 pr-3 text-sm" title={l.nome}>{l.nome}</span>
              <div className="relative h-9 flex-1">
                <span className="absolute inset-y-0 w-px bg-ouro" style={{ left: `${hojeX}%` }} aria-hidden="true" />
                {l.prontoEm && l.prontoEm > ini && l.prontoEm <= fim && (
                  <span
                    className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-campo-600 bg-white"
                    style={{ left: `${x(l.prontoEm)}%` }}
                    title={`Descanso mínimo cumprido em ${fmtDataCurta(l.prontoEm)}`}
                  />
                )}
                {(porModulo.get(l.id) ?? []).map((s, i) => {
                  if (s.ate < ini || s.de > fim) return null;
                  const left = x(s.de);
                  const width = Math.max(0.8, x(s.ate) - left);
                  return (
                    <span
                      key={i}
                      title={s.title}
                      className={`absolute top-1.5 flex h-6 items-center overflow-hidden whitespace-nowrap rounded px-1.5 text-[0.6875rem] font-medium ${estilo[s.tipo]}`}
                      style={{ left: `${left}%`, width: `${width}%` }}
                    >
                      {s.texto}
                    </span>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 pl-36 text-xs text-stone-600">
          <Leg cls={estilo.passado} label="Ocupação passada" />
          <Leg cls={estilo.atual} label="Lote no Pasto" />
          <Leg cls={estilo.previsto} label="Até a saída prevista" />
          <Leg cls={estilo.aceito} label="Entrada planejada" />
          <Leg cls={estilo.pendente} label="Sugestão a decidir" />
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rotate-45 border border-campo-600 bg-white" /> Descanso mínimo cumprido</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-px bg-ouro" /> Hoje</span>
        </div>
      </div>
    </div>
  );
}

function Leg({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-3 w-5 rounded-sm ${cls}`} />
      {label}
    </span>
  );
}
