/**
 * Implementação SIMULADA de PaddockVigorSource, para testes e demonstração
 * (VITE_VIGOR_FONTE=simulado). O padrão do app é a SentinelVigorSource, com
 * as passagens reais. Aqui não há valores ponto a ponto (grid = null).
 *
 * Os valores são determinísticos: o mesmo piquete na mesma data sempre dá o
 * mesmo número, em qualquer carregamento. Modelo:
 *   - uma passagem a cada 5 dias, nos últimos 12 meses;
 *   - nuvem conforme a estação do Brasil Central (chuvas de outubro a março,
 *     seca de maio a setembro), com duas sequências de semanas muito nubladas;
 *   - NDVI com sazonalidade (pico no fim do verão, vale no fim da seca),
 *     diferença própria de cada piquete e ciclos de pastejo e rebrota.
 */
import type { IndexId } from "../indices";
import type { FarmArea, PaddockStat, PaddockVigorSource, Scene, SceneVigor } from "./PaddockVigorSource";

const DAY = 86_400_000;
const REVISIT_DAYS = 5;
// Âncora fixa para a grade de passagens não mudar entre carregamentos.
const ANCHOR = Date.UTC(2020, 0, 3);

/** Hash FNV-1a de 32 bits. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Número pseudoaleatório em [0, 1) a partir de uma chave. */
function rand(key: string): number {
  let t = (hash(key) + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const parseIso = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

function dayOfYear(ms: number): number {
  const d = new Date(ms);
  return Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY) + 1;
}

/** Chance de nuvem pesada por mês (0 = janeiro). */
const CLOUD_CHANCE = [0.6, 0.55, 0.48, 0.3, 0.12, 0.05, 0.04, 0.05, 0.1, 0.28, 0.4, 0.45];

/** Porcentagem de pixels válidos na passagem (igual para a região inteira). */
function sceneValidPct(iso: string): number {
  const ms = parseIso(iso);
  const month = new Date(ms).getUTCMonth();
  const scene = Math.round((ms - ANCHOR) / DAY / REVISIT_DAYS);

  // Semanas muito nubladas: duas janelas de ~3 semanas por ano, no meio das chuvas.
  const year = new Date(ms).getUTCFullYear();
  const doy = dayOfYear(ms);
  const w1 = 8 + Math.floor(rand(`janela1:${year}`) * 30); // janeiro/fevereiro
  const w2 = 300 + Math.floor(rand(`janela2:${year}`) * 15); // fim de outubro/novembro
  if ((doy >= w1 && doy < w1 + 20) || (doy >= w2 && doy < w2 + 14)) {
    return Math.round(2 + rand(`nuvem-forte:${scene}`) * 16);
  }

  const heavy = rand(`nuvem:${scene}`) < CLOUD_CHANCE[month];
  const cover = heavy ? 35 + rand(`cobertura:${scene}`) * 65 : rand(`limpo:${scene}`) * 14;
  return Math.round(clamp(100 - cover, 0, 100));
}

/** NDVI "verdadeiro" (sem nuvem) do piquete na data. */
function trueNdvi(paddockId: string, ms: number): number {
  const doy = dayOfYear(ms);
  // Pico perto de 20 de fevereiro, vale perto de 20 de agosto.
  const seasonal = 0.55 + 0.21 * Math.cos((2 * Math.PI * (doy - 51)) / 365);
  const offset = -0.09 + rand(`base:${paddockId}`) * 0.15;

  // Ciclo de pastejo: o lote entra, o vigor cai por ~6 dias e depois rebrota.
  const period = 28 + Math.floor(rand(`periodo:${paddockId}`) * 18);
  const phase = Math.floor(rand(`fase:${paddockId}`) * period);
  const day = Math.floor(ms / DAY);
  const inCycle = (((day + phase) % period) + period) % period;
  const graze = inCycle < 6 ? -0.025 * inCycle : -0.15 * Math.max(0, 1 - (inCycle - 6) / (period - 6));

  const noise = (rand(`ruido:${paddockId}:${day}`) - 0.5) * 0.03;
  return clamp(seasonal + offset + graze * 0.8 + noise, 0.08, 0.92);
}

export class MockVigorSource implements PaddockVigorSource {
  readonly kind = "simulado" as const;
  /** "Hoje" fixo opcional, para testes. */
  constructor(private readonly now: () => number = () => Date.now()) {}

  async listScenes(area: FarmArea): Promise<Scene[]> {
    void area; // no simulado a nuvem é a mesma para toda a região
    // A imagem do dia só fica pronta no dia seguinte.
    const last = Math.floor((this.now() - DAY - ANCHOR) / DAY / REVISIT_DAYS);
    const first = last - Math.floor(365 / REVISIT_DAYS);
    const scenes: Scene[] = [];
    for (let i = first; i <= last; i++) {
      const iso = toIso(ANCHOR + i * REVISIT_DAYS * DAY);
      scenes.push({ date: iso, validPct: sceneValidPct(iso) });
    }
    return scenes;
  }

  async getSceneVigor(area: FarmArea, date: string, _quality?: unknown, index: IndexId = "ndvi"): Promise<SceneVigor> {
    if (index !== "ndvi") throw new Error("Os outros índices só existem com as imagens reais do satélite");
    const stats: Record<string, PaddockStat> = {};
    for (const p of area.paddocks) stats[p.id] = this.paddock(p.id, date);
    return { date, index, stats, grid: null };
  }

  paddock(paddockId: string, sceneDate: string): PaddockStat {
    const ms = parseIso(sceneDate);
    const scene = sceneValidPct(sceneDate);
    // Cada piquete pega um pedaço diferente da nuvem.
    const local = clamp(Math.round(scene + (rand(`local:${paddockId}:${sceneDate}`) - 0.5) * 24), 0, 100);
    if (local < 25) return { value: null, validPct: local };

    // Nuvem fina que escapa da máscara puxa o NDVI para baixo.
    const haze = local < 70 ? ((70 - local) / 70) * 0.12 : 0;
    const ndvi = Math.round(clamp(trueNdvi(paddockId, ms) - haze, 0, 1) * 1000) / 1000;
    return { value: ndvi, validPct: local };
  }
}
