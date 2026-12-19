// Regras de negócio do rebanho: rótulos, GMD, projeções, arroba e UA.
// Tudo puro (sem banco) para dar para testar.
import { addDays, diasEntre, hoje } from "./format";

// ---------------------------------------------------------------------------
// Rótulos
// ---------------------------------------------------------------------------
export const CATEGORIAS = ["bezerro", "bezerra", "garrote", "novilha", "boi", "vaca", "touro", "cavalo", "egua"] as const;
export type Categoria = (typeof CATEGORIAS)[number];
export const CATEGORIA_LABEL: Record<Categoria, string> = {
  bezerro: "Bezerro",
  bezerra: "Bezerra",
  garrote: "Garrote",
  novilha: "Novilha",
  boi: "Boi",
  vaca: "Vaca",
  touro: "Touro",
  cavalo: "Cavalo",
  egua: "Égua",
};
export const CATEGORIA_SEXO: Record<Categoria, Sexo> = {
  bezerro: "M",
  bezerra: "F",
  garrote: "M",
  novilha: "F",
  boi: "M",
  vaca: "F",
  touro: "M",
  cavalo: "M",
  egua: "F",
};

/** Cavalos e éguas: cadastrados como os outros animais, mas sem arroba nem projeção de abate. */
export const EQUINOS: ReadonlySet<Categoria> = new Set<Categoria>(["cavalo", "egua"]);
export const ehEquino = (c: Categoria) => EQUINOS.has(c);

/** Categoria que combina com o sexo, mantendo a espécie (bovino ou equino). */
export function categoriaDoSexo(atual: Categoria, sexo: Sexo, nascimento: string | null = null): Categoria {
  if (CATEGORIA_SEXO[atual] === sexo) return atual;
  if (EQUINOS.has(atual)) return sexo === "M" ? "cavalo" : "egua";
  return categoriaSugerida(sexo, nascimento) ?? (sexo === "M" ? "garrote" : "novilha");
}

export type Sexo = "M" | "F";
export const SEXO_LABEL: Record<Sexo, string> = { M: "Macho", F: "Fêmea" };

export type StatusAnimal = "ativo" | "vendido" | "morto" | "perdido" | "transferido";
export const STATUS_ANIMAL_LABEL: Record<StatusAnimal, string> = { ativo: "No rebanho", vendido: "Vendido", morto: "Morto", perdido: "Perdido", transferido: "Transferido" };

// Baixa por morte ou perda: causa guardada como código em movements.causa.
export type TipoBaixa = "morte" | "perda";
export const CAUSAS_MORTE: Record<string, string> = {
  doenca: "Doença",
  tristeza_parasitaria: "Tristeza parasitária",
  clostridiose: "Clostridiose",
  pneumonia: "Pneumonia",
  intoxicacao: "Intoxicação por planta",
  picada_cobra: "Picada de cobra",
  raio: "Raio",
  acidente: "Acidente ou fratura",
  atolamento: "Atolamento",
  parto: "Parto",
  predador: "Ataque de animal",
  timpanismo: "Timpanismo",
  desconhecida: "Causa desconhecida",
  outra: "Outra",
};
export const CAUSAS_PERDA: Record<string, string> = {
  desaparecido: "Sumiu do Pasto",
  roubo: "Roubo ou abigeato",
  fuga: "Fugiu para fora da fazenda",
  outra: "Outra",
};
export function causaLabel(tipo: string, causa: string | null): string {
  if (!causa) return "Sem causa informada";
  return (tipo === "perda" ? CAUSAS_PERDA[causa] : CAUSAS_MORTE[causa]) ?? causa;
}

export type MetodoCastracao = "cirurgica" | "burdizzo" | "anel" | "imunologica" | "outro";
export const METODO_CASTRACAO_LABEL: Record<MetodoCastracao, string> = {
  cirurgica: "Cirúrgica (faca)",
  burdizzo: "Burdizzo (alicate)",
  anel: "Anel de borracha",
  imunologica: "Imunológica (vacina)",
  outro: "Outro",
};

