import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal, Trash2, UserPlus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers, ROLE_LABEL, type FarmMember, type FarmRole } from "@/lib/types";
import { errorMessage } from "@/lib/errors";
import { UFS } from "@/lib/ufs";
import { useSettings, DEFAULT_SETTINGS } from "@/lib/db";
import { parseNum } from "@/lib/format";
import { NumInput } from "@/components/selects";
import { PermissoesEditor, resumoPermissoes } from "@/components/PermissoesEditor";
import { permissoesEfetivas, type Area, type Nivel } from "@/lib/permissoes";
import { confirmar } from "@/components/ui";

export function Configuracoes() {
  const { current } = useFarm();
  if (!current) return null;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Configurações</h1>
      <DadosFazenda key={current.id} />
      <Parametros key={`p-${current.id}`} />
      <Membros key={`m-${current.id}`} />
      <SuaConta />
    </div>
  );
}

const TEXTO_CONFIRMA_SAIR_TODOS =
  "Sair de todos os aparelhos? Você e quem estiver usando esta conta em outro celular ou computador vão precisar entrar de novo.";

/** Sair de todos os aparelhos fica aqui, longe do "Sair" do dia a dia. */
function SuaConta() {
  const { user, signOut } = useAuth();
  const [saindo, setSaindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function sairDeTodos() {
    if (!confirmar(TEXTO_CONFIRMA_SAIR_TODOS)) return;
    setErro(null);
    setSaindo(true);
    const r = await signOut("global");
    // Deu certo: a sessão acaba e o app volta para a tela de entrar.
    if (!r.ok) {
      setSaindo(false);
      setErro(`Não foi possível sair dos outros aparelhos. Confira a internet e tente de novo. (${errorMessage(r.erro)})`);
    }
  }

  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Sua conta</h2>
      <p className="text-sm text-stone-600">
        Entrou como <span className="font-medium">{user?.email}</span>. O botão "Sair" do menu desconecta só este aparelho.
        Se perdeu um celular ou entrou num computador de outra pessoa, use o botão abaixo.
      </p>
      {erro && <p className="text-sm text-red-700">{erro}</p>}
      <button type="button" className="btn-secondary" onClick={sairDeTodos} disabled={saindo}>
        {saindo ? "Saindo..." : "Sair de todos os aparelhos"}
      </button>
    </section>
  );
}

function DadosFazenda() {
  const { current, refresh } = useFarm();
  const farm = current!;
  const editable = canManageMembers(farm.role);
  const [name, setName] = useState(farm.name);
  const [city, setCity] = useState(farm.city ?? "");
  const [state, setState] = useState(farm.state ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("farms")
        .update({ name: name.trim(), city: city.trim() || null, state: state || null })
        .eq("id", farm.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      setMsg({ ok: true, text: "Dados salvos." });
    },
    onError: (e) => setMsg({ ok: false, text: errorMessage(e) }),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    save.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-4">
      <h2 className="font-semibold">Dados da fazenda</h2>
      <div>
        <label className="label" htmlFor="fname">Nome</label>
        <input id="fname" className="input" value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} maxLength={120} required />
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        <div>
          <label className="label" htmlFor="fcity">Município</label>
          <input id="fcity" className="input" value={city} onChange={(e) => setCity(e.target.value)} disabled={!editable} />
        </div>
        <div>
          <label className="label" htmlFor="fuf">UF</label>
          <select id="fuf" className="input" value={state} onChange={(e) => setState(e.target.value)} disabled={!editable}>
            <option value="">—</option>
            {UFS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </div>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-campo-700" : "text-red-700"}`}>{msg.text}</p>}
      {editable ? (
        <button className="btn-primary" disabled={save.isPending}>{save.isPending ? "Salvando..." : "Salvar"}</button>
      ) : (
        <p className="text-sm text-stone-500">Só o dono ou o gerente podem alterar estes dados.</p>
      )}
    </form>
  );
}

