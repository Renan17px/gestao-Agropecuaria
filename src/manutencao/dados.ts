// Leitura e gravação da Manutenção de Pastos.
import { useMemo } from "react";
import { supabase } from "@/lib/supabase";
import { buscarTudo } from "@/lib/buscarTudo";
import { byId, run, useFarmMutation, useFarmQuery, useLots, usePaddockApplications, type Task } from "@/lib/db";
import { fmtNum } from "@/lib/format";
import { USO_PASTO_LABEL } from "@/lib/pecuaria";
import { useMedicoes } from "@/rotacao/dados";
import {
  MANUT_DO_USO,
  nomeManutencao,
  ordenarEventos,
  type Evento,
  type Manutencao,
  type Pendente,
} from "./regras";

/** Todas as manutenções da fazenda (o histórico inteiro). */
export const useManutencoes = () =>
  useFarmQuery<Manutencao[]>("paddock_maintenances", (f) =>
    buscarTudo("Manutenções de Pastos", () =>
      supabase.from("paddock_maintenances").select("*").eq("farm_id", f)
        .order("created_at", { ascending: false }), { teto: 20_000 }),
  );

/** Tarefas ligadas a um Pasto (tela Tarefas). Sem acesso a Tarefas, vem vazio. */
const useTarefasDosPastos = () =>
  useFarmQuery<Task[]>("tasks-pastos", (f) =>
    buscarTudo("Tarefas dos Pastos", () =>
      supabase.from("tasks").select("*").eq("farm_id", f).not("paddock_id", "is", null)
        .order("created_at", { ascending: false }), { teto: 5000 }),
  );

interface MovPasto {
  id: string;
  data: string;
  lot_id: string | null;
  animal_id: string | null;
  quantidade: number;
  paddock_origem_id: string | null;
  paddock_destino_id: string | null;
  created_by?: string | null;
  created_at?: string;
}

/** Entradas e saídas de gado de cada Pasto (todo o histórico). Sem acesso a Rebanho, vem vazio. */
const useMovimentosDosPastos = () =>
  useFarmQuery<MovPasto[]>("movements-pastos", (f) =>
    buscarTudo("Trocas de Pasto", () =>
      supabase.from("movements")
        .select("id, data, lot_id, animal_id, quantidade, paddock_origem_id, paddock_destino_id, created_by, created_at")
        .eq("farm_id", f).eq("tipo", "troca_piquete")
        .order("data", { ascending: false }), { teto: 20_000 }),
  );

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Junta tudo: o que falta fazer (manutenções a fazer + tarefas ligadas ao
 * Pasto) e o histórico (manutenções feitas, produtos usados, entradas e
 * saídas de gado, medições de capim, tarefas feitas).
 */