export type TipoMovSemen = "entrada" | "uso" | "descarte" | "ajuste";
export const MOV_SEMEN_LABEL: Record<TipoMovSemen, string> = { entrada: "Entrada", uso: "Inseminação", descarte: "Descarte", ajuste: "Ajuste" };

export const RACAS = ["Nelore", "Angus", "Brahman", "Senepol", "Tabapuã", "Guzerá", "Gir", "Girolando", "Hereford", "Simental", "Cruzado"];
export const CAPINS = ["Brachiaria brizantha (Marandu)", "Brachiaria decumbens", "Brachiaria humidicola", "Mombaça", "Tanzânia", "Massai", "Tifton", "Andropogon", "Capim nativo"];

export type Sistema = "pasto" | "semiconfinamento" | "confinamento";
export const SISTEMA_LABEL: Record<Sistema, string> = { pasto: "Pasto", semiconfinamento: "Semiconfinamento", confinamento: "Confinamento" };

export type TipoMov =
  | "compra" | "nascimento" | "venda" | "morte" | "perda" | "troca_lote" | "troca_piquete" | "ajuste"
  | "transferencia_saida" | "transferencia_entrada";
export const MOV_LABEL: Record<TipoMov, string> = {
  compra: "Compra",
  nascimento: "Nascimento",
  venda: "Venda",
  morte: "Morte",
  perda: "Perda",
  troca_lote: "Troca de lote",
  troca_piquete: "Troca de Pasto",
  ajuste: "Ajuste",
  transferencia_saida: "Transferência (saída)",
  transferencia_entrada: "Transferência (entrada)",
};

export type TipoSanidade = "vacina" | "vermifugo" | "carrapaticida" | "antibiotico" | "vitamina" | "exame" | "outro";
export const SANIDADE_LABEL: Record<TipoSanidade, string> = {
  vacina: "Vacina",
  vermifugo: "Vermífugo",
  carrapaticida: "Carrapaticida",
  antibiotico: "Antibiótico",
  vitamina: "Vitamina/mineral",
  exame: "Exame",
  outro: "Outro",
};

export type TipoRepro = "cobertura" | "inseminacao" | "diagnostico" | "parto" | "desmama" | "aborto";
export const REPRO_LABEL: Record<TipoRepro, string> = {
  cobertura: "Cobertura (monta)",
  inseminacao: "Inseminação",
  diagnostico: "Diagnóstico de gestação",
  parto: "Parto",
  desmama: "Desmama",
  aborto: "Aborto",
};

export type StatusPiquete = "ativo" | "em_reforma" | "inativo";

export type TipoDieta = "sal_mineral" | "proteinado" | "racao" | "volumoso" | "dieta_total" | "outro";
export const DIETA_LABEL: Record<TipoDieta, string> = {
  sal_mineral: "Sal mineral",
  proteinado: "Proteinado",
  racao: "Ração",
  volumoso: "Volumoso",
  dieta_total: "Dieta total (confinamento)",
  outro: "Outro",
};

export type CategoriaEstoque =
  | "nutricao" | "sanidade" | "combustivel" | "manutencao" | "outros"
  | "adubo" | "corretivo" | "defensivo" | "semente";
export const ESTOQUE_CAT_LABEL: Record<CategoriaEstoque, string> = {
  nutricao: "Nutrição",
  sanidade: "Sanidade",
  combustivel: "Combustível",
  manutencao: "Manutenção",
  outros: "Outros",
  adubo: "Adubo",
  corretivo: "Calcário e corretivos",
  defensivo: "Herbicida e defensivos",
  semente: "Sementes",
};