function Membros() {
  const { current } = useFarm();
  const { user } = useAuth();
  const qc = useQueryClient();
  const farm = current!;
  const manage = canManageMembers(farm.role);
  const isOwner = farm.role === "dono";
  const key = ["farm-members", farm.id];
  const [error, setError] = useState<string | null>(null);

  const members = useQuery({
    queryKey: key,
    queryFn: async (): Promise<FarmMember[]> => {
      const { data, error } = await supabase
        .from("farm_members")
        .select("farm_id, user_id, role, permissoes, created_at")
        .eq("farm_id", farm.id)
        .order("created_at");
      if (error) throw error;
      const ids = (data ?? []).map((m) => m.user_id);
      const { data: profiles, error: pErr } = await supabase.from("profiles").select("id, full_name").in("id", ids);
      if (pErr) throw pErr;
      const names = new Map((profiles ?? []).map((p) => [p.id as string, p.full_name as string | null]));
      return (data ?? []).map((m) => ({ ...(m as Omit<FarmMember, "full_name">), full_name: names.get(m.user_id) ?? null }));
    },
  });

  const changeRole = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: FarmRole }) => {
      const { error } = await supabase.from("farm_members").update({ role }).eq("farm_id", farm.id).eq("user_id", userId).select().single();
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: (e) => setError(errorMessage(e)),
  });

  const [abertoPerm, setAbertoPerm] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await supabase.from("farm_members").delete().eq("farm_id", farm.id).eq("user_id", userId).select().single();
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: (e) => setError(errorMessage(e)),
  });

  // Papéis que eu posso atribuir: gerente não atribui "dono".
  const assignable: FarmRole[] = isOwner ? ["dono", "gerente", "vaqueiro"] : ["gerente", "vaqueiro"];

  return (
    <div className="card space-y-4">
      <div>
        <h2 className="font-semibold">Equipe</h2>
        <p className="text-sm text-stone-500">Dono e gerente podem adicionar e remover pessoas. Só o dono mexe em outro dono e nas permissões de um gerente.</p>
      </div>

      {members.isLoading && <p className="text-sm text-stone-500">Carregando...</p>}
      {members.error && <p className="text-sm text-red-700">{errorMessage(members.error)}</p>}

      <ul className="divide-y divide-stone-100">
        {members.data?.map((m) => {
          const me = m.user_id === user?.id;
          const canEditThis = manage && (m.role !== "dono" || isOwner);
          // Permissões: o dono escolhe de todos; o gerente só de vaqueiros (e não as próprias).
          const canEditPerms = m.role !== "dono" && (isOwner || (manage && m.role === "vaqueiro" && !me));
          const aberto = abertoPerm === m.user_id;
          return (
            <li key={m.user_id} className="py-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-campo-100 text-sm font-semibold text-campo-800">
                {(m.full_name ?? "?").charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1 basis-[calc(100%-3rem)] sm:basis-0">
                <p className="truncate text-sm font-medium">
                  {m.full_name ?? "Sem nome"} {me && <span className="text-stone-400">(você)</span>}
                </p>
                <p className="text-xs text-stone-500">desde {new Date(m.created_at).toLocaleDateString("pt-BR")}</p>
                <p className="mt-0.5 text-xs text-stone-600">{resumoPermissoes(m.role, m.permissoes)}</p>
              </div>
              <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
              {canEditPerms && (
                <button
                  type="button"
                  className={`btn-ghost px-2 ${aberto ? "bg-stone-900/5" : ""}`}
                  title="O que esta pessoa vê e mexe"
                  aria-expanded={aberto}
                  onClick={() => setAbertoPerm(aberto ? null : m.user_id)}
                >
                  <SlidersHorizontal className="h-4 w-4" /> <span className="hidden sm:inline">Permissões</span>
                </button>
              )}
              {canEditThis ? (
                <select
                  className="input w-32"
                  value={m.role}
                  onChange={(e) => {
                    setError(null);
                    changeRole.mutate({ userId: m.user_id, role: e.target.value as FarmRole });
                  }}
                  aria-label={`Papel de ${m.full_name ?? "membro"}`}
                >
                  {(assignable.includes(m.role) ? assignable : [m.role, ...assignable]).map((r) => (
                    <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                  ))}
                </select>
              ) : (
                <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700">{ROLE_LABEL[m.role]}</span>
              )}
              {canEditThis && (
                <button
                  className="btn-danger px-2"
                  title="Remover da fazenda"
                  onClick={() => {
                    setError(null);
                    if (confirm(`Remover ${m.full_name ?? "esta pessoa"} da fazenda?`)) remove.mutate(m.user_id);
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              </div>
            </div>
            {aberto && (
              <EditarPermissoes
                farmId={farm.id}
                userId={m.user_id}
                role={m.role}
                permissoes={m.permissoes}
                onDone={() => {
                  setAbertoPerm(null);
                  qc.invalidateQueries({ queryKey: key });
                }}
              />
            )}
            </li>
          );
        })}
      </ul>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {manage && <AdicionarMembro farmId={farm.id} assignable={assignable} isOwner={isOwner} onAdded={() => qc.invalidateQueries({ queryKey: key })} />}
    </div>
  );
}

function AdicionarMembro({ farmId, assignable, isOwner, onAdded }: { farmId: string; assignable: FarmRole[]; isOwner: boolean; onAdded: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<FarmRole>("vaqueiro");
  const [perms, setPerms] = useState<Record<Area, Nivel>>(() => permissoesEfetivas("vaqueiro", null));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Dono não tem limite; gerente só o dono limita.
  const escolhePerms = role === "vaqueiro" || (role === "gerente" && isOwner);

  useEffect(() => setMsg(null), [email]);

  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("add_farm_member_by_email", {
        p_farm_id: farmId,
        p_email: email,
        p_role: role,
        p_permissoes: escolhePerms ? perms : null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setEmail("");
      setRole("vaqueiro");
      setPerms(permissoesEfetivas("vaqueiro", null));
      setMsg({ ok: true, text: "Pessoa adicionada." });
      onAdded();
    },
    onError: (e) => setMsg({ ok: false, text: errorMessage(e) }),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        add.mutate();
      }}
      className="space-y-2 border-t border-stone-100 pt-4"
    >
      <p className="text-sm font-medium">Adicionar pessoa</p>
      <p className="text-xs text-stone-500">A pessoa precisa já ter criado a conta com esse e-mail.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input type="email" className="input flex-1" placeholder="email@exemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <select
          className="input sm:w-36"
          value={role}
          onChange={(e) => {
            const r = e.target.value as FarmRole;
            setRole(r);
            setPerms(permissoesEfetivas(r, null));
          }}
        >
          {assignable.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
      </div>
      {escolhePerms ? (
        <div className="space-y-2 pt-2">
          <p className="text-sm font-medium">O que essa pessoa vai ver e mexer</p>
          <PermissoesEditor role={role} value={perms} onChange={setPerms} disabled={add.isPending} />
        </div>
      ) : (
        <p className="text-xs text-stone-500">{role === "dono" ? "O dono vê e mexe em tudo." : "As permissões de um gerente só o dono escolhe. Ele entra vendo e mexendo em tudo."}</p>
      )}
      <div>
        <button className="btn-primary" disabled={add.isPending}><UserPlus className="h-4 w-4" /> Adicionar</button>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-campo-700" : "text-red-700"}`}>{msg.text}</p>}
    </form>
  );
}

function Parametros() {
  const { current } = useFarm();
  const qc = useQueryClient();
  const farm = current!;
  const editable = canManageMembers(farm.role);
  const settings = useSettings();
  const [rend, setRend] = useState("");
  const [ua, setUa] = useState("");
  const [arroba, setArroba] = useState("");
  const [dias, setDias] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const br = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

  useEffect(() => {
    const s = settings.data ?? { ...DEFAULT_SETTINGS };
    setRend(br(s.rendimento_carcaca_pct));
    setUa(br(s.peso_ua_kg));
    setArroba(br(s.preco_arroba));
    setDias(br(s.dias_alerta_sanidade));
  }, [settings.data]);

  const save = useMutation({
    mutationFn: async () => {
      const row = {
        farm_id: farm.id,
        rendimento_carcaca_pct: parseNum(rend) ?? DEFAULT_SETTINGS.rendimento_carcaca_pct,
        peso_ua_kg: parseNum(ua) ?? DEFAULT_SETTINGS.peso_ua_kg,
        preco_arroba: parseNum(arroba),
        dias_alerta_sanidade: Math.trunc(parseNum(dias) ?? DEFAULT_SETTINGS.dias_alerta_sanidade),
      };
      const { error } = await supabase.from("farm_settings").upsert(row);
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["farm_settings"] });
      setMsg({ ok: true, text: "Parâmetros salvos." });
    },
    onError: (e) => setMsg({ ok: false, text: /check/i.test(String((e as Error).message)) ? "Algum valor está fora do limite: rendimento entre 30% e 75%, UA entre 200 e 1000 kg, alerta entre 1 e 120 dias." : errorMessage(e) }),
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }} className="card space-y-4">
      <div>
        <h2 className="font-semibold">Parâmetros do rebanho</h2>
        <p className="text-sm text-stone-500">Usados nos cálculos de arroba, lotação, valor do rebanho e alertas.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label">Rendimento de carcaça</label><NumInput value={rend} onChange={setRend} suffix="%" disabled={!editable} /><span className="mt-1 block text-xs text-stone-500">Com 50%, 1 @ = 30 kg vivos (300 kg = 10 @).</span></div>
        <div><label className="label">Peso de 1 UA</label><NumInput value={ua} onChange={setUa} suffix="kg" disabled={!editable} /></div>
        <div><label className="label">Preço da arroba (referência)</label><NumInput value={arroba} onChange={setArroba} suffix="R$/@" disabled={!editable} placeholder="Da região" /><span className="mt-1 block text-xs text-stone-500">Em branco, o Painel usa a arroba da região (Conab).</span></div>
        <div><label className="label">Avisar doses com antecedência de</label><NumInput value={dias} onChange={setDias} suffix="dias" disabled={!editable} /></div>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-campo-700" : "text-red-700"}`}>{msg.text}</p>}
      {editable ? <button className="btn-primary" disabled={save.isPending}>{save.isPending ? "Salvando..." : "Salvar parâmetros"}</button> : <p className="text-sm text-stone-500">Só o dono ou o gerente podem alterar.</p>}
    </form>
  );
}

function EditarPermissoes({
  farmId,
  userId,
  role,
  permissoes,
  onDone,
}: {
  farmId: string;
  userId: string;
  role: FarmRole;
  permissoes: FarmMember["permissoes"];
  onDone: () => void;
}) {
  const [perms, setPerms] = useState<Record<Area, Nivel>>(() => permissoesEfetivas(role, permissoes));
  const [err, setErr] = useState<string | null>(null);

  const salvar = useMutation({
    mutationFn: async (valor: Record<Area, Nivel> | null) => {
      const { error } = await supabase
        .from("farm_members")
        .update({ permissoes: valor })
        .eq("farm_id", farmId)
        .eq("user_id", userId)
        .select()
        .single();
      if (error) throw error;
    },
    onSuccess: onDone,
    onError: (e) => setErr(errorMessage(e)),
  });

  return (
    <div className="mt-3 space-y-3 rounded-lg bg-stone-50 p-3">
      <PermissoesEditor role={role} value={perms} onChange={setPerms} disabled={salvar.isPending} />
      {err && <p className="text-sm text-red-700">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={salvar.isPending} onClick={() => { setErr(null); salvar.mutate(perms); }}>
          {salvar.isPending ? "Salvando..." : "Salvar permissões"}
        </button>
        <button type="button" className="btn-ghost" disabled={salvar.isPending} onClick={onDone}>Cancelar</button>
        {permissoes && (
          <button
            type="button"
            className="btn-ghost ml-auto text-xs"
            disabled={salvar.isPending}
            onClick={() => { setErr(null); salvar.mutate(null); }}
            title={role === "gerente" ? "Gerente: vê e mexe em tudo" : "Vaqueiro: tudo menos financeiro e notas fiscais"}
          >
            Voltar ao padrão do papel
          </button>
        )}
      </div>
    </div>
  );
}
