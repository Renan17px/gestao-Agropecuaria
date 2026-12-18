// Tela Rotação: qual Pasto usar a seguir, por quantos dias e quando voltar.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, ChevronDown, CloudOff, FlaskConical, Info, MoveRight, Plus, Satellite, SlidersHorizontal, Sprout, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm, usePode } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, run, useFarmMutation, useLots, useMembers, useSettings, type Lot } from "@/lib/db";
import { useLotStats } from "@/lib/lotes";
import { addDays, diasEntre, fmtData, fmtDataCurta, fmtNum, hoje, relativo } from "@/lib/format";
import { lotacao, unidadesAnimais } from "@/lib/pecuaria";
import { usePaddocks as usePaddocksGeo } from "@/mapa/data/paddocks";
import { formatNdvi } from "@/mapa/ndvi";
import { Badge, EmptyState, ErrorNote, Loading, PageHeader, Panel, Stat, Table, Tabs, confirmar } from "@/components/ui";
import {
  CONFIANCA_LABEL,
  LEITURA_LABEL,
  capimChave,
  estimarMassa,
  grauConfianca,
  historicoOcupacao,
  leituraModulo,
  planejarRotacao,
  sugerirModulo,
  uaHaSuportada,
  ultimaSaida,
  calibracaoValida,
  type Calibracao,
  type Candidato,
  type Confianca,
  type LoteRotacao,
  type ModuloRotacao,
  type PlanoLote,
  type Sugestao,
} from "./calculos";
import { METODO_LABEL, useCalibracoes, useMedicoes, usePlanos, useRegras, useTrocasDeModulo, useVigorModulos, type RotationPlan } from "./dados";
import { MedicaoModal, MoverModal, ParametrosModal, PlanoModal, retratoDoCandidato, type PlanoAlvo } from "./modais";
import { Timeline } from "./Timeline";
import { QuemFez } from "@/components/QuemFez";

type Aba = "movimentos" | "linha" | "modulos" | "medicoes" | "historico";