/** Produto do estoque é para os animais ou para os Pastos. */
export type DestinoEstoque = "animais" | "pastos";
export const DESTINO_LABEL: Record<DestinoEstoque, string> = { animais: "Para animais", pastos: "Para Pastos" };
/** Categorias que aparecem em cada lado do estoque. */
export const CATEGORIAS_POR_DESTINO: Record<DestinoEstoque, CategoriaEstoque[]> = {
  animais: ["nutricao", "sanidade", "combustivel", "manutencao", "outros"],
  pastos: ["adubo", "corretivo", "defensivo", "semente", "outros"],
};

export type TipoUsoPasto = "adubacao" | "calagem" | "herbicida" | "inseticida" | "semeadura" | "outro";
export const USO_PASTO_LABEL: Record<TipoUsoPasto, string> = {
  adubacao: "Adubação",
  calagem: "Calagem",
  herbicida: "Herbicida",
  inseticida: "Inseticida",
  semeadura: "Semeadura",
  outro: "Outro",
};
/** Sugere o tipo de uso pela categoria do produto. */
export const USO_PELA_CATEGORIA: Partial<Record<CategoriaEstoque, TipoUsoPasto>> = {
  adubo: "adubacao",
  corretivo: "calagem",
  defensivo: "herbicida",
  semente: "semeadura",
};
export const UNIDADES = ["kg", "g", "t", "sc", "L", "mL", "dose", "un"] as const;
export type Unidade = (typeof UNIDADES)[number];

export type TipoParceiro = "fornecedor" | "comprador" | "frigorifico" | "veterinario" | "funcionario" | "outro";
export const PARCEIRO_LABEL: Record<TipoParceiro, string> = {
  fornecedor: "Fornecedor",
  comprador: "Comprador",
  frigorifico: "Frigorífico",
  veterinario: "Veterinário",
  funcionario: "Funcionário",
  outro: "Outro",
};

export type TipoLanc = "receita" | "despesa";
export type CategoriaLanc =
  // receitas
  | "venda_animais"
  | "servicos_prestados"
  | "arrendamento"
  | "rendimentos"
  | "outras_receitas"
  // despesas
  | "administrativo"
  | "animais_recria_engorda"
  | "animais_trabalho"
  | "reprodutores_matrizes"
  | "combustiveis_lubrificantes"
  | "compra_animais"
  | "despesas_pessoal"
  | "outros"
  | "financeiro"
  | "impostos_taxas"
  | "infraestrutura"
  | "insumos_agricolas"
  | "sanidade"
  | "maquinas_veiculos"
  | "moveis_utensilios"
  | "nutricao"
  | "pastagem"
  | "servicos"
  | "mao_de_obra"
  | "terra"
  /** Antiga: aceita no banco, fora do seletor. */
  | "maquinas_combustivel";
