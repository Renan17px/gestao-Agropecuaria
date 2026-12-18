import { useEffect, useState } from "react";
import { Check, Minus, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { run, useFarmMutation } from "@/lib/db";
import { fmtNum, parseNum } from "@/lib/format";
import { ErrorNote, Panel } from "@/components/ui";
import { NumInput } from "@/components/selects";
import { CONFIG_PADRAO, type ConfigConfinamento } from "./calculos";
import { MembroSelect } from "./modais";

const s = (v: number | null) => (v === null ? "" : String(v).replace(".", ","));

/** Divide 100% em n tratos, com o resto no primeiro (3 -> 34/33/33). */
function dividir100(n: number): string[] {
  const base = Math.floor(100 / n);
  return Array.from({ length: n }, (_, i) => String(i === 0 ? 100 - base * (n - 1) : base));
}

export function ConfiguracoesConf({ config, salvo }: { config: ConfigConfinamento; salvo: boolean }) {
  const { current } = useFarm();
  const pode = usePode();
  const gestor = canManageMembers(current?.role) && pode.editar("confinamento");
  const [tratos, setTratos] = useState<string[]>([]);
  const [resp, setResp] = useState("");
  const [fases, setFases] = useState<Array<{ de: string; ate: string; nome: string }>>([]);
  const [escala, setEscala] = useState<Array<{ nota: string; descricao: string; ajuste: string }>>([]);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);

  function carregar(c: ConfigConfinamento) {
    setTratos(c.tratos_pct.map((p) => s(p)));
    setResp(c.fabricacao_responsavel_id ?? "");
    setFases(c.fases.map((f) => ({ de: String(f.de), ate: f.ate === null ? "" : String(f.ate), nome: f.nome })));
    setEscala(c.escala.map((n) => ({ nota: s(n.nota), descricao: n.descricao, ajuste: s(n.ajuste_pct) })));
  }
  useEffect(() => carregar(config), [config]);

  const soma = tratos.reduce((a, t) => a + (parseNum(t) ?? 0), 0);

  const salvar = useFarmMutation(async (_: void, farmId) => {
    const pct = tratos.map((t) => parseNum(t));
    if (pct.some((p) => !p || p <= 0)) throw new Error("Cada trato precisa de uma porcentagem maior que zero.");
    if (Math.abs(soma - 100) > 0.001) throw new Error(`Os tratos somam ${fmtNum(soma, 2)}%; precisam somar 100%.`);
    const fs = fases.map((f, i) => {
      const de = parseNum(f.de);
      const ate = f.ate.trim() === "" ? null : parseNum(f.ate);
      if (!f.nome.trim()) throw new Error(`A fase ${i + 1} está sem nome.`);
      if (de === null) throw new Error(`Informe o dia inicial da fase "${f.nome}".`);
      return { de: Math.trunc(de), ate: ate === null ? null : Math.trunc(ate), nome: f.nome.trim() };
    });
    const es = escala.map((n) => {
      const nota = parseNum(n.nota);
      const aj = parseNum(n.ajuste);
      if (nota === null || aj === null) throw new Error("Cada nota do escore precisa de número e ajuste.");
      return { nota, descricao: n.descricao.trim(), ajuste_pct: aj };
    }).sort((a, b) => a.nota - b.nota);
    await run(supabase.from("feedlot_settings").upsert({
      farm_id: farmId,
      tratos_pct: pct,
      fabricacao_responsavel_id: resp || null,
      fases: fs,
      escala: es,
    }, { onConflict: "farm_id" }));
  }, () => setOk(true));

  const mudar = () => { setOk(false); setErr(null); };
  const dis = !gestor;

  return (
    <div className="space-y-5">
      {!gestor && <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-600">Só o dono ou o gerente mudam estas configurações.</p>}
      {!salvo && gestor && <p className="rounded-lg bg-ouro/10 px-3 py-2 text-sm text-[#7a5a12]">A fazenda está usando os valores padrão. Ajuste e salve para fixar os seus.</p>}

      <Panel title="Tratos por dia">
        <p className="mb-3 text-sm text-stone-500">Cada trato vira uma tarefa por baia, com a quantidade do dia dividida por estas porcentagens.</p>
        <div className="mb-3 inline-flex items-center rounded-lg ring-1 ring-stone-300">
          <button className="px-3 py-1.5 disabled:opacity-40" disabled={dis || tratos.length <= 1} onClick={() => { mudar(); setTratos(dividir100(tratos.length - 1)); }} aria-label="Menos um trato"><Minus className="h-4 w-4" /></button>
          <span className="border-x border-stone-300 px-4 py-1.5 text-sm">{tratos.length} {tratos.length === 1 ? "trato" : "tratos"}</span>
          <button className="px-3 py-1.5 disabled:opacity-40" disabled={dis || tratos.length >= 8} onClick={() => { mudar(); setTratos(dividir100(tratos.length + 1)); }} aria-label="Mais um trato"><Plus className="h-4 w-4" /></button>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {tratos.map((t, i) => (
            <label key={i} className="w-32">
              <span className="label">{i + 1}º trato</span>
              <NumInput value={t} onChange={(v) => { mudar(); setTratos((x) => x.map((y, j) => (j === i ? v : y))); }} suffix="% do dia" disabled={dis} />
            </label>
          ))}
          <p className={`pb-2 text-sm ${Math.abs(soma - 100) < 0.001 ? "text-[#3f6a1f]" : "text-red-700"}`}>
            Total {fmtNum(soma, 2)}% {Math.abs(soma - 100) < 0.001 && <Check className="inline h-4 w-4" />}
          </p>
        </div>
      </Panel>

      <Panel title="Fabricação de ração">
        <label className="block max-w-sm">
          <span className="label">Responsável padrão</span>
          {dis ? <input className="input" disabled value="—" /> : <MembroSelect value={resp} onChange={(v) => { mudar(); setResp(v); }} vazio="Ninguém" />}
          <span className="mt-1 block text-xs text-stone-500">Recebe a ordem de fabricação de cada dieta quando as tarefas do trato são geradas.</span>
        </label>
      </Panel>

      <Panel title="Fases do confinamento" actions={!dis && <button className="btn-ghost btn-sm" onClick={() => { mudar(); setFases((x) => { const ult = x[x.length - 1]; const de = ult ? (parseNum(ult.ate) ?? parseNum(ult.de) ?? 0) + 1 : 0; return [...x.map((f, i) => (i === x.length - 1 && f.ate === "" ? { ...f, ate: String(de + 29) } : f)), { de: String(ult && ult.ate === "" ? de + 30 : de), ate: "", nome: "" }]; }); }}><Plus className="h-3.5 w-3.5" /> Fase</button>}>
        <p className="mb-3 text-sm text-stone-500">Faixas de dias de cocho (dia 0 = entrada na baia). Deixe o fim vazio na última fase para "em diante".</p>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-stone-500"><th className="pb-1 font-normal">Do dia</th><th className="pb-1 font-normal">Até o dia</th><th className="pb-1 font-normal">Nome</th><th /></tr></thead>
          <tbody>
            {fases.map((f, i) => (
              <tr key={i}>
                <td className="w-28 pb-2 pr-2"><NumInput value={f.de} onChange={(v) => { mudar(); setFases((x) => x.map((y, j) => (j === i ? { ...y, de: v } : y))); }} disabled={dis} aria-label="Do dia" /></td>
                <td className="w-28 pb-2 pr-2"><NumInput value={f.ate} onChange={(v) => { mudar(); setFases((x) => x.map((y, j) => (j === i ? { ...y, ate: v } : y))); }} placeholder={i === fases.length - 1 ? "em diante" : ""} disabled={dis} aria-label="Até o dia" /></td>
                <td className="pb-2 pr-2"><input className="input" value={f.nome} onChange={(e) => { mudar(); setFases((x) => x.map((y, j) => (j === i ? { ...y, nome: e.target.value } : y))); }} disabled={dis} aria-label="Nome da fase" /></td>
                <td className="w-8 pb-2">{!dis && fases.length > 1 && <button className="text-stone-400 hover:text-red-700" onClick={() => { mudar(); setFases((x) => x.filter((_, j) => j !== i)); }} aria-label="Remover fase"><Trash2 className="h-4 w-4" /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <Panel title="Escore de cocho" actions={!dis && <button className="btn-ghost btn-sm" onClick={() => { mudar(); setEscala((x) => [...x, { nota: String((parseNum(x[x.length - 1]?.nota) ?? -1) + 1), descricao: "", ajuste: "0" }]); }}><Plus className="h-3.5 w-3.5" /> Nota</button>}>
        <p className="mb-3 text-sm text-stone-500">
          Lido de manhã, antes do 1º trato. Cada nota diz quanto mudar o trato de amanhã em relação ao de hoje. Os valores padrão são um ponto de partida; ajuste com o seu nutricionista.
        </p>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-stone-500"><th className="pb-1 font-normal">Nota</th><th className="pb-1 font-normal">O que se vê no cocho</th><th className="pb-1 font-normal">Ajuste do trato</th><th /></tr></thead>
          <tbody>
            {escala.map((n, i) => (
              <tr key={i}>
                <td className="w-24 pb-2 pr-2"><NumInput value={n.nota} onChange={(v) => { mudar(); setEscala((x) => x.map((y, j) => (j === i ? { ...y, nota: v } : y))); }} disabled={dis} aria-label="Nota" /></td>
                <td className="pb-2 pr-2"><input className="input" value={n.descricao} onChange={(e) => { mudar(); setEscala((x) => x.map((y, j) => (j === i ? { ...y, descricao: e.target.value } : y))); }} disabled={dis} aria-label="Descrição" /></td>
                <td className="w-32 pb-2 pr-2"><NumInput value={n.ajuste} onChange={(v) => { mudar(); setEscala((x) => x.map((y, j) => (j === i ? { ...y, ajuste: v } : y))); }} suffix="%" disabled={dis} aria-label="Ajuste" /></td>
                <td className="w-8 pb-2">{!dis && escala.length > 2 && <button className="text-stone-400 hover:text-red-700" onClick={() => { mudar(); setEscala((x) => x.filter((_, j) => j !== i)); }} aria-label="Remover nota"><Trash2 className="h-4 w-4" /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <ErrorNote error={err} />
      {gestor && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {ok && <span className="text-sm text-[#3f6a1f]"><Check className="inline h-4 w-4" /> Configurações salvas</span>}
          <button className="btn-ghost" onClick={() => { mudar(); carregar(CONFIG_PADRAO); }}>Voltar ao padrão</button>
          <button className="btn-primary" disabled={salvar.isPending} onClick={() => { mudar(); salvar.mutate(undefined, { onError: setErr }); }}>Salvar configurações</button>
        </div>
      )}
    </div>
  );
}
