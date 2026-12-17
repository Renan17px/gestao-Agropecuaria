/**
 * Do satélite à decisão de Pasto: massa de forragem, capacidade de lotação,
 * dias de ocupação e sugestão do próximo Pasto.
 *
 * Tudo aqui é função pura (sem banco, sem tela) para poder ser testado.
 * Nenhum limite é fixo: todos vêm de `Regras`, que é o padrão abaixo
 * sobrescrito pelo que a fazenda gravou em rule_config.
 *
 * O satélite mede vigor (NDVI). Massa, lotação e dias são ESTIMATIVAS: cada
 * resultado leva uma faixa e um grau de confiança.
 */
import { addDays, diasEntre } from "@/lib/format";

// ---------------------------------------------------------------------------
// Parâmetros (rule_config)
// ---------------------------------------------------------------------------
export type RuleKey =
  | "reta_inclinacao"
  | "reta_intercepto"
  | "faixa_generica_pct"
  | "min_amostras_calibracao"
  | "consumo_pct_pv"
  | "eficiencia_pastejo_pct"
  | "dias_ocupacao_planejados"
  | "massa_entrada_kg_ha"
  | "massa_saida_kg_ha"
  | "dias_descanso_min"
  | "dias_antecedencia_sugestao"
  | "idade_max_imagem_dias"
  | "pct_min_pixels_validos"
  | "area_min_confiavel_ha";

export interface RuleDef {
  chave: RuleKey;
  grupo: "Massa de forragem" | "Consumo e lotação" | "Rotação" | "Imagem e confiança";
  label: string;
  unidade: string;
  padrao: number;
  min: number;
  max: number;
  passo: number;
  ajuda: string;
}

export const RULES: RuleDef[] = [
  { chave: "reta_inclinacao", grupo: "Massa de forragem", label: "Reta genérica: inclinação", unidade: "kg MS/ha por 1,0 de NDVI", padrao: 6000, min: 500, max: 20000, passo: 100, ajuda: "Usada enquanto o capim não tem medições de campo suficientes." },
  { chave: "reta_intercepto", grupo: "Massa de forragem", label: "Reta genérica: intercepto", unidade: "kg MS/ha", padrao: -900, min: -10000, max: 5000, passo: 50, ajuda: "Massa = inclinação × NDVI + intercepto." },
  { chave: "faixa_generica_pct", grupo: "Massa de forragem", label: "Incerteza da reta genérica", unidade: "± %", padrao: 30, min: 5, max: 80, passo: 1, ajuda: "Largura da faixa mostrada quando a estimativa é genérica." },
  { chave: "min_amostras_calibracao", grupo: "Massa de forragem", label: "Medições para calibrar", unidade: "pares NDVI × massa", padrao: 5, min: 3, max: 50, passo: 1, ajuda: "A partir deste número de medições de um capim, a fazenda passa a usar a própria reta." },
  { chave: "consumo_pct_pv", grupo: "Consumo e lotação", label: "Consumo de matéria seca", unidade: "% do peso vivo por dia", padrao: 2.5, min: 1, max: 4, passo: 0.1, ajuda: "Entre 2% e 3% é o usual para gado de corte a Pasto." },
  { chave: "eficiencia_pastejo_pct", grupo: "Consumo e lotação", label: "Eficiência de pastejo", unidade: "%", padrao: 50, min: 10, max: 90, passo: 1, ajuda: "Parte da forragem disponível que o gado de fato come (o resto é pisoteado ou rejeitado)." },
  { chave: "dias_ocupacao_planejados", grupo: "Consumo e lotação", label: "Dias de ocupação planejados", unidade: "dias", padrao: 7, min: 1, max: 120, passo: 1, ajuda: "Base para a lotação suportada (UA/ha) de cada Pasto." },
  { chave: "massa_entrada_kg_ha", grupo: "Rotação", label: "Alvo de entrada", unidade: "kg MS/ha", padrao: 2800, min: 300, max: 15000, passo: 50, ajuda: "Massa mínima para o Pasto receber um lote." },
  { chave: "massa_saida_kg_ha", grupo: "Rotação", label: "Alvo de saída (resíduo)", unidade: "kg MS/ha", padrao: 1500, min: 0, max: 10000, passo: 50, ajuda: "Massa que deve sobrar quando o lote sai. Só o que está acima disso conta como disponível." },
  { chave: "dias_descanso_min", grupo: "Rotação", label: "Descanso mínimo", unidade: "dias", padrao: 28, min: 0, max: 365, passo: 1, ajuda: "Um Pasto só é sugerido depois de descansar pelo menos isso." },
  { chave: "dias_antecedencia_sugestao", grupo: "Rotação", label: "Sugerir com antecedência de", unidade: "dias", padrao: 3, min: 0, max: 30, passo: 1, ajuda: "Quando faltam estes dias para a saída prevista, o app grava a sugestão do próximo Pasto." },
  { chave: "idade_max_imagem_dias", grupo: "Imagem e confiança", label: "Idade máxima da imagem", unidade: "dias", padrao: 20, min: 3, max: 120, passo: 1, ajuda: "Pasto com imagem válida mais velha que isso não é sugerido; o app só avisa." },
  { chave: "pct_min_pixels_validos", grupo: "Imagem e confiança", label: "Área sem nuvem mínima", unidade: "% do Pasto", padrao: 60, min: 10, max: 100, passo: 5, ajuda: "Abaixo disso a imagem não vale para o Pasto." },
  { chave: "area_min_confiavel_ha", grupo: "Imagem e confiança", label: "Área mínima confiável", unidade: "ha", padrao: 3, min: 0, max: 100, passo: 0.5, ajuda: "Pastos menores têm poucos pixels de 10 m e a confiança cai." },
];