export const LANC_CAT_LABEL: Record<CategoriaLanc, string> = {
  venda_animais: "Venda de animais",
  servicos_prestados: "Serviços prestados",
  arrendamento: "Arrendamento de pasto ou terra",
  rendimentos: "Rendimentos e juros",
  outras_receitas: "Outras receitas",
  administrativo: "Administrativos",
  animais_recria_engorda: "Animais para recria e engorda",
  animais_trabalho: "Animais de trabalho",
  reprodutores_matrizes: "Reprodutores e matrizes",
  combustiveis_lubrificantes: "Combustíveis e lubrificantes",
  compra_animais: "Compra de gado",
  despesas_pessoal: "Despesas com pessoal",
  outros: "Diversos",
  financeiro: "Financeiro (juros, tarifas)",
  impostos_taxas: "Impostos e taxas",
  infraestrutura: "Infraestrutura",
  insumos_agricolas: "Insumos agrícolas",
  sanidade: "Insumos veterinários",
  maquinas_veiculos: "Máquinas e veículos",
  moveis_utensilios: "Móveis e utensílios",
  nutricao: "Nutrição animal",
  pastagem: "Pastagem",
  servicos: "Prestação de serviços",
  mao_de_obra: "Salários e ordenados",
  terra: "Terra",
  maquinas_combustivel: "Máquinas e combustível",
};
/** Dica curta mostrada abaixo do seletor. */
export const LANC_CAT_DICA: Partial<Record<CategoriaLanc, string>> = {
  administrativo: "Contador, telefone, internet, material de escritório.",
  animais_recria_engorda: "Bezerros e garrotes comprados para recriar ou engordar.",
  animais_trabalho: "Cavalos, muares e cães de trabalho.",
  reprodutores_matrizes: "Touros e vacas comprados para a cria.",
  compra_animais: "Compra de gado em geral.",
  despesas_pessoal: "Alimentação, EPI, alojamento e outros gastos com a equipe.",
  financeiro: "Juros, tarifas bancárias, parcelas de financiamento.",
  infraestrutura: "Cercas, currais, cochos, bebedouros, construções.",
  insumos_agricolas: "Sementes, adubo, calcário, defensivos.",
  sanidade: "Vacinas, vermífugos, medicamentos.",
  nutricao: "Ração, sal mineral, suplementos, volumoso.",
  pastagem: "Formação, reforma e manutenção de pastos.",
  servicos: "Serviços de terceiros: veterinário, frete, horas de máquina.",
  mao_de_obra: "Salários, encargos e 13º.",
  terra: "Compra, arrendamento pago e ITR da terra.",
};
export const CATS_RECEITA: CategoriaLanc[] = ["venda_animais", "servicos_prestados", "arrendamento", "rendimentos", "outras_receitas"];
export const CATS_DESPESA: CategoriaLanc[] = [
  "administrativo",
  "animais_recria_engorda",
  "animais_trabalho",
  "reprodutores_matrizes",
  "combustiveis_lubrificantes",
  "compra_animais",
  "despesas_pessoal",
  "outros",
  "financeiro",
  "impostos_taxas",
  "infraestrutura",
  "insumos_agricolas",
  "sanidade",
  "maquinas_veiculos",
  "moveis_utensilios",
  "nutricao",
  "pastagem",
  "servicos",
  "mao_de_obra",
  "terra",
];

// ---------------------------------------------------------------------------
// Contas bancárias
// ---------------------------------------------------------------------------
export type TipoConta = "corrente" | "poupanca" | "investimento" | "caixa" | "cartao" | "outra";
export const TIPO_CONTA_LABEL: Record<TipoConta, string> = {
  corrente: "Conta corrente",
  poupanca: "Poupança",
  investimento: "Investimento",
  caixa: "Caixa (dinheiro)",
  cartao: "Cartão de crédito",
  outra: "Outra",
};
export const TIPOS_CONTA = Object.keys(TIPO_CONTA_LABEL) as TipoConta[];

// ---------------------------------------------------------------------------
// Categoria sugerida pela idade e sexo
// ---------------------------------------------------------------------------
/** Até 12 meses: bezerro(a). 12 a 24: garrote/novilha. Acima: boi/vaca. */
export function categoriaSugerida(sexo: Sexo, nascimento: string | null, ref = hoje()): Categoria | null {
  if (!nascimento) return null;
  const meses = diasEntre(nascimento, ref) / 30.4375;
  if (meses < 0) return null;
  if (meses < 12) return sexo === "M" ? "bezerro" : "bezerra";
  if (meses < 24) return sexo === "M" ? "garrote" : "novilha";
  return sexo === "M" ? "boi" : "vaca";
}

// ---------------------------------------------------------------------------
// Pesagens e GMD
// ---------------------------------------------------------------------------
export interface PontoPeso {
  data: string; // AAAA-MM-DD
  peso: number; // kg
}

/** Ordena por data e, na mesma data, fica com a última informada. */
export function normalizarPesagens(pontos: PontoPeso[]): PontoPeso[] {
  const porData = new Map<string, number>();
  for (const p of pontos) if (p.peso > 0) porData.set(p.data, p.peso);
  return [...porData.entries()].map(([data, peso]) => ({ data, peso })).sort((a, b) => a.data.localeCompare(b.data));
}

