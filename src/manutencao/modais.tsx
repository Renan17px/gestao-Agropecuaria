// Janelas da Manutenção de Pastos: planejar / registrar (em um ou vários
// Pastos de uma vez), editar e marcar como feita.
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useMembers } from "@/lib/db";
import type { Paddock } from "@/mapa/data/paddocks";
import { addDays, fmtNum, hoje, parseNum } from "@/lib/format";
import { ErrorNote, Field, Grid, Modal } from "@/components/ui";
import { NumInput } from "@/components/selects";
import { useMarcarFeita, useSalvarManutencao } from "./dados";
import { REPETIR_SUGERIDO, TIPOS, TIPOS_DE_AREA, TIPO_LABEL, nomeManutencao, type Manutencao, type TipoManutencao } from "./regras";

export type ManutAlvo =
  | { modo: "planejar" | "registrar"; pastos?: string[]; tipo?: TipoManutencao }
  | { modo: "editar"; manutencao: Manutencao }
  | null;

const num = (v: number | null | undefined) => (v == null ? "" : String(+Number(v).toFixed(2)).replace(".", ","));

function useResponsaveis(atual: string) {
  const members = useMembers();
  const { user } = useAuth();
  const pessoas = (members.data ?? []).map((m) => m.full_name?.trim()).filter((x): x is string => !!x);
  const meuNome = members.data?.find((m) => m.user_id === user?.id)?.full_name?.trim() ?? "";
  return { lista: atual && !pessoas.includes(atual) ? [atual, ...pessoas] : pessoas, meuNome };
}