export type Regras = Record<RuleKey, number>;

export const REGRAS_PADRAO: Regras = Object.fromEntries(RULES.map((r) => [r.chave, r.padrao])) as Regras;

/** Padrão + o que a fazenda gravou. Valores fora da faixa permitida são ignorados. */
export function regrasDaFazenda(rows: Array<{ chave: string; valor: number | string }> | null | undefined): Regras {
  const out: Regras = { ...REGRAS_PADRAO };
  for (const row of rows ?? []) {
    const def = RULES.find((r) => r.chave === row.chave);
    const v = Number(row.valor);
    if (def && Number.isFinite(v) && v >= def.min && v <= def.max) out[def.chave] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Massa de forragem
// ---------------------------------------------------------------------------
export interface Calibracao {
  capim_chave: string;
  tipo_capim: string | null;
  inclinacao: number;
  intercepto: number;
  n_amostras: number;
  r2: number | null;
  erro_padrao_kg: number | null;
  ndvi_medio: number | null;
  ndvi_sxx: number | null;
  ndvi_min: number | null;
  ndvi_max: number | null;
}

export type TipoReta = "generica" | "calibrada";

export interface Massa {
  /** kg de matéria seca por hectare (valor central). */
  massa: number;
  min: number;
  max: number;
  reta: TipoReta;
  /** NDVI fora da faixa das medições usadas na calibração (extrapolação). */
  extrapolada: boolean;
}

export const capimChave = (capim: string | null | undefined) => (capim ?? "").trim().toLowerCase();

/** Calibração utilizável: inclinação positiva e pares suficientes. */
export function calibracaoValida(c: Calibracao | null | undefined, regras: Regras): c is Calibracao {
  return !!c && Number(c.inclinacao) > 0 && c.n_amostras >= regras.min_amostras_calibracao;
}

const arred = (n: number, passo = 10) => Math.round(n / passo) * passo;

/**
 * Massa seca estimada = inclinação × NDVI + intercepto.
 * Calibrada: faixa de previsão de 80% da regressão. Genérica: ± faixa_generica_pct.
 */
export function estimarMassa(ndvi: number | null | undefined, regras: Regras, calib?: Calibracao | null): Massa | null {
  if (ndvi == null || !Number.isFinite(ndvi)) return null;
  if (calibracaoValida(calib, regras)) {
    const b = Number(calib.inclinacao);
    const a = Number(calib.intercepto);
    const centro = Math.max(0, b * ndvi + a);
    let meia: number;
    const s = calib.erro_padrao_kg != null ? Number(calib.erro_padrao_kg) : null;
    if (s != null && calib.ndvi_medio != null && calib.ndvi_sxx != null && Number(calib.ndvi_sxx) > 0) {
      const n = calib.n_amostras;
      const dx = ndvi - Number(calib.ndvi_medio);
      meia = 1.28 * s * Math.sqrt(1 + 1 / n + (dx * dx) / Number(calib.ndvi_sxx));
    } else {
      meia = centro * 0.15;
    }
    // Nunca mais estreita que ±5%: o NDVI do Pasto também tem erro.
    meia = Math.max(meia, centro * 0.05);
    const margem = 0.05;
    const extrapolada =
      (calib.ndvi_min != null && ndvi < Number(calib.ndvi_min) - margem) || (calib.ndvi_max != null && ndvi > Number(calib.ndvi_max) + margem);
    return { massa: arred(centro), min: arred(Math.max(0, centro - meia)), max: arred(centro + meia), reta: "calibrada", extrapolada };
  }
  const centro = Math.max(0, regras.reta_inclinacao * ndvi + regras.reta_intercepto);
  const meia = (centro * regras.faixa_generica_pct) / 100;
  return { massa: arred(centro), min: arred(Math.max(0, centro - meia)), max: arred(centro + meia), reta: "generica", extrapolada: false };
}

/**
 * Regressão linear simples (mínimos quadrados). Mesma conta que o banco faz
 * em recalibrate_forage; aqui serve para a prévia na tela e para os testes.
 */
export function regressaoLinear(pares: Array<{ ndvi: number; massa: number }>) {
  const n = pares.length;
  if (n < 2) return null;
  const mx = pares.reduce((s, p) => s + p.ndvi, 0) / n;
  const my = pares.reduce((s, p) => s + p.massa, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of pares) {
    sxx += (p.ndvi - mx) ** 2;
    sxy += (p.ndvi - mx) * (p.massa - my);
    syy += (p.massa - my) ** 2;
  }
  if (sxx === 0) return null;
  const inclinacao = sxy / sxx;
  const intercepto = my - inclinacao * mx;
  const sse = Math.max(0, syy - (sxy * sxy) / sxx);
  return {
    inclinacao,
    intercepto,
    r2: syy === 0 ? 1 : 1 - sse / syy,
    erro_padrao_kg: n > 2 ? Math.sqrt(sse / (n - 2)) : null,
    ndvi_medio: mx,
    ndvi_sxx: sxx,
  };
}

// ---------------------------------------------------------------------------
// 2. Capacidade de lotação
// ---------------------------------------------------------------------------
/** Consumo diário de matéria seca de 1 UA, em kg. */
export function consumoPorUA(pesoUaKg: number, regras: Regras): number {
  return (pesoUaKg * regras.consumo_pct_pv) / 100;
}

/** Massa disponível para pastejo: o que está acima do alvo de saída (resíduo). */
export function massaDisponivel(massaKgHa: number, regras: Regras): number {
  return Math.max(0, massaKgHa - regras.massa_saida_kg_ha);
}

/**
 * UA por hectare suportada = massa disponível × eficiência ÷ (consumo diário por UA × dias de ocupação).
 */
export function uaHaSuportada(massaKgHa: number | null, pesoUaKg: number, regras: Regras, dias = regras.dias_ocupacao_planejados): number | null {
  if (massaKgHa == null || !Number.isFinite(massaKgHa)) return null;
  const consumo = consumoPorUA(pesoUaKg, regras);
  if (consumo <= 0 || dias <= 0) return null;
  return (massaDisponivel(massaKgHa, regras) * (regras.eficiencia_pastejo_pct / 100)) / (consumo * dias);
}

// ---------------------------------------------------------------------------
// 3. Dias de ocupação restantes
// ---------------------------------------------------------------------------
export interface OcupacaoInput {
  massa: Massa;
  /** Data da imagem que deu a massa. */
  dataImagem: string;
  areaHa: number;
  /** Desde quando o lote está no Pasto (null = não se sabe). */
  entrada: string | null;
  /** Peso vivo total do lote, kg. */
  pesoTotalKg: number;
  hoje: string;
}

export interface Ocupacao {
  /** Dias que ainda restam (valor central), já descontado o consumo desde a imagem. */
  dias: number;
  diasMin: number;
  diasMax: number;
  saidaPrevista: string;
  consumoDiaKg: number;
  /** kg de MS pastejável que ainda restam hoje no Pasto (valor central). */
  restanteKg: number;
}

/**
 * Dias = (massa acima da saída × área × eficiência − o que o lote já comeu
 * desde a imagem) ÷ consumo diário do lote. Não conta rebrota: é conservador.
 */
export function diasRestantes(inp: OcupacaoInput, regras: Regras): Ocupacao | null {
  const { massa, areaHa, pesoTotalKg } = inp;
  if (!(areaHa > 0) || !(pesoTotalKg > 0)) return null;
  const consumoDiaKg = (pesoTotalKg * regras.consumo_pct_pv) / 100;
  if (!(consumoDiaKg > 0)) return null;
  const efic = regras.eficiencia_pastejo_pct / 100;
  const desde = inp.entrada && inp.entrada > inp.dataImagem ? inp.entrada : inp.dataImagem;
  const comido = consumoDiaKg * Math.max(0, diasEntre(desde, inp.hoje));
  const dias = (m: number) => Math.max(0, Math.floor((massaDisponivel(m, regras) * areaHa * efic - comido) / consumoDiaKg));
  const d = dias(massa.massa);
  return {
    dias: d,
    diasMin: dias(massa.min),
    diasMax: dias(massa.max),
    saidaPrevista: addDays(inp.hoje, d),
    consumoDiaKg,
    restanteKg: Math.max(0, massaDisponivel(massa.massa, regras) * areaHa * efic - comido),
  };
}

/** Quantos dias um lote fica num Pasto que ainda vai receber (sem consumo prévio). */
export function diasPrevistosNoModulo(massa: Massa, areaHa: number, pesoTotalKg: number, regras: Regras): number | null {
  const consumo = (pesoTotalKg * regras.consumo_pct_pv) / 100;
  if (!(areaHa > 0) || !(consumo > 0)) return null;
  return Math.max(0, Math.floor((massaDisponivel(massa.massa, regras) * areaHa * (regras.eficiencia_pastejo_pct / 100)) / consumo));
}

// ---------------------------------------------------------------------------
// Confiança
// ---------------------------------------------------------------------------
export type Confianca = "alta" | "media" | "baixa";

export const CONFIANCA_LABEL: Record<Confianca, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };

export interface ConfiancaInput {
  reta: TipoReta;
  extrapolada?: boolean;
  idadeImagemDias: number;
  validPct: number;
  areaHa: number;
}

/** Genérica começa em "média"; calibrada em "alta". Cada problema tira um nível. */
export function grauConfianca(inp: ConfiancaInput, regras: Regras): { grau: Confianca; motivos: string[] } {
  let pontos = inp.reta === "calibrada" ? 3 : 2;
  const motivos: string[] = [inp.reta === "calibrada" ? "reta calibrada com medições da fazenda" : "reta genérica, sem medição de campo"];
  if (inp.extrapolada) {
    pontos--;
    motivos.push("NDVI fora da faixa das medições");
  }
  if (inp.idadeImagemDias > regras.idade_max_imagem_dias / 2) {
    pontos--;
    motivos.push(`imagem de ${inp.idadeImagemDias} dias atrás`);
  }
  if (inp.validPct < 80) {
    pontos--;
    motivos.push(`só ${Math.round(inp.validPct)}% do Pasto sem nuvem`);
  }
  if (inp.areaHa < regras.area_min_confiavel_ha) {
    pontos--;
    motivos.push("Pasto pequeno, poucos pixels");
  }
  return { grau: pontos >= 3 ? "alta" : pontos === 2 ? "media" : "baixa", motivos };
}

export function rebaixar(c: Confianca): Confianca {
  return c === "alta" ? "media" : "baixa";
}

// ---------------------------------------------------------------------------
// Histórico de ocupação (a partir das movimentações de Pasto)
// ---------------------------------------------------------------------------
export interface MovModulo {
  data: string;
  lot_id: string | null;
  paddock_origem_id: string | null;
  paddock_destino_id: string | null;
  created_at?: string;
}

export interface Ocupacao_ {
  paddockId: string;
  lotId: string;
  /** null = começou antes do histórico disponível. */
  inicio: string | null;
  /** null = ainda no Pasto. */
  fim: string | null;
}

/**
 * Monta os períodos de ocupação de cada Pasto. A situação atual dos lotes
 * (paddock_id / paddock_desde) completa o que faltar no histórico.
 */
export function historicoOcupacao(
  movs: MovModulo[],
  lotesAtuais: Array<{ id: string; paddock_id: string | null; paddock_desde: string | null }>,
): Ocupacao_[] {
  const ord = [...movs].filter((m) => m.lot_id).sort((a, b) => a.data.localeCompare(b.data) || (a.created_at ?? "").localeCompare(b.created_at ?? ""));
  const abertos = new Map<string, Ocupacao_>(); // lote -> período em aberto
  const out: Ocupacao_[] = [];
  for (const m of ord) {
    const lot = m.lot_id!;
    if (m.paddock_origem_id) {
      const ab = abertos.get(lot);
      if (ab && ab.paddockId === m.paddock_origem_id) {
        ab.fim = m.data;
        abertos.delete(lot);
      } else {
        out.push({ paddockId: m.paddock_origem_id, lotId: lot, inicio: null, fim: m.data });
      }
    }
    if (m.paddock_destino_id) {
      const ab = abertos.get(lot);
      if (ab) {
        ab.fim = m.data;
        abertos.delete(lot);
      }
      const novo: Ocupacao_ = { paddockId: m.paddock_destino_id, lotId: lot, inicio: m.data, fim: null };
      out.push(novo);
      abertos.set(lot, novo);
    }
  }
  // O que o lote diz hoje vence: período aberto que não bate é encerrado.
  const atual = new Map(lotesAtuais.map((l) => [l.id, l]));
  for (const [lot, ab] of abertos) {
    const l = atual.get(lot);
    if (!l || l.paddock_id !== ab.paddockId) ab.fim = ab.fim ?? l?.paddock_desde ?? ab.inicio;
  }
  for (const l of lotesAtuais) {
    if (!l.paddock_id) continue;
    const ab = abertos.get(l.id);
    if (!ab || ab.paddockId !== l.paddock_id) out.push({ paddockId: l.paddock_id, lotId: l.id, inicio: l.paddock_desde, fim: null });
  }
  return out;
}

/** Última saída de cada Pasto vazio (para contar o descanso). */
export function ultimaSaida(ocupacoes: Ocupacao_[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const o of ocupacoes) {
    if (!o.fim) continue;
    const prev = out.get(o.paddockId);
    if (!prev || o.fim > prev) out.set(o.paddockId, o.fim);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Leitura do Pasto (tabela "do satélite à decisão")
// ---------------------------------------------------------------------------
export type Leitura = "pronto" | "consumo" | "saida" | "rebrota" | "degradacao" | "descanso" | "sem_imagem";

export const LEITURA_LABEL: Record<Leitura, { titulo: string; acao: string }> = {
  pronto: { titulo: "Pasto pronto", acao: "Candidato a receber o próximo lote" },
  consumo: { titulo: "Sendo consumido", acao: "Acompanhar a saída prevista" },
  saida: { titulo: "Perto do resíduo", acao: "Preparar a saída do lote" },
  rebrota: { titulo: "Rebrota em curso", acao: "Manter descanso; reavaliar em nova imagem" },
  degradacao: { titulo: "Sem recuperação", acao: "Vistoriar: adubação ou reforma" },
  descanso: { titulo: "Em descanso", acao: "Aguardar o descanso mínimo" },
  sem_imagem: { titulo: "Sem imagem válida", acao: "Vistoriar no campo antes de decidir" },
};

export function leituraModulo(
  inp: { ocupado: boolean; massa: number | null; ndvi: number | null; ndviAnterior: number | null; diasDescanso: number | null },
  regras: Regras,
): Leitura {
  if (inp.massa == null || inp.ndvi == null) return "sem_imagem";
  const queda = inp.ndviAnterior != null && inp.ndvi < inp.ndviAnterior - 0.03;
  const subida = inp.ndviAnterior != null && inp.ndvi > inp.ndviAnterior + 0.03;
  if (inp.ocupado) return inp.massa <= regras.massa_saida_kg_ha * 1.15 ? "saida" : "consumo";
  const descansou = inp.diasDescanso == null || inp.diasDescanso >= regras.dias_descanso_min;
  if (inp.massa >= regras.massa_entrada_kg_ha) return descansou ? "pronto" : "rebrota";
  if (descansou && !subida && (queda || inp.massa < regras.massa_saida_kg_ha)) return "degradacao";
  return subida ? "rebrota" : "descanso";
}

// ---------------------------------------------------------------------------
// 4. Sugestão do próximo Pasto
// ---------------------------------------------------------------------------
export interface EstimativaModulo {
  massa: Massa;
  ndvi: number;
  dataImagem: string;
  validPct: number;
}

export interface ModuloRotacao {
  id: string;
  nome: string;
  areaHa: number;
  status: "ativo" | "em_reforma" | "inativo";
  /** Nome do lote que está nele, se houver. */
  ocupadoPor: string | null;
  /** Nome do lote que já tem plano aberto para ele, se houver. */
  reservadoPara: string | null;
  /** Data da última saída; null = nunca ocupado no histórico (Pasto novo). */
  ultimaSaida: string | null;
  estimativa: EstimativaModulo | null;
}

export type MotivoExclusao = "status" | "ocupado" | "reservado" | "sem_imagem" | "imagem_velha" | "descanso" | "massa" | "atual";

export interface Candidato {
  modulo: ModuloRotacao;
  ok: boolean;
  motivo: MotivoExclusao | null;
  texto: string;
  diasDescanso: number | null;
  idadeImagem: number | null;
  confianca: Confianca | null;
  motivosConfianca: string[];
  /** Dias que o lote ficaria no Pasto (se der para calcular). */
  diasPrevistos: number | null;
}

export interface Sugestao {
  escolhido: Candidato | null;
  candidatos: Candidato[];
  regra: string;
  entrada: string;
  saida: string | null;
}

const fmtKgHa = (n: number) => `${Math.round(n).toLocaleString("pt-BR")} kg MS/ha`;

export function avaliarCandidato(
  m: ModuloRotacao,
  ctx: { entrada: string; hoje: string; pesoTotalKg: number | null; moduloAtual: string | null },
  regras: Regras,
): Candidato {
  const diasDescanso = m.ultimaSaida ? Math.max(0, diasEntre(m.ultimaSaida, ctx.entrada)) : null;
  const idadeImagem = m.estimativa ? diasEntre(m.estimativa.dataImagem, ctx.hoje) : null;
  const base = { modulo: m, diasDescanso, idadeImagem, confianca: null, motivosConfianca: [], diasPrevistos: null } as Omit<Candidato, "ok" | "motivo" | "texto">;
  const no = (motivo: MotivoExclusao, texto: string): Candidato => ({ ...base, ok: false, motivo, texto });

  if (m.id === ctx.moduloAtual) return no("atual", "É o Pasto atual do lote");
  if (m.status !== "ativo") return no("status", m.status === "em_reforma" ? "Em reforma" : "Fora de uso");
  if (m.ocupadoPor) return no("ocupado", `Ocupado por ${m.ocupadoPor}`);
  if (m.reservadoPara) return no("reservado", `Reservado para ${m.reservadoPara}`);
  if (!m.estimativa) return no("sem_imagem", "Sem imagem válida (nuvem ou Pasto recém-desenhado)");
  if (idadeImagem! > regras.idade_max_imagem_dias) return no("imagem_velha", `Última imagem válida tem ${idadeImagem} dias; vistorie antes`);
  if (diasDescanso !== null && diasDescanso < regras.dias_descanso_min) return no("descanso", `Descansou ${diasDescanso} de ${regras.dias_descanso_min} dias`);
  if (m.estimativa.massa.massa < regras.massa_entrada_kg_ha)
    return no("massa", `${fmtKgHa(m.estimativa.massa.massa)}, abaixo do alvo de entrada (${fmtKgHa(regras.massa_entrada_kg_ha)})`);

  const conf = grauConfianca(
    { reta: m.estimativa.massa.reta, extrapolada: m.estimativa.massa.extrapolada, idadeImagemDias: idadeImagem!, validPct: m.estimativa.validPct, areaHa: m.areaHa },
    regras,
  );
  let grau = conf.grau;
  const motivos = [...conf.motivos];
  if (diasDescanso === null) {
    grau = rebaixar(grau);
    motivos.push("Pasto sem histórico de ocupação");
  }
  const diasPrevistos = ctx.pesoTotalKg ? diasPrevistosNoModulo(m.estimativa.massa, m.areaHa, ctx.pesoTotalKg, regras) : null;
  const sobra = m.estimativa.massa.massa - regras.massa_entrada_kg_ha;
  return {
    ...base,
    ok: true,
    motivo: null,
    texto: `${fmtKgHa(m.estimativa.massa.massa)} (${fmtKgHa(sobra)} acima da entrada)${diasDescanso === null ? ", sem histórico" : `, ${diasDescanso} dias de descanso`}`,
    confianca: grau,
    motivosConfianca: motivos,
    diasPrevistos,
  };
}

/**
 * Entre os Pastos em descanso, o de MAIOR massa acima do alvo de entrada,
 * com pelo menos o descanso mínimo e imagem recente. Empate: mais descanso.
 */
export function sugerirModulo(
  modulos: ModuloRotacao[],
  ctx: { entrada: string; hoje: string; pesoTotalKg: number | null; moduloAtual: string | null },
  regras: Regras,
): Sugestao {
  const candidatos = modulos.map((m) => avaliarCandidato(m, ctx, regras));
  const aptos = candidatos
    .filter((c) => c.ok)
    .sort((a, b) => b.modulo.estimativa!.massa.massa - a.modulo.estimativa!.massa.massa || (b.diasDescanso ?? 0) - (a.diasDescanso ?? 0));
  const escolhido = aptos[0] ?? null;
  // Ordem da lista: aptos primeiro (melhor antes), depois os excluídos.
  const ordem = [...aptos, ...candidatos.filter((c) => !c.ok)];
  const regra = `Maior massa acima de ${fmtKgHa(regras.massa_entrada_kg_ha)} entre os Pastos com ${regras.dias_descanso_min}+ dias de descanso e imagem de até ${regras.idade_max_imagem_dias} dias`;
  const saida = escolhido && escolhido.diasPrevistos != null ? addDays(ctx.entrada, Math.max(1, escolhido.diasPrevistos)) : null;
  return { escolhido, candidatos: ordem, regra, entrada: ctx.entrada, saida };
}

// ---------------------------------------------------------------------------
// Situação de cada lote e reserva de Pastos entre lotes
// ---------------------------------------------------------------------------
export interface LoteRotacao {
  id: string;
  nome: string;
  sistema: "pasto" | "semiconfinamento" | "confinamento";
  paddockId: string | null;
  paddockDesde: string | null;
  cabecas: number;
  pesoTotalKg: number | null;
  /** Pasto do plano em aberto (aceito ou pendente), se houver. */
  planoAbertoModulo: string | null;
}

export type SituacaoLote = "confinamento" | "sem_animais" | "sem_modulo" | "sem_peso" | "sem_imagem" | "no_modulo";

export interface PlanoLote {
  lote: LoteRotacao;
  situacao: SituacaoLote;
  ocupacao: Ocupacao | null;
  /** Precisa decidir o próximo Pasto agora (saída perto ou lote sem Pasto). */
  hora: boolean;
  sugestao: Sugestao | null;
}

/**
 * Calcula a situação de todos os lotes. Lotes mais urgentes escolhem primeiro
 * e reservam o Pasto, para dois lotes não receberem a mesma sugestão.
 */
export function planejarRotacao(
  lotes: LoteRotacao[],
  modulos: ModuloRotacao[],
  regras: Regras,
  hoje: string,
): PlanoLote[] {
  const porId = new Map(modulos.map((m) => [m.id, m]));
  const reservas = new Map<string, string>(); // Pasto -> lote
  for (const l of lotes) if (l.planoAbertoModulo) reservas.set(l.planoAbertoModulo, l.nome);

  const base: PlanoLote[] = lotes.map((l) => {
    if (l.sistema === "confinamento") return { lote: l, situacao: "confinamento", ocupacao: null, hora: false, sugestao: null };
    if (l.cabecas <= 0) return { lote: l, situacao: "sem_animais", ocupacao: null, hora: false, sugestao: null };
    if (!l.paddockId) return { lote: l, situacao: "sem_modulo", ocupacao: null, hora: true, sugestao: null };
    if (!l.pesoTotalKg) return { lote: l, situacao: "sem_peso", ocupacao: null, hora: false, sugestao: null };
    const m = porId.get(l.paddockId);
    if (!m?.estimativa) return { lote: l, situacao: "sem_imagem", ocupacao: null, hora: false, sugestao: null };
    const ocupacao = diasRestantes(
      { massa: m.estimativa.massa, dataImagem: m.estimativa.dataImagem, areaHa: m.areaHa, entrada: l.paddockDesde, pesoTotalKg: l.pesoTotalKg, hoje },
      regras,
    );
    return { lote: l, situacao: "no_modulo", ocupacao, hora: !!ocupacao && ocupacao.dias <= regras.dias_antecedencia_sugestao, sugestao: null };
  });

  const urgencia = (p: PlanoLote) => (p.situacao === "sem_modulo" ? -1 : p.ocupacao ? p.ocupacao.dias : 9999);
  const ordem = [...base].filter((p) => p.situacao !== "confinamento" && p.situacao !== "sem_animais").sort((a, b) => urgencia(a) - urgencia(b));

  for (const p of ordem) {
    if (p.lote.planoAbertoModulo) continue; // já tem próximo movimento
    const entrada = p.situacao === "sem_modulo" ? hoje : p.ocupacao ? p.ocupacao.saidaPrevista : hoje;
    const visao = modulos.map((m) => {
      const r = reservas.get(m.id);
      return r && r !== p.lote.nome ? { ...m, reservadoPara: r } : { ...m, reservadoPara: null };
    });
    const sug = sugerirModulo(visao, { entrada, hoje, pesoTotalKg: p.lote.pesoTotalKg, moduloAtual: p.lote.paddockId }, regras);
    p.sugestao = sug;
    if (sug.escolhido && p.hora) reservas.set(sug.escolhido.modulo.id, p.lote.nome);
  }
  return base;
}