/** GMD (kg/dia) entre duas pesagens. null se não há dias entre elas. */
export function gmdEntre(a: PontoPeso, b: PontoPeso): number | null {
  const dias = diasEntre(a.data, b.data);
  if (dias <= 0) return null;
  return (b.peso - a.peso) / dias;
}

/** GMD de cada intervalo entre pesagens consecutivas. */
export function gmdPorPeriodo(pontos: PontoPeso[]): Array<{ de: PontoPeso; ate: PontoPeso; dias: number; gmd: number }> {
  const p = normalizarPesagens(pontos);
  const out: Array<{ de: PontoPeso; ate: PontoPeso; dias: number; gmd: number }> = [];
  for (let i = 1; i < p.length; i++) {
    const g = gmdEntre(p[i - 1], p[i]);
    if (g !== null) out.push({ de: p[i - 1], ate: p[i], dias: diasEntre(p[i - 1].data, p[i].data), gmd: g });
  }
  return out;
}

/**
 * GMD médio das últimas pesagens: da primeira à última das `n` mais recentes
 * (n >= 2). É o ganho total dividido pelos dias, não a média dos GMDs.
 */
export function gmdRecente(pontos: PontoPeso[], n = 3): number | null {
  const p = normalizarPesagens(pontos);
  if (p.length < 2) return null;
  const ult = p.slice(-Math.max(2, n));
  return gmdEntre(ult[0], ult[ult.length - 1]);
}

/**
 * Data estimada para chegar ao peso-alvo, a partir da última pesagem e do GMD.
 * null quando não dá para estimar (GMD nulo, zero ou negativo).
 * Se o peso-alvo já foi atingido, devolve a data da última pesagem.
 */
export function projecaoAbate(ultima: PontoPeso | null, gmd: number | null, pesoAlvo: number | null): { data: string; dias: number } | null {
  if (!ultima || !pesoAlvo || pesoAlvo <= 0) return null;
  if (ultima.peso >= pesoAlvo) return { data: ultima.data, dias: 0 };
  if (gmd === null || !Number.isFinite(gmd) || gmd <= 0) return null;
  const dias = Math.ceil((pesoAlvo - ultima.peso) / gmd);
  return { data: addDays(ultima.data, dias), dias };
}

/** Peso estimado hoje, projetando a última pesagem com o GMD. */
export function pesoEstimado(ultima: PontoPeso | null, gmd: number | null, ref = hoje()): number | null {
  if (!ultima) return null;
  if (gmd === null || !Number.isFinite(gmd)) return ultima.peso;
  const dias = Math.max(0, diasEntre(ultima.data, ref));
  return ultima.peso + gmd * dias;
}

// ---------------------------------------------------------------------------
// Arroba e unidade animal
// ---------------------------------------------------------------------------
/** Arrobas: peso vivo x rendimento / 15. Com 50% (padrão), dá peso vivo / 30. */
export function arrobas(pesoVivoKg: number | null, rendimentoPct: number): number | null {
  if (pesoVivoKg === null || !Number.isFinite(pesoVivoKg) || pesoVivoKg <= 0 || rendimentoPct <= 0) return null;
  return (pesoVivoKg * rendimentoPct) / 100 / 15;
}

/** Unidades animais: peso vivo total / peso da UA (padrão 450 kg). */
export function unidadesAnimais(pesoVivoTotalKg: number | null, pesoUa = 450): number | null {
  if (pesoVivoTotalKg === null || !Number.isFinite(pesoVivoTotalKg) || pesoVivoTotalKg <= 0 || pesoUa <= 0) return null;
  return pesoVivoTotalKg / pesoUa;
}

/** Lotação em UA/ha. null se o piquete não tem área. */
export function lotacao(ua: number | null, areaHa: number | null): number | null {
  if (ua === null || !areaHa || areaHa <= 0) return null;
  return ua / areaHa;
}

