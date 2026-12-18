import { useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Beef, CalendarClock, CircleAlert, HeartPulse, ListChecks, Package, Scale, Wallet } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { useAuth } from "@/auth/AuthProvider";
import { byId, useActiveAnimals, useFarmQuery, useLots, usePaddocks, useSettings, useStockBalance, useStockItems, DEFAULT_SETTINGS, type HealthEvent, type ReproEvent, type Task, type Transaction } from "@/lib/db";
import { useLotStats } from "@/lib/lotes";
import { addDays, diasEntre, fmtBRL, fmtData, fmtKg, fmtNum, hoje, relativo } from "@/lib/format";
import { CATEGORIAS, CATEGORIA_LABEL, arrobas, ehEquino } from "@/lib/pecuaria";
import { CotacaoArrobaPanel } from "@/components/CotacaoArroba";
import { useArrobaRegiao } from "@/lib/arroba";
import { Bars, EmptyState, Panel } from "@/components/ui";
import { useLocalStorage } from "@/lib/useLocalStorage";
import { buscarTudo } from "@/lib/buscarTudo";

interface Item {
  key: string;
  icon: ReactNode;
  tone: "perigo" | "alerta" | "neutro";
  texto: ReactNode;
  quando: string;
  to: string;
  ordem: number;
}