export function useManutencaoDados(nomeDoPasto: (id: string | null) => string) {
  const manut = useManutencoes();
  const usos = usePaddockApplications(36_500);
  const tarefas = useTarefasDosPastos();
  const movs = useMovimentosDosPastos();
  const medicoes = useMedicoes();
  const lots = useLots(false);

  const { pendentes, eventos } = useMemo(() => {
    const pendentes: Pendente[] = [];
    const eventos: Evento[] = [];
    const lotMap = byId(lots.data);

    for (const m of manut.data ?? []) {
      const pastoNome = m.paddock_id ? nomeDoPasto(m.paddock_id) || m.pasto_nome : m.pasto_nome;
      if (m.status === "a_fazer") {
        pendentes.push({
          key: `m-${m.id}`, origem: "manutencao", paddockId: m.paddock_id, pastoNome, titulo: nomeManutencao(m),
          tipo: m.tipo, data: m.data_prevista, prioridade: m.prioridade, responsavel: m.responsavel, manutencao: m,
        });
      } else if (m.status === "feita" && m.data_feita) {
        const partes = [
          m.area_ha ? `${fmtNum(Number(m.area_ha), 1)} ha` : null,
          m.responsavel,
          m.observacao,
        ].filter(Boolean);
        eventos.push({
          key: `m-${m.id}`, tipo: "manutencao", data: m.data_feita, paddockId: m.paddock_id, pastoNome,
          titulo: nomeManutencao(m), detalhe: partes.join(" · ") || undefined, custo: m.custo != null ? Number(m.custo) : null,
          tipoManut: m.tipo, ref: m, autoria: m,
        });
      }
    }

    for (const u of usos.data ?? []) {
      const pastoNome = u.paddock_id ? nomeDoPasto(u.paddock_id) || u.pasto_nome : u.pasto_nome;
      const porHa = u.area_ha ? ` · ${fmtNum(Number(u.quantidade) / Number(u.area_ha), 2)} por ha em ${fmtNum(Number(u.area_ha), 1)} ha` : "";
      eventos.push({
        key: `u-${u.id}`, tipo: "produto", data: u.data, paddockId: u.paddock_id, pastoNome,
        titulo: `${USO_PASTO_LABEL[u.tipo]}: ${u.produto}`,
        detalhe: `${fmtNum(Number(u.quantidade), 2)} usados${porHa}${u.responsavel ? ` · ${u.responsavel}` : ""}`,
        tipoManut: MANUT_DO_USO[u.tipo], ref: u, autoria: u,
      });
    }

    for (const t of tarefas.data ?? []) {
      if (!t.paddock_id) continue;
      const pastoNome = nomeDoPasto(t.paddock_id);
      if (t.status !== "feita") {
        pendentes.push({
          key: `t-${t.id}`, origem: "tarefa", paddockId: t.paddock_id, pastoNome, titulo: t.titulo,
          data: t.data_prevista, prioridade: t.prioridade === "alta" ? "alta" : "normal", responsavel: null,
        });
      } else if (t.concluida_em) {
        eventos.push({
          key: `t-${t.id}`, tipo: "tarefa", data: t.concluida_em.slice(0, 10), paddockId: t.paddock_id, pastoNome,
          titulo: `Tarefa feita: ${t.titulo}`, autoria: t,
        });
      }
    }

    for (const mv of movs.data ?? []) {
      const quem = mv.lot_id ? `Lote ${lotMap.get(mv.lot_id)?.nome ?? "apagado"}` : plural(mv.quantidade, "animal", "animais");
      const cab = mv.lot_id ? ` (${plural(mv.quantidade, "cabeça", "cabeças")})` : "";
      if (mv.paddock_destino_id) {
        const de = mv.paddock_origem_id ? `veio de ${nomeDoPasto(mv.paddock_origem_id) || "um Pasto apagado"}` : undefined;
        eventos.push({
          key: `e-${mv.id}`, tipo: "entrada", data: mv.data, paddockId: mv.paddock_destino_id,
          pastoNome: nomeDoPasto(mv.paddock_destino_id), titulo: `${quem} entrou${cab}`, detalhe: de, autoria: mv,
        });
      }
      if (mv.paddock_origem_id) {
        const para = mv.paddock_destino_id ? `foi para ${nomeDoPasto(mv.paddock_destino_id) || "um Pasto apagado"}` : undefined;
        eventos.push({
          key: `s-${mv.id}`, tipo: "saida", data: mv.data, paddockId: mv.paddock_origem_id,
          pastoNome: nomeDoPasto(mv.paddock_origem_id), titulo: `${quem} saiu${cab}`, detalhe: para, autoria: mv,
        });
      }
    }

    for (const s of medicoes.data ?? []) {
      eventos.push({
        key: `f-${s.id}`, tipo: "medicao", data: s.data, paddockId: s.paddock_id, pastoNome: nomeDoPasto(s.paddock_id),
        titulo: `Capim medido: ${Math.round(Number(s.massa_kg_ha)).toLocaleString("pt-BR")} kg MS/ha`,
        detalhe: s.observacao ?? undefined, autoria: s,
      });
    }

    return { pendentes, eventos: ordenarEventos(eventos) };
  }, [manut.data, usos.data, tarefas.data, movs.data, medicoes.data, lots.data, nomeDoPasto]);

  return {
    pendentes,
    eventos,
    manutencoes: manut.data ?? [],
    isLoading: manut.isLoading || usos.isLoading,
    // Tarefas, gado e medições dependem de outras permissões: erro ali não derruba a tela.
    error: manut.error || usos.error,
  };
}

// ---------------------------------------------------------------------------
// Gravação
// ---------------------------------------------------------------------------
export type ManutencaoInput = Omit<Manutencao, "id" | "farm_id" | "pasto_nome" | "origem_id" | "paddock_id"> & { paddock_ids: string[] };

export function useSalvarManutencao() {
  return useFarmMutation(async ({ id, input }: { id?: string; input: ManutencaoInput }, farmId) => {
    const { paddock_ids, ...campos } = input;
    if (id) {
      await run(supabase.from("paddock_maintenances").update({ ...campos, paddock_id: paddock_ids[0] }).eq("id", id).select("id").single());
      return;
    }
    const linhas = paddock_ids.map((paddock_id) => ({ ...campos, farm_id: farmId, paddock_id }));
    await run(supabase.from("paddock_maintenances").insert(linhas).select("id"));
  });
}

export function useMarcarFeita() {
  return useFarmMutation(async ({ id, data, custo }: { id: string; data: string; custo?: number | null }) => {
    const campos: Record<string, unknown> = { status: "feita", data_feita: data };
    if (custo !== undefined) campos.custo = custo;
    await run(supabase.from("paddock_maintenances").update(campos).eq("id", id).select("id").single());
  });
}

export function useMudarStatus() {
  return useFarmMutation(async ({ id, status }: { id: string; status: Manutencao["status"] }) => {
    await run(supabase.from("paddock_maintenances").update({ status }).eq("id", id).select("id").single());
  });
}

export function useApagarManutencao() {
  return useFarmMutation(async (id: string) => {
    await run(supabase.from("paddock_maintenances").delete().eq("id", id).select("id").single());
  });
}