/** Resultado por cabeça e por arroba. Evita divisão por zero. */
export function resultadoLote(receitas: number, custos: number, cabecas: number, arrobasProduzidas: number | null) {
  const resultado = receitas - custos;
  return {
    resultado,
    porCabeca: cabecas > 0 ? resultado / cabecas : null,
    porArroba: arrobasProduzidas && arrobasProduzidas > 0 ? resultado / arrobasProduzidas : null,
    custoPorCabeca: cabecas > 0 ? custos / cabecas : null,
  };
}

/** Previsão de parto a partir da cobertura/inseminação (gestação média de 290 dias). */
export const GESTACAO_DIAS = 290;
export function previsaoParto(dataCobertura: string): string {
  return addDays(dataCobertura, GESTACAO_DIAS);
}

// ---------------------------------------------------------------------------
// Brincos em lote: "100-105, 110, A12"
// ---------------------------------------------------------------------------
export function expandirBrincos(texto: string, limite = 500): { brincos: string[]; erro: string | null } {
  const partes = texto
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const p of partes) {
    const m = p.match(/^([A-Za-z]*)(\d+)-([A-Za-z]*)(\d+)$/);
    if (m) {
      const [, pre1, ini, pre2, fim] = m;
      if (pre2 && pre2 !== pre1) return { brincos: [], erro: `Faixa inválida: ${p}` };
      const a = Number(ini);
      const b = Number(fim);
      if (b < a) return { brincos: [], erro: `Faixa invertida: ${p}` };
      if (b - a + 1 + out.length > limite) return { brincos: [], erro: `No máximo ${limite} animais por vez.` };
      for (let n = a; n <= b; n++) out.push(pre1 + String(n).padStart(ini.length, "0"));
    } else {
      out.push(p);
    }
  }
  if (out.length > limite) return { brincos: [], erro: `No máximo ${limite} animais por vez.` };
  const vistos = new Set<string>();
  for (const b of out) {
    const k = b.toUpperCase();
    if (vistos.has(k)) return { brincos: [], erro: `Brinco repetido na lista: ${b}` };
    vistos.add(k);
  }
  return { brincos: out, erro: null };
}

// ---------------------------------------------------------------------------
// Lote: série de peso médio e custo da dieta
// ---------------------------------------------------------------------------
/**
 * Junta pesagens individuais (dos animais do lote) e pesagens por amostra numa
 * série de peso médio por data, ponderada pelo número de animais pesados.
 */
export function serieDoLote(
  individuais: Array<{ data: string; peso: number }>,
  amostras: Array<{ data: string; peso: number; n: number }>,
): Array<PontoPeso & { n: number }> {
  const acc = new Map<string, { soma: number; n: number }>();
  const add = (data: string, peso: number, n: number) => {
    if (!(peso > 0) || !(n > 0)) return;
    const a = acc.get(data) ?? { soma: 0, n: 0 };
    a.soma += peso * n;
    a.n += n;
    acc.set(data, a);
  };
  for (const p of individuais) add(p.data, p.peso, 1);
  for (const p of amostras) add(p.data, p.peso, p.n);
  return [...acc.entries()]
    .map(([data, { soma, n }]) => ({ data, peso: soma / n, n }))
    .sort((a, b) => a.data.localeCompare(b.data));
}

/** Custo por kg da dieta: média dos custos dos ingredientes ponderada pela proporção. */
export function custoKgDieta(itens: Array<{ proporcao_pct: number; custo_kg: number | null }>): number | null {
  const total = itens.reduce((s, i) => s + (i.proporcao_pct > 0 ? i.proporcao_pct : 0), 0);
  if (total <= 0) return null;
  let soma = 0;
  for (const i of itens) {
    if (i.proporcao_pct <= 0) continue;
    if (i.custo_kg === null || !Number.isFinite(i.custo_kg)) return null;
    soma += i.proporcao_pct * i.custo_kg;
  }
  return soma / total;
}