export function Inicio() {
  const { current } = useFarm();
  const { user } = useAuth();
  const pode = usePode();
  const gestor = pode.ver("financeiro");
  const [unidadePeso, setUnidadePeso] = useLocalStorage<"kg" | "t">("painel-unidade-peso", "kg");
  const firstName = (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0];
  const animais = useActiveAnimals();
  const lots = useLots();
  const paddocks = usePaddocks();
  const stockItems = useStockItems();
  const balance = useStockBalance();
  const settings = useSettings();
  const cfg = settings.data ?? DEFAULT_SETTINGS;
  const { stats, isLoading } = useLotStats();
  const arrobaRegiao = useArrobaRegiao(current?.id, `${current?.city ?? ""}|${current?.state ?? ""}`);
  // Preço para o valor do rebanho: o de Configurações, se houver; senão o da região (Conab).
  const precoRegiao = arrobaRegiao.data?.semanas?.[0]?.valor_arroba ?? null;
  const precoArroba = cfg.preco_arroba !== null ? Number(cfg.preco_arroba) : precoRegiao;

  const agenda = useFarmQuery<{ h: HealthEvent[]; r: ReproEvent[]; t: Task[] }>("painel", async (f) => {
    const [h, r, t] = await Promise.all([
      buscarTudo("Sanidade", () => supabase.from("health_events").select("*").eq("farm_id", f).not("proxima_dose", "is", null).gte("proxima_dose", addDays(hoje(), -60)).order("data", { ascending: false }), { teto: 2000 }),
      buscarTudo("Reprodução", () => supabase.from("repro_events").select("*").eq("farm_id", f).gte("data", addDays(hoje(), -400)).order("data", { ascending: false }), { teto: 5000 }),
      supabase.from("tasks").select("*").eq("farm_id", f).neq("status", "feita").lte("data_prevista", addDays(hoje(), 2)).order("data_prevista").limit(200),
    ]);
    const error = h.error || r.error || t.error;
    if (error) return { data: null, error };
    return { data: { h: h.data as HealthEvent[], r: r.data as ReproEvent[], t: t.data as Task[] }, error: null };
  });
  const contas = useFarmQuery<Transaction[]>("painel-contas", (f) => supabase.from("transactions").select("*").eq("farm_id", f).eq("pago", false).lte("vencimento", addDays(hoje(), 7)).order("vencimento").limit(50), [], gestor);
  const mes = useFarmQuery<Pick<Transaction, "tipo" | "valor">[]>("painel-mes", (f) => supabase.from("transactions").select("tipo, valor").eq("farm_id", f).gte("data", hoje().slice(0, 8) + "01"), [], gestor);

  const lotMap = byId(lots.data);
  const padMap = byId(paddocks.data);
  const animalBrinco = new Map((animais.data ?? []).map((a) => [a.id, a.brinco]));

  // Totais do rebanho
  const totais = useMemo(() => {
    let cabecas = 0, peso = 0, ganho = 0, comGmd = 0;
    for (const s of stats.values()) {
      cabecas += s.cabecas;
      if (s.pesoTotal) peso += s.pesoTotal;
      if (s.gmd !== null && s.cabecas > 0) { ganho += s.gmd * s.cabecas; comGmd += s.cabecas; }
    }
    const semLote = (animais.data ?? []).filter((a) => !a.lot_id).length;
    return { cabecas: cabecas + semLote, peso, gmd: comGmd ? ganho / comGmd : null, semLote };
  }, [stats, animais.data]);

  const porCategoria = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of animais.data ?? []) m.set(a.categoria, (m.get(a.categoria) ?? 0) + 1);
    const semBrinco = (lots.data ?? []).reduce((s, l) => s + l.cabecas_sem_brinco, 0);
    return [
      ...CATEGORIAS.filter((c) => m.get(c)).map((c) => ({ label: CATEGORIA_LABEL[c], value: m.get(c)!, tone: "pasto" as const })),
      ...(semBrinco ? [{ label: "Sem brinco", value: semBrinco, tone: "ouro" as const }] : []),
    ];
  }, [animais.data, lots.data]);

  // Machos x fêmeas do rebanho todo (bovinos com brinco; cabeças sem brinco não têm sexo)
  const porSexo = useMemo(() => {
    let machos = 0, femeas = 0, equinos = 0;
    for (const a of animais.data ?? []) {
      if (ehEquino(a.categoria)) equinos++;
      else if (a.sexo === "M") machos++;
      else if (a.sexo === "F") femeas++;
    }
    const semBrinco = (lots.data ?? []).reduce((s, l) => s + l.cabecas_sem_brinco, 0);
    return { machos, femeas, equinos, semBrinco };
  }, [animais.data, lots.data]);

  // "O que fazer hoje"
  const itens = useMemo(() => {
    const out: Item[] = [];
    const h = hoje();
    if (agenda.data) {
      const ultima = new Map<string, HealthEvent>();
      for (const e of agenda.data.h) {
        const k = `${e.animal_id ?? e.lot_id}|${e.produto.trim().toLowerCase()}`;
        if (!ultima.has(k)) ultima.set(k, e);
      }
      for (const e of ultima.values()) {
        if (!e.proxima_dose || e.proxima_dose > addDays(h, cfg.dias_alerta_sanidade)) continue;
        const d = diasEntre(h, e.proxima_dose);
        const alvo = e.lot_id ? `lote ${lotMap.get(e.lot_id)?.nome ?? ""}` : `animal ${animalBrinco.get(e.animal_id!) ?? ""}`;
        out.push({ key: `h${e.id}`, icon: <CalendarClock className="h-4 w-4" />, tone: d < 0 ? "perigo" : d <= 3 ? "alerta" : "neutro", texto: <>{e.produto} no {alvo}</>, quando: d < 0 ? (d === -1 ? "atrasada 1 dia" : `atrasada ${-d} dias`) : relativo(e.proxima_dose), to: "/manejo", ordem: d });
      }
      const ultRepro = new Map<string, ReproEvent>();
      for (const r of agenda.data.r) if (!ultRepro.has(r.animal_id)) ultRepro.set(r.animal_id, r);
      for (const r of ultRepro.values()) {
        if (!r.previsao_parto || (r.tipo === "diagnostico" && r.resultado !== "prenhe")) continue;
        const d = diasEntre(h, r.previsao_parto);
        if (d > 15 || d < -30) continue;
        out.push({ key: `r${r.id}`, icon: <HeartPulse className="h-4 w-4" />, tone: d <= 3 ? "alerta" : "neutro", texto: <>Parto previsto da {animalBrinco.get(r.animal_id) ?? "vaca"}</>, quando: relativo(r.previsao_parto), to: `/animais/${r.animal_id}`, ordem: d + 0.5 });
      }
      for (const t of agenda.data.t) {
        const d = diasEntre(h, t.data_prevista!);
        out.push({ key: `t${t.id}`, icon: <ListChecks className="h-4 w-4" />, tone: d < 0 ? "perigo" : t.prioridade === "alta" ? "alerta" : "neutro", texto: t.titulo, quando: d < 0 ? (d === -1 ? "atrasada 1 dia" : `atrasada ${-d} dias`) : relativo(t.data_prevista!), to: "/tarefas", ordem: d });
      }
    }
    const bal = new Map((balance.data ?? []).map((b) => [b.item_id, Number(b.saldo)]));
    for (const i of stockItems.data ?? []) {
      if (!i.ativo || !(i.estoque_minimo > 0)) continue;
      const s = bal.get(i.id) ?? 0;
      if (s <= i.estoque_minimo) out.push({ key: `s${i.id}`, icon: <Package className="h-4 w-4" />, tone: s <= 0 ? "perigo" : "alerta", texto: <>Repor {i.nome}</>, quando: `${fmtNum(s, 1)} ${i.unidade} em estoque`, to: "/estoque", ordem: 1 });
    }
    for (const l of lots.data ?? []) {
      const s = stats.get(l.id);
      if (!s || s.cabecas === 0) continue;
      const dias = s.ultimaPesagem ? diasEntre(s.ultimaPesagem, h) : null;
      if (dias === null || dias > 60) out.push({ key: `p${l.id}`, icon: <Scale className="h-4 w-4" />, tone: "neutro", texto: <>Pesar o lote {l.nome}</>, quando: dias === null ? "nunca pesado" : `última há ${dias} dias`, to: `/lotes/${l.id}`, ordem: 5 });
    }
    for (const t of contas.data ?? []) {
      const d = diasEntre(h, t.vencimento!);
      out.push({ key: `c${t.id}`, icon: <Wallet className="h-4 w-4" />, tone: d < 0 ? "perigo" : "alerta", texto: <>{t.descricao} · {fmtBRL(Number(t.valor))}</>, quando: d < 0 ? `venceu ${fmtData(t.vencimento)}` : `vence ${relativo(t.vencimento!)}`, to: "/financeiro", ordem: d });
    }
    return out.sort((a, b) => a.ordem - b.ordem);
  }, [agenda.data, balance.data, stockItems.data, lots.data, stats, contas.data, cfg.dias_alerta_sanidade, lotMap, animalBrinco]);

  const rec = (mes.data ?? []).filter((t) => t.tipo === "receita").reduce((s, t) => s + Number(t.valor), 0);
  const desp = (mes.data ?? []).filter((t) => t.tipo === "despesa").reduce((s, t) => s + Number(t.valor), 0);
  const arr = arrobas(totais.peso || null, cfg.rendimento_carcaca_pct);
  const vazio = !isLoading && !animais.isLoading && totais.cabecas === 0 && (lots.data?.length ?? 0) === 0;
  const dataHoje = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm text-stone-500">{firstName ? `Olá, ${firstName}. ` : ""}Hoje é {dataHoje}.</p>
          <h1 className="titulo-app">{current?.name}</h1>
        </div>
        {(current?.city || current?.state) && <p className="text-sm text-stone-500">{[current.city, current.state].filter(Boolean).join(" / ")}</p>}
      </div>

      {vazio ? (
        <Panel>
          <EmptyState
            icon={<Beef className="h-10 w-10" />}
            title="Comece pelo rebanho"
            text="Crie os lotes, registre a entrada dos animais (com brinco ou só a quantidade) e lance as pesagens. O painel passa a mostrar o que fazer a cada dia."
            action={<div className="flex flex-wrap justify-center gap-2"><Link to="/lotes" className="btn-primary">Criar lotes</Link><Link to="/animais" className="btn-secondary">Cadastrar animais</Link></div>}
          />
        </Panel>
      ) : (
        <>
          {/* Faixa principal: o rebanho em números */}
          <section className="overflow-hidden rounded-xl bg-black text-cal">
            <div className="grid gap-px bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
              <Numero label="Cabeças" valor={totais.cabecas.toLocaleString("pt-BR")} sub={`em ${lots.data?.length ?? 0} lotes${totais.semLote ? ` · ${totais.semLote} sem lote` : ""}`} destaque />
              <Numero label="GMD médio do rebanho" valor={totais.gmd !== null ? `${fmtNum(totais.gmd, 3)} kg` : "—"} sub="ponderado pelas cabeças de cada lote" />
              <Numero
                label="Peso vivo total"
                acao={
                  <div className="flex rounded-md bg-white/10 p-0.5 text-[11px]" role="group" aria-label="Unidade do peso">
                    {(["kg", "t"] as const).map((u) => (
                      <button key={u} type="button" aria-pressed={unidadePeso === u} onClick={() => setUnidadePeso(u)}
                        className={`rounded px-1.5 py-0.5 leading-none ${unidadePeso === u ? "bg-cal text-carvao" : "text-stone-400 hover:text-cal"}`}>
                        {u}
                      </button>
                    ))}
                  </div>
                }
                valor={totais.peso ? (unidadePeso === "t" ? `${fmtNum(totais.peso / 1000, 1)} t` : `${fmtNum(totais.peso, 0)} kg`) : "—"} sub={totais.peso && totais.cabecas ? `${fmtKg(totais.peso / totais.cabecas, 0)} por cabeça` : "lance pesagens"} />
              <Numero label="Arrobas no Pasto" valor={arr ? `${fmtNum(arr, 0)} @` : "—"} sub={arr && precoArroba ? `${fmtBRL(arr * precoArroba)} a ${fmtBRL(precoArroba)}/@${cfg.preco_arroba === null ? " (região)" : ""}` : `${fmtNum(cfg.rendimento_carcaca_pct, 0)}% de rendimento`} />
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.35fr_1fr]">
            <Panel title="O que fazer" flush actions={<span className="text-xs text-stone-500">{itens.length ? `${itens.length} ${itens.length === 1 ? "item" : "itens"}` : ""}</span>}>
              {itens.length === 0 ? (
                <EmptyState icon={<CircleAlert className="h-8 w-8" />} title="Nada pendente" text="Doses vencendo, partos, tarefas, estoque baixo e lotes sem pesagem aparecem aqui." />
              ) : (
                <ul className="divide-y divide-stone-100">
                  {itens.slice(0, 12).map((i) => (
                    <li key={i.key}>
                      <Link to={i.to} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-cal/60">
                        <span className={i.tone === "perigo" ? "text-red-700" : i.tone === "alerta" ? "text-amber-700" : "text-stone-400"}>{i.icon}</span>
                        <span className="min-w-0 flex-1 truncate">{i.texto}</span>
                        <span className={`shrink-0 text-xs ${i.tone === "perigo" ? "font-medium text-red-700" : "text-stone-500"}`}>{i.quando}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <div className="space-y-6">
              <CotacaoArrobaPanel q={arrobaRegiao} />
              <Panel title="Machos e fêmeas" actions={<Link to="/animais" className="text-xs text-stone-500 hover:text-stone-800">animais</Link>}>
                <MachosFemeas {...porSexo} />
              </Panel>
              <Panel title="Composição do rebanho" actions={<Link to="/relatorios" className="text-xs text-stone-500 hover:text-stone-800">relatórios</Link>}>
                {porCategoria.length ? <Bars rows={porCategoria} /> : <p className="text-sm text-stone-500">Sem animais cadastrados.</p>}
              </Panel>
              {gestor && (
                <Panel title="Financeiro do mês" actions={<Link to="/financeiro" className="text-xs text-stone-500 hover:text-stone-800">abrir</Link>}>
                  <dl className="space-y-2 text-sm">
                    <div className="flex items-baseline justify-between gap-3"><dt className="text-stone-500">Receitas</dt><dd className="numero-sm text-[#3f6a1f]">{fmtBRL(rec)}</dd></div>
                    <div className="flex items-baseline justify-between gap-3"><dt className="text-stone-500">Despesas</dt><dd className="numero-sm text-stone-900">{fmtBRL(desp)}</dd></div>
                    <div className="flex items-baseline justify-between gap-3 border-t border-stone-200 pt-2"><dt className="font-medium text-stone-700">Saldo</dt><dd className={`numero text-xl ${rec - desp < 0 ? "text-red-700" : "text-[#3f6a1f]"}`}>{fmtBRL(rec - desp)}</dd></div>
                  </dl>
                </Panel>
              )}
            </div>
          </div>

          <Panel title="Lotes" flush actions={<Link to="/lotes" className="text-xs text-stone-500 hover:text-stone-800">ver todos</Link>}>
            <ul className="divide-y divide-stone-100">
              {(lots.data ?? []).slice(0, 8).map((l) => {
                const s = stats.get(l.id);
                const pad = l.paddock_id ? padMap.get(l.paddock_id) : null;
                return (
                  <li key={l.id}>
                    <Link to={`/lotes/${l.id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm hover:bg-cal/60 sm:grid-cols-[1.2fr_5rem_6rem_6rem_1fr]">
                      <span className="font-medium">{l.nome}</span>
                      <span className="numero-sm text-right">{s?.cabecas ?? 0} cab.</span>
                      <span className="hidden text-right text-stone-600 sm:block">{fmtKg(s?.pesoMedio, 0)}</span>
                      <span className={`hidden text-right sm:block ${(s?.gmd ?? 0) < 0 ? "text-red-700" : "text-stone-600"}`}>{s?.gmd !== null && s?.gmd !== undefined ? `${fmtNum(s.gmd, 2)} kg/d` : "—"}</span>
                      <span className="col-span-2 truncate text-stone-500 sm:col-span-1 sm:text-right">{pad ? `${pad.nome}${l.paddock_desde ? `, ${diasEntre(l.paddock_desde, hoje())} dias` : ""}` : "sem Pasto"}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}

function Numero({ label, valor, sub, destaque, acao }: { label: string; valor: string; sub?: string; destaque?: boolean; acao?: ReactNode }) {
  return (
    <div className="bg-black px-5 py-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-stone-400">{label}</p>
        {acao}
      </div>
      <p className={`numero mt-1 ${destaque ? "text-5xl text-ouro-claro" : valor.length > 10 ? "text-2xl" : "text-3xl"}`}>{valor}</p>
      {sub && <p className="mt-1.5 text-xs text-stone-400">{sub}</p>}
    </div>
  );
}

function MachosFemeas({ machos, femeas, equinos, semBrinco }: { machos: number; femeas: number; equinos: number; semBrinco: number }) {
  const total = machos + femeas;
  if (!total) return <p className="text-sm text-stone-500">Nenhum bovino com brinco cadastrado.</p>;
  const linhas = [
    { label: "Machos", n: machos, cor: "bg-carvao" },
    { label: "Fêmeas", n: femeas, cor: "bg-ouro" },
  ];
  const notas = [
    semBrinco ? `${semBrinco.toLocaleString("pt-BR")} sem brinco (sexo não informado)` : null,
    equinos ? `${equinos} ${equinos === 1 ? "equino" : "equinos"} fora da conta` : null,
  ].filter(Boolean);
  return (
    <div className="space-y-2.5">
      {linhas.map((l) => {
        const pct = (l.n / total) * 100;
        return (
          <div key={l.label} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 text-sm">
            <span className="text-stone-600">{l.label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-stone-100">
              <span className={`block h-full rounded-full ${l.cor}`} style={{ width: `${pct}%` }} />
            </span>
            <span className="w-24 text-right tabular-nums">
              <span className="numero-sm">{l.n.toLocaleString("pt-BR")}</span>
              <span className="ml-1.5 text-xs text-stone-500">{fmtNum(pct, 0)}%</span>
            </span>
          </div>
        );
      })}
      <p className="text-xs text-stone-500">
        {total.toLocaleString("pt-BR")} bovinos no rebanho todo{notas.length ? ` · ${notas.join(" · ")}` : ""}
      </p>
    </div>
  );
}
