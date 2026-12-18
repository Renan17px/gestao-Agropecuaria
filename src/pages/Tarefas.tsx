import { useEffect, useMemo, useState } from "react";
import { Check, Circle, CircleDot, ListChecks, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useFarmMutation, useFarmQuery, useLots, useMembers, type Task } from "@/lib/db";
import { addDays, diasEntre, fmtDataCurta, hoje } from "@/lib/format";
import { useQuemFez } from "@/components/QuemFez";
import { Badge, EmptyState, ErrorNote, Field, Grid, Loading, Modal, PageHeader, confirmar } from "@/components/ui";
import { LotSelect } from "@/components/selects";

const COLUNAS: Array<{ id: Task["status"]; label: string }> = [
  { id: "a_fazer", label: "A fazer" },
  { id: "fazendo", label: "Fazendo" },
  { id: "feita", label: "Feitas" },
];

export function Tarefas() {
  const { user } = useAuth();
  const members = useMembers();
  const quem = useQuemFez();
  const lots = useLots(false);
  const [filtro, setFiltro] = useState<"todas" | "minhas">("todas");
  const [modal, setModal] = useState<Task | "nova" | null>(null);

  const q = useFarmQuery<Task[]>("tasks", (f) =>
    supabase.from("tasks").select("*").eq("farm_id", f).or(`status.neq.feita,concluida_em.gte.${addDays(hoje(), -30)}`).order("data_prevista", { ascending: true, nullsFirst: false }).order("created_at").limit(1000),
  );
  const mudar = useFarmMutation(async ({ id, status }: { id: string; status: Task["status"] }) => {
    await run(supabase.from("tasks").update({ status }).eq("id", id));
  });

  const nomes = new Map((members.data ?? []).map((m) => [m.user_id, m.full_name ?? "Sem nome"]));
  const lotMap = byId(lots.data);
  const rows = useMemo(() => (q.data ?? []).filter((t) => filtro === "todas" || t.responsavel_id === user?.id), [q.data, filtro, user?.id]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Tarefas"
        description="O que precisa ser feito na fazenda e quem vai fazer. Tarefas feitas somem depois de 30 dias."
        actions={<button className="btn-primary" onClick={() => setModal("nova")}><Plus className="h-4 w-4" /> Nova tarefa</button>}
      />
      <div className="mb-4 flex gap-1.5">
        {(["todas", "minhas"] as const).map((f) => (
          <button key={f} onClick={() => setFiltro(f)} className={`rounded-full px-3 py-1 text-sm ${filtro === f ? "bg-carvao text-cal" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:ring-stone-400"}`}>
            {f === "todas" ? "Todas" : "Minhas"}
          </button>
        ))}
      </div>
      <ErrorNote error={q.error || mudar.error} />
      {q.isLoading ? (
        <Loading />
      ) : rows.length === 0 && filtro === "todas" ? (
        <div className="painel">
          <EmptyState icon={<ListChecks className="h-9 w-9" />} title="Nenhuma tarefa" text="Anote consertos de cerca, compras, vacinações combinadas e o que mais precisar, com data e responsável." action={<button className="btn-primary" onClick={() => setModal("nova")}>Nova tarefa</button>} />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {COLUNAS.map((c) => {
            const lista = rows.filter((t) => t.status === c.id);
            return (
              <section key={c.id} className="rounded-xl bg-stone-900/[0.035] p-2">
                <h2 className="flex items-center justify-between px-2 py-1.5 text-sm font-semibold">
                  {c.label} <span className="font-normal text-stone-500">{lista.length}</span>
                </h2>
                <ul className="space-y-2">
                  {lista.map((t) => {
                    const atraso = t.data_prevista && t.status !== "feita" ? diasEntre(t.data_prevista, hoje()) : null;
                    const prox: Task["status"] = t.status === "a_fazer" ? "fazendo" : t.status === "fazendo" ? "feita" : "a_fazer";
                    return (
                      <li key={t.id} className="rounded-lg border border-stone-200 bg-white p-3">
                        <div className="flex items-start gap-2.5">
                          <button
                            onClick={() => mudar.mutate({ id: t.id, status: prox })}
                            className="mt-0.5 shrink-0 text-stone-400 hover:text-[#3f6a1f]"
                            aria-label={t.status === "feita" ? "Reabrir tarefa" : t.status === "fazendo" ? "Marcar como feita" : "Começar tarefa"}
                            title={t.status === "feita" ? "Reabrir" : t.status === "fazendo" ? "Marcar como feita" : "Começar"}
                          >
                            {t.status === "feita" ? <Check className="h-4.5 w-4.5 text-[#3f6a1f]" /> : t.status === "fazendo" ? <CircleDot className="h-4.5 w-4.5 text-ouro" /> : <Circle className="h-4.5 w-4.5" />}
                          </button>
                          <button className="min-w-0 flex-1 text-left" onClick={() => setModal(t)}>
                            <p className={`text-sm font-medium ${t.status === "feita" ? "text-stone-400 line-through" : ""}`}>{t.titulo}</p>
                            <p className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-stone-500">
                              {t.data_prevista && <span className={atraso !== null && atraso > 0 ? "font-medium text-red-700" : ""}>{atraso !== null && atraso > 0 ? `atrasada ${atraso}d` : fmtDataCurta(t.data_prevista)}</span>}
                              {t.responsavel_id && <span>{nomes.get(t.responsavel_id) ?? "membro"}</span>}
                              {t.lot_id && <span>lote {lotMap.get(t.lot_id)?.nome}</span>}
                              {t.created_by && <span>criada por {quem.nome(t.created_by)}</span>}
                              {t.status === "feita" && t.concluida_por && <span>feita por {quem.nome(t.concluida_por)}</span>}
                            </p>
                          </button>
                          {t.prioridade === "alta" && t.status !== "feita" && <Badge tone="perigo">alta</Badge>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <TarefaModal open={modal !== null} onClose={() => setModal(null)} task={modal === "nova" ? null : modal} />
    </div>
  );
}

function TarefaModal({ open, onClose, task }: { open: boolean; onClose: () => void; task: Task | null }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const members = useMembers();
  const [titulo, setTitulo] = useState("");
  const [desc, setDesc] = useState("");
  const [data, setData] = useState("");
  const [resp, setResp] = useState("");
  const [prio, setPrio] = useState<Task["prioridade"]>("normal");
  const [lotId, setLotId] = useState("");
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    setTitulo(task?.titulo ?? "");
    setDesc(task?.descricao ?? "");
    setData(task?.data_prevista ?? "");
    setResp(task?.responsavel_id ?? "");
    setPrio(task?.prioridade ?? "normal");
    setLotId(task?.lot_id ?? "");
  }, [open, task]);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!titulo.trim()) throw new Error("Escreva o que precisa ser feito.");
    const campos = { titulo: titulo.trim(), descricao: desc.trim() || null, data_prevista: data || null, responsavel_id: resp || null, prioridade: prio, lot_id: lotId || null };
    if (task) await run(supabase.from("tasks").update(campos).eq("id", task.id));
    else await run(supabase.from("tasks").insert({ ...campos, farm_id: farmId }));
  }, onClose);
  const excluir = useFarmMutation(async () => { await run(supabase.from("tasks").delete().eq("id", task!.id).select("id").single()); }, onClose);

  return (
    <Modal open={open} onClose={onClose} title={task ? "Editar tarefa" : "Nova tarefa"}
      footer={<>
        {task && gestor && <button className="btn-danger mr-auto" onClick={() => confirmar("Apagar esta tarefa?") && excluir.mutate(undefined, { onError: setErr })}>Apagar</button>}
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>Salvar tarefa</button>
      </>}>
      <div className="space-y-3">
        <Field label="O que fazer"><input className="input" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Consertar a cerca do Pasto 4" /></Field>
        <Field label="Detalhes"><textarea className="input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
        <Grid>
          <Field label="Para quando"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
          <Field label="Responsável">
            <select className="input" value={resp} onChange={(e) => setResp(e.target.value)}>
              <option value="">Ninguém</option>
              {members.data?.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name ?? "Sem nome"}</option>)}
            </select>
          </Field>
          <Field label="Prioridade">
            <select className="input" value={prio} onChange={(e) => setPrio(e.target.value as Task["prioridade"])}>
              <option value="baixa">Baixa</option>
              <option value="normal">Normal</option>
              <option value="alta">Alta</option>
            </select>
          </Field>
          <Field label="Lote (opcional)"><LotSelect value={lotId} onChange={setLotId} vazio="Nenhum" /></Field>
        </Grid>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