const kgHa = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n).toLocaleString("pt-BR")} kg MS/ha`);
const faixa = (min: number | null | undefined, max: number | null | undefined) =>
  min == null || max == null ? "" : `${Math.round(min).toLocaleString("pt-BR")} a ${Math.round(max).toLocaleString("pt-BR")}`;

const STATUS_PLANO: Record<RotationPlan["status"], { label: string; tone: "ouro" | "pasto" | "neutro" | "perigo" }> = {
  pendente: { label: "Sugestão a decidir", tone: "ouro" },
  aceito: { label: "Planejado", tone: "pasto" },
  ignorado: { label: "Ignorado", tone: "neutro" },
  executado: { label: "Executado", tone: "pasto" },
  cancelado: { label: "Cancelado", tone: "neutro" },
};

export default function RotacaoPage() {
  const { current } = useFarm();
  const pode = usePode();
  const gestor = canManageMembers(current?.role) && pode.editar("pastos");
  const H = hoje();

  const { regras, linhas, semTabela, error: regrasErro } = useRegras();
  const settings = useSettings();
  const pesoUa = Number(settings.data?.peso_ua_kg ?? 450);
  const geo = usePaddocksGeo(current?.id);
  const lots = useLots();
  const { stats, isLoading: statsLoading } = useLotStats();
  const planosQ = usePlanos();
  const trocas = useTrocasDeModulo();
  const calibQ = useCalibracoes();
  const medicoes = useMedicoes();
  const membros = useMembers();
  const vigor = useVigorModulos(geo.data, regras.pct_min_pixels_validos);

  const [aba, setAba] = useState<Aba>("movimentos");
  const [planoAlvo, setPlanoAlvo] = useState<PlanoAlvo | null>(null);
  const [mover, setMover] = useState<RotationPlan | null>(null);
  const [parametros, setParametros] = useState(false);
  const [medicao, setMedicao] = useState<{ paddockId: string | null } | null>(null);

  const planos = useMemo(() => (semTabela ? [] : planosQ.data ?? []), [planosQ.data, semTabela]);
  const abertos = useMemo(() => planos.filter((p) => p.status === "pendente" || p.status === "aceito"), [planos]);
  const abertoPorLote = useMemo(() => new Map(abertos.map((p) => [p.lot_id, p])), [abertos]);
  const lotMap = useMemo(() => byId(lots.data), [lots.data]);
  const nomeLote = useCallback((id: string) => lotMap.get(id)?.nome ?? "Lote encerrado", [lotMap]);
  const modsGeo = useMemo(() => geo.data ?? [], [geo.data]);
  const modMap = useMemo(() => byId(modsGeo), [modsGeo]);
  const calibPorChave = useMemo(() => new Map((calibQ.data ?? []).map((c) => [c.capim_chave, c])), [calibQ.data]);

  const ocupacoes = useMemo(() => historicoOcupacao(trocas.data ?? [], lots.data ?? []), [trocas.data, lots.data]);
  const saidas = useMemo(() => ultimaSaida(ocupacoes), [ocupacoes]);

  // Pastos com estimativa de massa a partir da imagem mais recente válida.
  const modulos: ModuloRotacao[] = useMemo(
    () =>
      modsGeo.map((p) => {
        const v = vigor.porModulo.get(p.id);
        const massa = v ? estimarMassa(v.ndvi, regras, calibPorChave.get(capimChave(p.tipo_capim))) : null;
        const ocupante = (lots.data ?? []).find((l) => l.paddock_id === p.id);
        return {
          id: p.id,
          nome: p.nome,
          areaHa: Number(p.area_ha),
          status: p.status,
          ocupadoPor: ocupante?.nome ?? null,
          reservadoPara: null,
          ultimaSaida: ocupante ? null : saidas.get(p.id) ?? null,
          estimativa: v && massa ? { massa, ndvi: v.ndvi, dataImagem: v.data, validPct: v.validPct } : null,
        };
      }),
    [modsGeo, vigor.porModulo, regras, calibPorChave, lots.data, saidas],
  );

  const lotesRot: LoteRotacao[] = useMemo(
    () =>
      (lots.data ?? []).map((l) => {
        const s = stats.get(l.id);
        return {
          id: l.id,
          nome: l.nome,
          sistema: l.sistema,
          paddockId: l.paddock_id,
          paddockDesde: l.paddock_desde,
          cabecas: s?.cabecas ?? 0,
          pesoTotalKg: s?.pesoTotal ?? null,
          planoAbertoModulo: abertoPorLote.get(l.id)?.paddock_id ?? null,
        };
      }),
    [lots.data, stats, abertoPorLote],
  );

  const plano = useMemo(() => planejarRotacao(lotesRot, modulos, regras, H), [lotesRot, modulos, regras, H]);

  // Candidatos para um lote numa data (janela de ajuste/planejamento manual).
  const candidatosDe = useCallback(
    (lotId: string, entrada: string): Sugestao | null => {
      const l = lotesRot.find((x) => x.id === lotId);
      if (!l) return null;
      const reservas = new Map(abertos.filter((p) => p.lot_id !== lotId).map((p) => [p.paddock_id, nomeLote(p.lot_id)]));
      const visao = modulos.map((m) => ({ ...m, reservadoPara: reservas.get(m.id) ?? null }));
      return sugerirModulo(visao, { entrada, hoje: H, pesoTotalKg: l.pesoTotalKg, moduloAtual: l.paddockId }, regras);
    },
    [lotesRot, abertos, modulos, regras, H, nomeLote],
  );

  // Quando a saída se aproxima, a sugestão é gravada como "pendente" para a
  // equipe decidir (aceitar, ajustar ou ignorar). Só depois do satélite carregar.
  const gravando = useRef(new Set<string>());
  const gravarSugestao = useFarmMutation(async (p: PlanoLote, farmId) => {
    const s = p.sugestao!;
    await supabase.from("rotation_plans").insert({
      farm_id: farmId,
      lot_id: p.lote.id,
      paddock_id: s.escolhido!.modulo.id,
      entrada_prevista: s.entrada,
      saida_prevista: s.saida,
      origem: "sugestao",
      status: "pendente",
      ...retratoDoCandidato(s.escolhido, s.regra),
    });
    // Conflito (outra pessoa gravou ao mesmo tempo) não é erro: a lista recarrega.
  });
  useEffect(() => {
    if (semTabela || vigor.carregando || planosQ.isLoading || !planosQ.data || statsLoading) return;
    for (const p of plano) {
      if (!p.hora || !p.sugestao?.escolhido || abertoPorLote.has(p.lote.id) || gravando.current.has(p.lote.id)) continue;
      const desde = p.lote.paddockDesde ?? "0000-00-00";
      const ignorada = planos.some((x) => x.lot_id === p.lote.id && x.status === "ignorado" && x.created_at.slice(0, 10) >= desde);
      if (ignorada) continue;
      gravando.current.add(p.lote.id);
      gravarSugestao.mutate(p);
    }
  }, [plano, semTabela, vigor.carregando, planosQ.isLoading, planosQ.data, statsLoading, abertoPorLote, planos, gravarSugestao]);

  const decidir = useFarmMutation(async ({ id, status }: { id: string; status: "aceito" | "ignorado" | "cancelado" }) => {
    await run(supabase.from("rotation_plans").update({ status }).eq("id", id));
  });
  const ignorarSugestao = useFarmMutation(async (p: PlanoLote, farmId) => {
    const s = p.sugestao!;
    await run(
      supabase.from("rotation_plans").insert({
        farm_id: farmId,
        lot_id: p.lote.id,
        paddock_id: s.escolhido!.modulo.id,
        entrada_prevista: s.entrada,
        saida_prevista: s.saida,
        origem: "sugestao",
        status: "ignorado",
        ...retratoDoCandidato(s.escolhido, s.regra),
      }),
    );
  });
  const aceitarSugestao = useFarmMutation(async (p: PlanoLote, farmId) => {
    const s = p.sugestao!;
    await run(
      supabase.from("rotation_plans").insert({
        farm_id: farmId,
        lot_id: p.lote.id,
        paddock_id: s.escolhido!.modulo.id,
        entrada_prevista: s.entrada,
        saida_prevista: s.saida,
        origem: "sugestao",
        status: "aceito",
        ...retratoDoCandidato(s.escolhido, s.regra),
      }),
    );
  });
  const apagarMedicao = useFarmMutation(async (id: string) => {
    await run(supabase.from("forage_samples").delete().eq("id", id));
  });
  const erroAcao = decidir.error || ignorarSugestao.error || aceitarSugestao.error || apagarMedicao.error;

  const carregando = geo.isLoading || lots.isLoading || statsLoading;
  if (carregando) return <Loading />;

  const noPasto = plano.filter((p) => p.situacao !== "confinamento");
  const fora = plano.filter((p) => p.situacao === "confinamento" || p.situacao === "sem_animais");
  const saidasSemana = plano.filter((p) => p.ocupacao && p.ocupacao.dias <= 7).length;
  const prontos = modulos.filter((m) => {
    const c = sugerirModulo([m], { entrada: H, hoje: H, pesoTotalKg: null, moduloAtual: null }, regras).escolhido;
    return !!c;
  }).length;
  const emDescanso = modulos.filter((m) => !m.ocupadoPor && m.status === "ativo").length;
  const saidaPrevistaPorModulo = new Map(plano.filter((p) => p.ocupacao && p.lote.paddockId).map((p) => [p.lote.paddockId!, p.ocupacao!.saidaPrevista]));

  const ordenados = [...noPasto].sort((a, b) => urg(a) - urg(b));
  const nomeModulo = (id: string | null) => (id ? modMap.get(id)?.nome ?? "Pasto apagado" : "—");
  const abrirPlano = (p: PlanoLote, extra: Partial<PlanoAlvo>) => setPlanoAlvo({ lote: lotMap.get(p.lote.id) ?? null, pesoTotalKg: p.lote.pesoTotalKg, ...extra });

  const capinsUsados = new Set(modsGeo.map((m) => capimChave(m.tipo_capim)));
  const calibradas = [...capinsUsados].filter((k) => calibracaoValida(calibPorChave.get(k), regras)).length;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Rotação"
        description="Qual Pasto usar a seguir, por quantos dias e quando voltar. Massa, lotação e dias vêm do vigor medido pelo satélite: são estimativas, sempre com faixa e grau de confiança."
        actions={
          <>
            <button className="btn-primary" onClick={() => setPlanoAlvo({ lote: null })} disabled={semTabela}><Plus className="h-4 w-4" /> Planejar movimento</button>
            <button className="btn-secondary" onClick={() => setMedicao({ paddockId: null })} disabled={semTabela}><FlaskConical className="h-4 w-4" /> Medição de campo</button>
            <button className="btn-ghost px-2.5" onClick={() => setParametros(true)} title="Parâmetros da rotação" disabled={semTabela}><SlidersHorizontal className="h-4 w-4" /></button>
          </>
        }
      />

      {semTabela && (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          O banco ainda não tem as tabelas da rotação. As estimativas abaixo usam os parâmetros padrão; planos, medições e parâmetros ficam disponíveis depois que a atualização do banco for aplicada.
        </p>
      )}
      {!semTabela && <ErrorNote error={regrasErro || planosQ.error || calibQ.error} />}
      <ErrorNote error={erroAcao} />

      <FonteSatelite vigor={vigor} calibradas={calibradas} capins={capinsUsados.size} />

      {modsGeo.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Sprout className="h-8 w-8" />}
            title="Nenhum Pasto desenhado"
            text="A rotação precisa dos Pastos com o contorno no mapa para ler o vigor do satélite."
            action={<Link to="/mapa" className="btn-primary">Desenhar Pastos</Link>}
          />
        </Panel>
      ) : (
        <>
          <Panel className="mb-5">
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
              <Stat label="Lotes no Pasto" value={noPasto.length.toLocaleString("pt-BR")} sub={`${plano.filter((p) => p.situacao === "sem_modulo").length} sem Pasto`} />
              <Stat label="Saídas em 7 dias" value={saidasSemana.toLocaleString("pt-BR")} sub="pela massa estimada" tone={saidasSemana ? "ouro" : undefined} />
              <Stat label="Pastos prontos" value={prontos.toLocaleString("pt-BR")} sub="massa e descanso no alvo" tone="pasto" />
              <Stat label="Pastos vazios" value={emDescanso.toLocaleString("pt-BR")} sub={`de ${modulos.length} Pastos`} />
            </div>
          </Panel>

          <Tabs
            value={aba}
            onChange={setAba}
            tabs={[
              { id: "movimentos", label: "Próximos movimentos", count: abertos.length || undefined },
              { id: "linha", label: "Linha do tempo" },
              { id: "modulos", label: "Pastos", count: modulos.length },
              { id: "medicoes", label: "Medições de campo", count: medicoes.data?.length || undefined },
              { id: "historico", label: "Histórico" },
            ]}
          />

          {aba === "movimentos" && (
            <div className="space-y-4">
              {ordenados.length === 0 && (
                <Panel>
                  <EmptyState title="Nenhum lote no Pasto" text="Cadastre lotes no sistema de Pasto para planejar a rotação." action={<Link to="/lotes" className="btn-secondary livre">Ir para lotes</Link>} />
                </Panel>
              )}
              {ordenados.map((p) => (
                <LoteCard
                  key={p.lote.id}
                  p={p}
                  regras={regras}
                  hoje={H}
                  aberto={abertoPorLote.get(p.lote.id) ?? null}
                  modulo={p.lote.paddockId ? modulos.find((m) => m.id === p.lote.paddockId) ?? null : null}
                  nomeModulo={nomeModulo}
                  semTabela={semTabela}
                  ocupado={decidir.isPending || ignorarSugestao.isPending || aceitarSugestao.isPending}
                  onAceitarPlano={(id) => decidir.mutate({ id, status: "aceito" })}
                  onIgnorarPlano={(id) => confirmar("Ignorar esta sugestão? Ela não volta para este lote até ele mudar de Pasto.") && decidir.mutate({ id, status: "ignorado" })}
                  onCancelarPlano={(id) => confirmar("Cancelar o movimento planejado?") && decidir.mutate({ id, status: "cancelado" })}
                  onAjustarPlano={(pl) => abrirPlano(p, { plano: pl })}
                  onMover={(pl) => setMover(pl)}
                  onAceitarSugestao={() => aceitarSugestao.mutate(p)}
                  onAjustarSugestao={() => abrirPlano(p, { sugestao: p.sugestao })}
                  onIgnorarSugestao={() => ignorarSugestao.mutate(p)}
                  onPlanejar={() => abrirPlano(p, {})}
                />
              ))}
              {fora.length > 0 && (
                <p className="text-sm text-stone-500">
                  Fora da rotação: {fora.map((p) => `${p.lote.nome} (${p.situacao === "confinamento" ? "confinamento" : "sem animais"})`).join(", ")}.
                </p>
              )}
            </div>
          )}

          {aba === "linha" && (
            <Panel title="Entrada e saída por Pasto" actions={<span className="text-xs text-stone-500">60 dias para trás, 45 para frente</span>}>
              <Timeline
                linhas={modsGeo.map((m) => {
                  const s = saidas.get(m.id);
                  const vazio = !modulos.find((x) => x.id === m.id)?.ocupadoPor;
                  return { id: m.id, nome: m.nome, prontoEm: vazio && s ? addDays(s, regras.dias_descanso_min) : null };
                })}
                ocupacoes={ocupacoes}
                planos={abertos}
                saidaPrevista={saidaPrevistaPorModulo}
                nomeLote={nomeLote}
                hoje={H}
              />
            </Panel>
          )}

          {aba === "modulos" && (
            <ModulosTabela modulos={modulos} geo={modsGeo} lots={lots.data ?? []} stats={stats} pesoUa={pesoUa} regras={regras} hoje={H} vigor={vigor} saidaPrevista={saidaPrevistaPorModulo} />
          )}

          {aba === "medicoes" && (
            <MedicoesTab
              medicoes={medicoes.data ?? []}
              calibracoes={calibQ.data ?? []}
              modulos={modsGeo}
              regras={regras}
              gestor={gestor}
              semTabela={semTabela}
              onNova={() => setMedicao({ paddockId: null })}
              onApagar={(id) => confirmar("Apagar esta medição? A reta da fazenda é recalculada.") && apagarMedicao.mutate(id)}
            />
          )}

          {aba === "historico" && (
            <HistoricoTab planos={planos.filter((p) => p.status !== "pendente" && p.status !== "aceito")} nomeLote={nomeLote} nomeModulo={nomeModulo} membros={membros.data ?? []} />
          )}
        </>
      )}

      <PlanoModal alvo={planoAlvo} onClose={() => setPlanoAlvo(null)} lotes={(lots.data ?? []).filter((l) => l.sistema !== "confinamento")} candidatosDe={candidatosDe} regras={regras} />
      <MoverModal plano={mover} nomeLote={mover ? nomeLote(mover.lot_id) : ""} nomeModulo={mover ? nomeModulo(mover.paddock_id) : ""} onClose={() => setMover(null)} />
      <ParametrosModal open={parametros} onClose={() => setParametros(false)} linhas={linhas} pesoUa={pesoUa} podeEditar={gestor && !semTabela} />
      <MedicaoModal open={!!medicao} onClose={() => setMedicao(null)} inicial={medicao?.paddockId} modulos={modsGeo} vigor={vigor} pctMin={regras.pct_min_pixels_validos} />
    </div>
  );
}

const urg = (p: PlanoLote) => (p.situacao === "sem_modulo" ? -2 : p.ocupacao ? p.ocupacao.dias : p.situacao === "sem_imagem" ? 500 : 900);

// ---------------------------------------------------------------------------
// De onde vem o vigor
// ---------------------------------------------------------------------------
function FonteSatelite({ vigor, calibradas, capins }: { vigor: ReturnType<typeof useVigorModulos>; calibradas: number; capins: number }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-stone-600">
      <span className="flex items-center gap-1.5">
        <Satellite className="h-4 w-4 text-campo-600" />
        {vigor.fonte === "simulado" ? "Vigor simulado (demonstração)" : "Sentinel-2, imagens de 10 m"}
        {vigor.ultimaPassagem && <> · última passagem usada {fmtData(vigor.ultimaPassagem)}</>}
      </span>
      {vigor.carregando && (
        <span className="text-stone-500">
          Lendo imagens{vigor.total ? ` (${vigor.prontas} de ${vigor.total})` : ""}… a primeira vez leva alguns segundos.
        </span>
      )}
      {vigor.erro != null && !vigor.carregando && (
        <span className="flex items-center gap-1.5 text-amber-800"><CloudOff className="h-4 w-4" /> Não foi possível ler todas as imagens agora; os números usam o que carregou.</span>
      )}
      <span>
        Massa: {calibradas > 0 ? `reta da fazenda em ${calibradas} de ${capins} capins, genérica nos outros` : "reta genérica (sem medição de campo ainda)"}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cartão de cada lote
// ---------------------------------------------------------------------------
function ConfiancaBadge({ c }: { c: Confianca | null | undefined }) {
  if (!c) return null;
  return <span className="whitespace-nowrap"><Badge tone={c === "alta" ? "pasto" : c === "media" ? "ouro" : "alerta"}>Confiança {CONFIANCA_LABEL[c].toLowerCase()}</Badge></span>;
}

function LoteCard(props: {
  p: PlanoLote;
  regras: ReturnType<typeof useRegras>["regras"];
  hoje: string;
  aberto: RotationPlan | null;
  modulo: ModuloRotacao | null;
  nomeModulo: (id: string | null) => string;
  semTabela: boolean;
  ocupado: boolean;
  onAceitarPlano: (id: string) => void;
  onIgnorarPlano: (id: string) => void;
  onCancelarPlano: (id: string) => void;
  onAjustarPlano: (p: RotationPlan) => void;
  onMover: (p: RotationPlan) => void;
  onAceitarSugestao: () => void;
  onAjustarSugestao: () => void;
  onIgnorarSugestao: () => void;
  onPlanejar: () => void;
}) {
  const { p, aberto, modulo, regras, hoje: H } = props;
  const { lote, ocupacao, situacao, sugestao } = p;
  const diasNoModulo = lote.paddockDesde ? Math.max(0, diasEntre(lote.paddockDesde, H)) : null;
  const est = modulo?.estimativa ?? null;
  const conf = est && modulo ? grauConfianca({ reta: est.massa.reta, extrapolada: est.massa.extrapolada, idadeImagemDias: diasEntre(est.dataImagem, H), validPct: est.validPct, areaHa: modulo.areaHa }, regras) : null;
  const imagemVelha = est ? diasEntre(est.dataImagem, H) > regras.idade_max_imagem_dias : false;

  const situacaoTexto: Record<typeof situacao, ReactNode> = {
    sem_modulo: <>Lote sem Pasto. Escolha onde ele entra.</>,
    sem_peso: <>Sem peso do lote: registre uma pesagem (ou o peso médio na compra) para calcular os dias de ocupação. <Link className="underline" to={`/lotes/${lote.id}`}>Abrir lote</Link></>,
    sem_imagem: <>Sem imagem válida recente do Pasto atual (nuvem ou Pasto novo). Não dá para estimar os dias: vistorie no campo.</>,
    no_modulo: null,
    confinamento: null,
    sem_animais: null,
  };

  return (
    <section className="painel overflow-hidden">
      <div className="grid gap-0 lg:grid-cols-[1fr_1.15fr]">
        {/* Agora */}
        <div className="border-b border-stone-200/80 p-4 lg:border-b-0 lg:border-r">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Link to={`/lotes/${lote.id}`} className="text-base font-semibold hover:underline">{lote.nome}</Link>
            <span className="text-xs text-stone-500">{lote.cabecas.toLocaleString("pt-BR")} cab.{lote.pesoTotalKg && lote.cabecas ? ` · ${fmtNum(lote.pesoTotalKg / lote.cabecas, 0)} kg médios` : ""}</span>
          </div>
          <p className="mt-1 text-sm text-stone-600">
            {lote.paddockId ? <>No Pasto <strong className="text-stone-900">{props.nomeModulo(lote.paddockId)}</strong>{diasNoModulo != null && <> há {diasNoModulo} {diasNoModulo === 1 ? "dia" : "dias"}</>}</> : "Sem Pasto"}
          </p>

          {ocupacao ? (
            <div className="mt-3">
              <p className="text-sm text-stone-500">Saída prevista</p>
              <p className={`numero text-2xl ${ocupacao.dias <= regras.dias_antecedencia_sugestao ? "text-[#8a6514]" : "text-stone-900"}`}>
                {ocupacao.dias === 0 ? "Hoje" : fmtData(ocupacao.saidaPrevista)}
              </p>
              <p className="text-xs text-stone-500">
                {ocupacao.dias === 0 ? "massa no resíduo de saída" : `restam ~${ocupacao.dias} ${ocupacao.dias === 1 ? "dia" : "dias"}`} · faixa de {ocupacao.diasMin} a {ocupacao.diasMax} dias
              </p>
              <p className="mt-2 text-xs text-stone-500">
                Consumo do lote {fmtNum(ocupacao.consumoDiaKg, 0)} kg MS/dia ({regras.consumo_pct_pv.toLocaleString("pt-BR")}% do peso vivo), eficiência {regras.eficiencia_pastejo_pct}%, saída com {kgHa(regras.massa_saida_kg_ha)}.
              </p>
            </div>
          ) : (
            situacaoTexto[situacao] && <p className="mt-3 rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-700">{situacaoTexto[situacao]}</p>
          )}

          {est && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
              <span>Imagem de {fmtData(est.dataImagem)} · NDVI {formatNdvi(est.ndvi)} · {kgHa(est.massa.massa)} ({faixa(est.massa.min, est.massa.max)}) · reta {est.massa.reta === "calibrada" ? "da fazenda" : "genérica"}</span>
              {conf && <ConfiancaBadge c={conf.grau} />}
              {imagemVelha && <Badge tone="alerta">imagem velha</Badge>}
            </div>
          )}
        </div>

        {/* Próximo */}
        <div className="bg-stone-50/60 p-4">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-500"><MoveRight className="h-3.5 w-3.5" /> Próximo Pasto</p>
          {aberto ? (
            <PlanoBox plano={aberto} nomeModulo={props.nomeModulo} />
          ) : sugestao?.escolhido ? (
            <SugestaoBox s={sugestao} c={sugestao.escolhido} hora={p.hora} />
          ) : (
            <p className="text-sm text-stone-700">
              {situacao === "no_modulo" || situacao === "sem_modulo" || situacao === "sem_imagem" || situacao === "sem_peso"
                ? "Nenhum Pasto atende às regras agora. Veja os motivos abaixo ou planeje manualmente."
                : "—"}
            </p>
          )}

          {!props.semTabela && (
            <div className="mt-3 flex flex-wrap gap-2">
              {aberto?.status === "pendente" && (
                <>
                  <button className="btn-primary btn-sm" disabled={props.ocupado} onClick={() => props.onAceitarPlano(aberto.id)}>Aceitar</button>
                  <button className="btn-secondary btn-sm" onClick={() => props.onAjustarPlano(aberto)}>Ajustar</button>
                  <button className="btn-ghost btn-sm" disabled={props.ocupado} onClick={() => props.onIgnorarPlano(aberto.id)}>Ignorar</button>
                </>
              )}
              {aberto?.status === "aceito" && (
                <>
                  <button className="btn-primary btn-sm" onClick={() => props.onMover(aberto)}>Mover agora</button>
                  <button className="btn-secondary btn-sm" onClick={() => props.onAjustarPlano(aberto)}>Ajustar</button>
                  <button className="btn-ghost btn-sm" disabled={props.ocupado} onClick={() => props.onCancelarPlano(aberto.id)}>Cancelar plano</button>
                </>
              )}
              {!aberto && sugestao?.escolhido && (
                <>
                  <button className="btn-primary btn-sm" disabled={props.ocupado} onClick={props.onAceitarSugestao}>Aceitar</button>
                  <button className="btn-secondary btn-sm" onClick={props.onAjustarSugestao}>Ajustar</button>
                  <button className="btn-ghost btn-sm" disabled={props.ocupado} onClick={props.onIgnorarSugestao}>Ignorar</button>
                </>
              )}
              {!aberto && !sugestao?.escolhido && <button className="btn-secondary btn-sm" onClick={props.onPlanejar}>Planejar manualmente</button>}
            </div>
          )}

          {sugestao && !aberto && <Candidatos lista={sugestao.candidatos} />}
        </div>
      </div>
    </section>
  );
}

function PlanoBox({ plano, nomeModulo }: { plano: RotationPlan; nomeModulo: (id: string | null) => string }) {
  const st = STATUS_PLANO[plano.status];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold">{nomeModulo(plano.paddock_id)}</span>
        <Badge tone={st.tone}>{st.label}</Badge>
        <Badge>{plano.origem === "sugestao" ? (plano.ajustado ? "sugestão ajustada" : "sugestão do app") : "manual"}</Badge>
      </div>
      <p className="mt-1 text-sm text-stone-700">
        Entrada {fmtData(plano.entrada_prevista)} ({relativo(plano.entrada_prevista)}){plano.saida_prevista && <> · saída {fmtData(plano.saida_prevista)}</>}
        {plano.saida_prevista && <> · {diasEntre(plano.entrada_prevista, plano.saida_prevista)} dias</>}
      </p>
      <Origem
        regra={plano.regra}
        imagem={plano.imagem_data}
        ndvi={plano.ndvi}
        massa={plano.massa_kg_ha}
        min={plano.massa_min_kg_ha}
        max={plano.massa_max_kg_ha}
        reta={plano.calibracao}
        descanso={plano.dias_descanso}
        confianca={plano.confianca}
      />
      {plano.observacao && <p className="mt-1 text-xs text-stone-600">Obs.: {plano.observacao}</p>}
    </div>
  );
}

function SugestaoBox({ s, c, hora }: { s: Sugestao; c: Candidato; hora: boolean }) {
  const e = c.modulo.estimativa!;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold">{c.modulo.nome}</span>
        <Badge tone="ouro">Sugestão</Badge>
        {!hora && <span className="text-xs text-stone-500">ainda não é hora de mudar</span>}
      </div>
      <p className="mt-1 text-sm text-stone-700">
        Entrada {fmtData(s.entrada)} ({relativo(s.entrada)}){s.saida && <> · saída {fmtData(s.saida)} · {diasEntre(s.entrada, s.saida)} dias</>}
      </p>
      <Origem regra={s.regra} imagem={e.dataImagem} ndvi={e.ndvi} massa={e.massa.massa} min={e.massa.min} max={e.massa.max} reta={e.massa.reta} descanso={c.diasDescanso} confianca={c.confianca} motivos={c.motivosConfianca} />
    </div>
  );
}

function Origem(p: {
  regra: string | null;
  imagem: string | null;
  ndvi: number | null;
  massa: number | null;
  min: number | null;
  max: number | null;
  reta: string | null;
  descanso: number | null;
  confianca: Confianca | null;
  motivos?: string[];
}) {
  return (
    <div className="mt-2 space-y-1 text-xs text-stone-600">
      {p.massa != null && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{kgHa(p.massa)} ({faixa(p.min, p.max)})</span>
          {p.imagem && <span>· imagem de {fmtData(p.imagem)}, NDVI {formatNdvi(p.ndvi)}</span>}
          {p.reta && <span>· reta {p.reta === "calibrada" ? "da fazenda" : "genérica"}</span>}
          <span>· {p.descanso == null ? "sem histórico de ocupação" : `${p.descanso} dias de descanso`}</span>
          <ConfiancaBadge c={p.confianca} />
        </p>
      )}
      {p.regra && <p className="flex gap-1"><Info className="mt-px h-3.5 w-3.5 shrink-0" /> Regra: {p.regra}.</p>}
      {p.motivos && p.motivos.length > 0 && <p className="text-stone-500">Confiança: {p.motivos.join("; ")}.</p>}
    </div>
  );
}

function Candidatos({ lista }: { lista: Candidato[] }) {
  const [aberto, setAberto] = useState(false);
  const itens = lista.filter((c) => c.motivo !== "atual");
  if (!itens.length) return null;
  return (
    <div className="mt-3 border-t border-stone-200/80 pt-2">
      <button className="flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-stone-900" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
        <ChevronDown className={`h-3.5 w-3.5 transition ${aberto ? "rotate-180" : ""}`} /> Todos os Pastos ({itens.filter((c) => c.ok).length} aptos de {itens.length})
      </button>
      {aberto && (
        <ul className="mt-2 space-y-1 text-xs">
          {itens.map((c) => (
            <li key={c.modulo.id} className="flex gap-2">
              <span className={`w-28 shrink-0 truncate font-medium ${c.ok ? "text-[#3f6a1f]" : "text-stone-500"}`}>{c.ok ? "✓ " : ""}{c.modulo.nome}</span>
              <span className={c.ok ? "text-stone-700" : "text-stone-500"}>{c.texto}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabela de Pastos
// ---------------------------------------------------------------------------
function ModulosTabela({
  modulos,
  geo,
  lots,
  stats,
  pesoUa,
  regras,
  hoje: H,
  vigor,
  saidaPrevista,
}: {
  modulos: ModuloRotacao[];
  geo: Array<{ id: string; tipo_capim: string | null }>;
  lots: Lot[];
  stats: ReturnType<typeof useLotStats>["stats"];
  pesoUa: number;
  regras: ReturnType<typeof useRegras>["regras"];
  hoje: string;
  vigor: ReturnType<typeof useVigorModulos>;
  saidaPrevista: Map<string, string>;
}) {
  const capim = new Map(geo.map((g) => [g.id, g.tipo_capim]));
  return (
    <Panel flush>
      <Table
        head={
          <tr>
            <th>Pasto</th>
            <th>Situação</th>
            <th className="num">Massa estimada</th>
            <th className="num">UA/ha suportada</th>
            <th className="num">UA/ha atual</th>
            <th>Leitura</th>
            <th>Confiança</th>
          </tr>
        }
      >
        {modulos.map((m) => {
          const e = m.estimativa;
          const ocupante = lots.find((l) => l.paddock_id === m.id);
          const s = ocupante ? stats.get(ocupante.id) : null;
          const uaAtual = s ? lotacao(unidadesAnimais(s.pesoTotal, pesoUa), m.areaHa) : null;
          const sup = e ? uaHaSuportada(e.massa.massa, pesoUa, regras) : null;
          const supMin = e ? uaHaSuportada(e.massa.min, pesoUa, regras) : null;
          const supMax = e ? uaHaSuportada(e.massa.max, pesoUa, regras) : null;
          const descanso = !ocupante && m.ultimaSaida ? diasEntre(m.ultimaSaida, H) : null;
          const v = vigor.porModulo.get(m.id);
          const leitura = m.status === "ativo" ? leituraModulo({ ocupado: !!ocupante, massa: e?.massa.massa ?? null, ndvi: e?.ndvi ?? null, ndviAnterior: v?.anterior?.ndvi ?? null, diasDescanso: descanso }, regras) : null;
          const conf = e ? grauConfianca({ reta: e.massa.reta, extrapolada: e.massa.extrapolada, idadeImagemDias: diasEntre(e.dataImagem, H), validPct: e.validPct, areaHa: m.areaHa }, regras) : null;
          const acima = uaAtual != null && sup != null && uaAtual > sup;
          return (
            <tr key={m.id}>
              <td>
                <p className="font-medium">{m.nome}</p>
                <p className="text-xs text-stone-500">{fmtNum(m.areaHa, 1)} ha · {capim.get(m.id) ?? "capim não informado"}</p>
              </td>
              <td className="text-sm">
                {m.status !== "ativo" ? (
                  <Badge>{m.status === "em_reforma" ? "Em reforma" : "Fora de uso"}</Badge>
                ) : ocupante ? (
                  <>
                    <p>{ocupante.nome}</p>
                    <p className="text-xs text-stone-500">{saidaPrevista.get(m.id) ? `saída ~${fmtDataCurta(saidaPrevista.get(m.id))}` : ocupante.paddock_desde ? `desde ${fmtDataCurta(ocupante.paddock_desde)}` : ""}</p>
                  </>
                ) : (
                  <>
                    <p>{descanso == null ? "Vazio, sem histórico" : `Descanso: ${descanso} dias`}</p>
                    {descanso != null && descanso < regras.dias_descanso_min && <p className="text-xs text-stone-500">mínimo {regras.dias_descanso_min}</p>}
                  </>
                )}
              </td>
              <td className="num">
                {e ? (
                  <>
                    <p className="numero-sm">{kgHa(e.massa.massa)}</p>
                    <p className="text-xs text-stone-500">{faixa(e.massa.min, e.massa.max)} · NDVI {formatNdvi(e.ndvi)} em {fmtDataCurta(e.dataImagem)}</p>
                  </>
                ) : (
                  <span className="text-xs text-stone-500">{vigor.carregando ? "lendo imagem…" : "sem imagem válida"}</span>
                )}
              </td>
              <td className="num">
                {sup != null ? (
                  <>
                    <p className="numero-sm">{fmtNum(sup, 1)}</p>
                    <p className="text-xs text-stone-500">{fmtNum(supMin, 1)} a {fmtNum(supMax, 1)} p/ {regras.dias_ocupacao_planejados} dias</p>
                  </>
                ) : "—"}
              </td>
              <td className={`num ${acima ? "text-red-700" : ""}`}>{uaAtual != null ? fmtNum(uaAtual, 1) : "—"}{acima && <p className="text-xs">acima do suportado</p>}</td>
              <td className="text-sm">
                {leitura ? (
                  <>
                    <p>{LEITURA_LABEL[leitura].titulo}</p>
                    <p className="text-xs text-stone-500">{LEITURA_LABEL[leitura].acao}</p>
                  </>
                ) : "—"}
              </td>
              <td>{conf ? <span title={conf.motivos.join("; ")}><ConfiancaBadge c={conf.grau} /></span> : "—"}</td>
            </tr>
          );
        })}
      </Table>
      <p className="border-t border-stone-200/80 px-4 py-3 text-xs text-stone-500">
        Massa = reta × NDVI médio do Pasto (pixels de 10 m sem nuvem). UA/ha suportada = massa acima do resíduo de saída × eficiência ÷ (consumo de 1 UA × dias de ocupação planejados). NDVI satura em Pasto muito denso e não enxerga planta isolada: confirme no campo antes de decisões grandes.
      </p>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Medições de campo e calibração
// ---------------------------------------------------------------------------
function MedicoesTab({
  medicoes,
  calibracoes,
  modulos,
  regras,
  gestor,
  semTabela,
  onNova,
  onApagar,
}: {
  medicoes: ReturnType<typeof useMedicoes>["data"] & object;
  calibracoes: Calibracao[];
  modulos: Array<{ id: string; nome: string; tipo_capim: string | null }>;
  regras: ReturnType<typeof useRegras>["regras"];
  gestor: boolean;
  semTabela: boolean;
  onNova: () => void;
  onApagar: (id: string) => void;
}) {
  const modMap = byId(modulos);
  // Capins da fazenda: dos Pastos e das medições.
  const capins = new Map<string, string>();
  for (const m of modulos) capins.set(capimChave(m.tipo_capim), m.tipo_capim ?? "Capim não informado");
  for (const s of medicoes) if (!capins.has(s.capim_chave)) capins.set(s.capim_chave, s.tipo_capim ?? "Capim não informado");
  const calib = new Map(calibracoes.map((c) => [c.capim_chave, c]));

  return (
    <div className="space-y-5">
      <Panel title="Reta usada por capim" actions={!semTabela && <button className="btn-secondary btn-sm" onClick={onNova}><Plus className="h-3.5 w-3.5" /> Lançar medição</button>}>
        <ul className="divide-y divide-stone-100">
          {[...capins.entries()].map(([k, nome]) => {
            const c = calib.get(k);
            const pares = medicoes.filter((s) => s.capim_chave === k && s.ndvi != null).length;
            const ok = calibracaoValida(c, regras);
            return (
              <li key={k} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span className="font-medium">{nome}</span>
                {ok && c ? (
                  <span className="text-stone-700">
                    Reta da fazenda: massa = {fmtNum(Number(c.inclinacao), 0)} × NDVI {Number(c.intercepto) < 0 ? "−" : "+"} {fmtNum(Math.abs(Number(c.intercepto)), 0)} · {c.n_amostras} medições · R² {fmtNum(Number(c.r2), 2)}
                    {c.erro_padrao_kg != null && <> · erro ±{fmtNum(Number(c.erro_padrao_kg), 0)} kg</>}
                  </span>
                ) : (
                  <span className="text-stone-500">
                    Reta genérica ({fmtNum(regras.reta_inclinacao, 0)} × NDVI {regras.reta_intercepto < 0 ? "−" : "+"} {fmtNum(Math.abs(regras.reta_intercepto), 0)}) · {pares} de {regras.min_amostras_calibracao} medições com imagem
                    {Number(calib.get(k)?.inclinacao ?? 1) <= 0 && " · medições inconsistentes (reta descendo), confira os valores"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-stone-500">
          Com {regras.min_amostras_calibracao} medições do mesmo capim (cada uma com imagem sem nuvem até 10 dias da data), o banco ajusta a reta da fazenda por regressão linear. Meça em pontos que representem o Pasto: corte de um quadrado de 0,25 m² ou 1 m², seco em estufa.
        </p>
      </Panel>

      <Panel flush title="Medições lançadas">
        <Table
          head={<tr><th>Data</th><th>Pasto</th><th className="num">Massa medida</th><th className="num">NDVI da imagem</th><th>Método</th>{gestor && <th className="w-10" />}</tr>}
          empty={medicoes.length === 0 && <EmptyState icon={<CalendarClock className="h-7 w-7" />} title="Nenhuma medição ainda" text="Sem medição de campo, a massa usa a reta genérica e a confiança fica no máximo média." />}
        >
          {medicoes.map((s) => (
            <tr key={s.id}>
              <td>{fmtData(s.data)}<QuemFez row={s} /></td>
              <td>{modMap.get(s.paddock_id)?.nome ?? "—"}<p className="text-xs text-stone-500">{s.tipo_capim ?? "capim não informado"}</p></td>
              <td className="num numero-sm">{kgHa(Number(s.massa_kg_ha))}</td>
              <td className="num">{s.ndvi != null ? <>{formatNdvi(Number(s.ndvi))}<p className="text-xs text-stone-500">{fmtDataCurta(s.imagem_data)}</p></> : <span className="text-xs text-stone-500">sem imagem limpa</span>}</td>
              <td className="text-sm">{METODO_LABEL[s.metodo]}{s.observacao && <p className="text-xs text-stone-500">{s.observacao}</p>}</td>
              {gestor && (
                <td className="w-10"><button className="text-stone-400 hover:text-red-700" aria-label="Apagar medição" onClick={() => onApagar(s.id)}><Trash2 className="h-4 w-4" /></button></td>
              )}
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Histórico de decisões
// ---------------------------------------------------------------------------
function HistoricoTab({
  planos,
  nomeLote,
  nomeModulo,
  membros,
}: {
  planos: RotationPlan[];
  nomeLote: (id: string) => string;
  nomeModulo: (id: string | null) => string;
  membros: Array<{ user_id: string; full_name: string | null }>;
}) {
  const nomes = new Map(membros.map((m) => [m.user_id, m.full_name]));
  const lista = [...planos].sort((a, b) => (b.decidido_em ?? b.created_at).localeCompare(a.decidido_em ?? a.created_at));
  return (
    <Panel flush>
      <Table
        head={<tr><th>Decisão</th><th>Lote</th><th>Pasto</th><th>Entrada prevista</th><th>Origem</th><th>Quem</th></tr>}
        empty={lista.length === 0 && <EmptyState title="Nenhuma decisão registrada" text="Sugestões aceitas, ajustadas, ignoradas e movimentos executados aparecem aqui." />}
      >
        {lista.map((p) => (
          <tr key={p.id}>
            <td>
              <Badge tone={STATUS_PLANO[p.status].tone}>{STATUS_PLANO[p.status].label}</Badge>
              <p className="mt-0.5 text-xs text-stone-500">{p.executado_em ? fmtData(p.executado_em) : p.decidido_em ? fmtData(p.decidido_em.slice(0, 10)) : ""}</p>
            </td>
            <td>{nomeLote(p.lot_id)}</td>
            <td>{nomeModulo(p.paddock_id)}<p className="text-xs text-stone-500">{p.massa_kg_ha != null ? `${kgHa(p.massa_kg_ha)} · ` : ""}{p.confianca ? `confiança ${CONFIANCA_LABEL[p.confianca].toLowerCase()}` : ""}</p></td>
            <td>{fmtData(p.entrada_prevista)}</td>
            <td className="text-sm">{p.origem === "sugestao" ? (p.ajustado ? "Sugestão ajustada" : "Sugestão do app") : "Manual"}{p.regra && <p className="max-w-xs truncate text-xs text-stone-500" title={p.regra}>{p.regra}</p>}</td>
            <td className="text-sm">{(p.decidido_por && nomes.get(p.decidido_por)) || "—"}</td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}