export function ManutencaoModal({ alvo, pastos, onClose }: { alvo: ManutAlvo; pastos: Paddock[]; onClose: () => void }) {
  const open = alvo !== null;
  const editando = alvo?.modo === "editar" ? alvo.manutencao : null;
  const feita = alvo?.modo === "registrar" || editando?.status === "feita";
  const [sel, setSel] = useState<string[]>([]);
  const [tipo, setTipo] = useState<TipoManutencao>("rocada");
  const [titulo, setTitulo] = useState("");
  const [data, setData] = useState(hoje());
  const [prioridade, setPrioridade] = useState<"normal" | "alta">("normal");
  const [area, setArea] = useState("");
  const [custo, setCusto] = useState("");
  const [resp, setResp] = useState("");
  const [obs, setObs] = useState("");
  const [repetir, setRepetir] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const salvar = useSalvarManutencao();
  const { lista: responsaveis, meuNome } = useResponsaveis(resp);
  const ativos = useMemo(() => pastos.filter((p) => p.status !== "inativo" || sel.includes(p.id)), [pastos, sel]);

  useEffect(() => {
    if (!alvo) return;
    setErr(null);
    if (alvo.modo === "editar") {
      const m = alvo.manutencao;
      setSel(m.paddock_id ? [m.paddock_id] : []);
      setTipo(m.tipo);
      setTitulo(m.titulo ?? "");
      setData((m.status === "feita" ? m.data_feita : m.data_prevista) ?? "");
      setPrioridade(m.prioridade);
      setArea(num(m.area_ha));
      setCusto(num(m.custo));
      setResp(m.responsavel ?? "");
      setObs(m.observacao ?? "");
      setRepetir(m.repetir_meses ? String(m.repetir_meses) : "");
    } else {
      const t = alvo.tipo ?? "rocada";
      setSel(alvo.pastos ?? []);
      setTipo(t);
      setTitulo("");
      setData(alvo.modo === "planejar" ? addDays(hoje(), 7) : hoje());
      setPrioridade("normal");
      setArea("");
      setCusto("");
      setResp(alvo.modo === "registrar" ? meuNome : "");
      setObs("");
      setRepetir(alvo.modo === "planejar" && REPETIR_SUGERIDO[t] ? String(REPETIR_SUGERIDO[t]) : "");
    }
    // meuNome só preenche quando a lista de pessoas chega.
  }, [alvo, meuNome]); // eslint-disable-line react-hooks/exhaustive-deps

  const umPasto = sel.length === 1 ? pastos.find((p) => p.id === sel[0]) : undefined;
  const areaTotal = sel.reduce((s, id) => s + Number(pastos.find((p) => p.id === id)?.area_ha ?? 0), 0);

  const gravar = () => {
    if (!sel.length) return setErr(new Error("Escolha pelo menos um Pasto."));
    if (feita && !data) return setErr(new Error("Informe quando foi feita."));
    if (feita && data > hoje()) return setErr(new Error("A data de feita não pode ser no futuro. Para o que vai ser feito, use Planejar."));
    const a = parseNum(area);
    const c = parseNum(custo);
    const r = parseNum(repetir);
    salvar.mutate(
      {
        id: editando?.id,
        input: {
          paddock_ids: sel,
          tipo,
          titulo: titulo.trim() || null,
          status: feita ? "feita" : "a_fazer",
          prioridade,
          data_prevista: feita ? (editando?.data_prevista ?? null) : data || null,
          data_feita: feita ? data : null,
          // Com vários Pastos, cada um fica com a própria área.
          area_ha: sel.length > 1 ? null : a && a > 0 ? a : null,
          custo: c != null && c >= 0 ? c : null,
          responsavel: resp || null,
          observacao: obs.trim() || null,
          repetir_meses: r && r >= 1 ? Math.min(60, Math.round(r)) : null,
        },
      },
      { onSuccess: onClose, onError: setErr },
    );
  };

  const titulo_ = editando ? `Editar ${nomeManutencao(editando).toLowerCase()}` : feita ? "Registrar manutenção feita" : "Planejar manutenção";
  const multi = !editando;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={titulo_}
      wide
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={gravar}>
          {editando ? "Salvar alterações" : sel.length > 1 ? `Salvar em ${sel.length} Pastos` : "Salvar"}
        </button>
      </>}
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <span className="label mb-0">{multi ? "Pastos (pode marcar vários)" : "Pasto"}</span>
            {multi && ativos.length > 1 && (
              <button type="button" className="text-xs text-stone-500 underline underline-offset-2 hover:text-stone-800" onClick={() => setSel(sel.length === ativos.length ? [] : ativos.map((p) => p.id))}>
                {sel.length === ativos.length ? "Desmarcar todos" : "Marcar todos"}
              </button>
            )}
          </div>
          {multi ? (
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-stone-200 p-2">
              {ativos.length === 0 && <p className="text-sm text-stone-500">Nenhum Pasto desenhado ainda. Desenhe na tela Pastos.</p>}
              {ativos.map((p) => {
                const on = sel.includes(p.id);
                return (
                  <button
                    type="button"
                    key={p.id}
                    aria-pressed={on}
                    onClick={() => setSel(on ? sel.filter((x) => x !== p.id) : [...sel, p.id])}
                    className={`rounded-full px-3 py-1 text-sm ring-1 transition ${on ? "bg-carvao text-cal ring-carvao" : "bg-white text-stone-700 ring-stone-200 hover:ring-stone-400"}`}
                  >
                    {p.nome}
                  </button>
                );
              })}
            </div>
          ) : (
            <select className="input" value={sel[0] ?? ""} onChange={(e) => setSel(e.target.value ? [e.target.value] : [])}>
              {!sel[0] && <option value="">{editando?.pasto_nome ? `${editando.pasto_nome} (apagado)` : "Escolha o Pasto"}</option>}
              {pastos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          )}
          {sel.length > 1 && <p className="mt-1 text-xs text-stone-500">Vira uma manutenção em cada Pasto ({fmtNum(areaTotal, 1)} ha no total).</p>}
        </div>

        <Grid cols={2}>
          <Field label="O que fazer">
            <select className="input" value={tipo} onChange={(e) => {
              const t = e.target.value as TipoManutencao;
              setTipo(t);
              if (!feita && !editando) setRepetir(REPETIR_SUGERIDO[t] ? String(REPETIR_SUGERIDO[t]) : "");
            }}>
              {TIPOS.map((t) => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
            </select>
          </Field>
          <Field label="Detalhe (opcional)">
            <input className="input" maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={tipo === "cerca" ? "Ex.: trocar 3 lascas no canto do córrego" : tipo === "agua" ? "Ex.: boia do bebedouro" : "Ex.: lado de cima"} />
          </Field>
        </Grid>

        <Grid cols={3}>
          <Field label={feita ? "Feita em" : "Fazer até"}>
            <input type="date" className="input" value={data} max={feita ? hoje() : undefined} onChange={(e) => setData(e.target.value)} />
          </Field>
          {TIPOS_DE_AREA.has(tipo) && sel.length <= 1 ? (
            <Field label="Área" hint={umPasto?.area_ha ? <>O Pasto tem {fmtNum(Number(umPasto.area_ha), 1)} ha. <button type="button" className="underline" onClick={() => setArea(num(umPasto.area_ha))}>Usar toda</button></> : undefined}>
              <NumInput value={area} onChange={setArea} suffix="ha" />
            </Field>
          ) : (
            <Field label="Prioridade">
              <select className="input" value={prioridade} onChange={(e) => setPrioridade(e.target.value as "normal" | "alta")}>
                <option value="normal">Normal</option>
                <option value="alta">Alta</option>
              </select>
            </Field>
          )}
          <Field label={feita ? "Custo" : "Custo previsto"} hint={sel.length > 1 ? "Em cada Pasto." : "Mão de obra, serviço, peças."}>
            <NumInput value={custo} onChange={setCusto} suffix="R$" />
          </Field>
        </Grid>

        <Grid cols={2}>
          <Field label="Responsável">
            <select className="input" value={resp} onChange={(e) => setResp(e.target.value)}>
              <option value="">Ninguém</option>
              {responsaveis.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
            </select>
          </Field>
          <Field label="Repetir" hint={repetir ? "Ao marcar como feita, a próxima já fica marcada." : "Ex.: roçada todo ano."}>
            <select className="input" value={repetir} onChange={(e) => setRepetir(e.target.value)}>
              <option value="">Não repete</option>
              {[1, 2, 3, 4, 6, 12, 18, 24, 36].map((n) => <option key={n} value={n}>{n === 1 ? "Todo mês" : n === 12 ? "Todo ano" : n === 24 ? "A cada 2 anos" : n === 36 ? "A cada 3 anos" : `A cada ${n} meses`}</option>)}
              {repetir && ![1, 2, 3, 4, 6, 12, 18, 24, 36].includes(Number(repetir)) && <option value={repetir}>A cada {repetir} meses</option>}
            </select>
          </Field>
        </Grid>

        <Field label="Observações"><textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        {TIPOS_DE_AREA.has(tipo) && !editando && (
          <p className="text-xs text-stone-500">Usou adubo, calcário, herbicida ou semente do estoque? Lance também em "Usar produto", para sair do estoque.</p>
        )}
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}

/** Marcar como feita: confirma a data e o custo. */
export function FeitaModal({ manutencao, onClose }: { manutencao: Manutencao | null; onClose: () => void }) {
  const [data, setData] = useState(hoje());
  const [custo, setCusto] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const marcar = useMarcarFeita();
  useEffect(() => {
    if (!manutencao) return;
    setErr(null);
    setData(hoje());
    setCusto(num(manutencao.custo));
  }, [manutencao]);
  if (!manutencao) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title={`${nomeManutencao(manutencao)} feita`}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={marcar.isPending} onClick={() => {
          if (!data || data > hoje()) return setErr(new Error("Informe uma data até hoje."));
          const c = parseNum(custo);
          marcar.mutate({ id: manutencao.id, data, custo: c != null && c >= 0 ? c : null }, { onSuccess: onClose, onError: setErr });
        }}>Marcar como feita</button>
      </>}
    >
      <div className="space-y-4">
        <p className="text-sm text-stone-600">{manutencao.pasto_nome}.{manutencao.repetir_meses ? ` A próxima fica marcada para daqui a ${manutencao.repetir_meses === 1 ? "1 mês" : `${manutencao.repetir_meses} meses`}.` : ""}</p>
        <Grid cols={2}>
          <Field label="Feita em"><input type="date" className="input" value={data} max={hoje()} onChange={(e) => setData(e.target.value)} /></Field>
          <Field label="Custo"><NumInput value={custo} onChange={setCusto} suffix="R$" /></Field>
        </Grid>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
