import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { buscarTudo, lerCortes, limparCorte, TAMANHO_PAGINA, type ConsultaPaginavel } from "./buscarTudo";

interface Linha {
  id: string;
  data: string;
  n: number;
}

/** n linhas com só 10 datas diferentes: muitas empatam na ordem por data. */
function linhas(n: number): Linha[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `id-${String(i).padStart(6, "0")}`,
    data: `2026-01-${String((i % 10) + 1).padStart(2, "0")}`,
    n: i,
  }));
}

/**
 * Servidor falso com o mesmo limite do Supabase: no máximo `maxRows` por pedido.
 * Empates na ordem saem embaralhados a cada pedido, como pode acontecer no Postgres.
 */
function servidor(tabela: Linha[], { maxRows = 1000, falharNaPagina = -1 } = {}) {
  const pedidos: Array<{ ordem: string[]; de: number; ate: number }> = [];
  const montar = (): ConsultaPaginavel => {
    const ordem: Array<{ col: keyof Linha; asc: boolean }> = [];
    const q: ConsultaPaginavel = {
      order(col, op) {
        ordem.push({ col: col as keyof Linha, asc: op?.ascending ?? true });
        return q;
      },
      range(de, ate) {
        pedidos.push({ ordem: ordem.map((o) => `${o.col}.${o.asc ? "asc" : "desc"}`), de, ate });
        if (pedidos.length - 1 === falharNaPagina) return Promise.resolve({ data: null, error: { message: "falhou" } });
        const embaralhado = [...tabela].sort(() => Math.random() - 0.5);
        const ordenado = embaralhado.sort((a, b) => {
          for (const o of ordem) {
            if (a[o.col] < b[o.col]) return o.asc ? -1 : 1;
            if (a[o.col] > b[o.col]) return o.asc ? 1 : -1;
          }
          return 0;
        });
        const qtd = Math.min(ate - de + 1, maxRows);
        return Promise.resolve({ data: ordenado.slice(de, de + qtd), error: null });
      },
    };
    return q;
  };
  return { montar, pedidos };
}

const esperado = (t: Linha[], desc = false) =>
  [...t].sort((a, b) => (a.data === b.data ? (a.id < b.id ? -1 : 1) : (a.data < b.data) !== desc ? -1 : 1));

afterEach(() => limparCorte());

describe("buscarTudo", () => {
  it("2.500 linhas: traz todas, sem repetir, na ordem pedida (data e depois id)", async () => {
    const t = linhas(2500);
    const s = servidor(t);
    const r = await buscarTudo<Linha>("Pesagens", () => s.montar().order("data"));
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(2500);
    expect(new Set(r.data!.map((l) => l.id)).size).toBe(2500);
    expect(r.data).toEqual(esperado(t));
    expect(s.pedidos.map((p) => [p.de, p.ate])).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(s.pedidos.every((p) => p.ordem.join(",") === "data.asc,id.asc")).toBe(true);
    expect(lerCortes()).toEqual([]);
  });

  it("ordem decrescente também se mantém", async () => {
    const t = linhas(1500);
    const s = servidor(t);
    const r = await buscarTudo<Linha>("x", () => s.montar().order("data", { ascending: false }));
    expect(r.data!.map((l) => l.data)).toEqual(esperado(t, true).map((l) => l.data));
    expect(new Set(r.data!.map((l) => l.id)).size).toBe(1500);
  });

  it("sem paginar (como era antes), o servidor cortaria em 1.000 sem avisar", async () => {
    const s = servidor(linhas(2500));
    const { data } = await s.montar().order("data").range(0, 99_999);
    expect((data as Linha[]).length).toBe(1000);
  });

  it("exatamente 1.000 e 2.000 linhas: não perde a última página nem inventa linhas", async () => {
    for (const n of [999, 1000, 1001, 2000]) {
      const s = servidor(linhas(n));
      const r = await buscarTudo<Linha>("x", () => s.montar());
      expect(r.data).toHaveLength(n);
    }
  });

  it("tabela vazia: um pedido só, lista vazia", async () => {
    const s = servidor([]);
    const r = await buscarTudo<Linha>("x", () => s.montar());
    expect(r).toEqual({ data: [], error: null });
    expect(s.pedidos).toHaveLength(1);
  });

  it("passou do teto: devolve as primeiras e registra o aviso; abaixo do teto o aviso some", async () => {
    const t = linhas(2500);
    let s = servidor(t);
    const r = await buscarTudo<Linha>("Pesagens", () => s.montar().order("data"), { teto: 2000 });
    expect(r.data).toEqual(esperado(t).slice(0, 2000));
    expect(s.pedidos.at(-1)).toMatchObject({ de: 2000, ate: 2000 }); // só 1 linha a mais para saber que passou
    expect(lerCortes().map((c) => [c.nome, c.teto])).toEqual([["Pesagens", 2000]]);

    s = servidor(t);
    await buscarTudo<Linha>("Pesagens", () => s.montar().order("data"), { teto: 5000 });
    expect(lerCortes()).toEqual([]);
  });

  it("igual ao teto não é corte", async () => {
    const s = servidor(linhas(2000));
    const r = await buscarTudo<Linha>("x", () => s.montar(), { teto: 2000 });
    expect(r.data).toHaveLength(2000);
    expect(lerCortes()).toEqual([]);
  });

  it("erro em qualquer página: devolve o erro, nunca metade dos dados", async () => {
    const s = servidor(linhas(2500), { falharNaPagina: 1 });
    const r = await buscarTudo<Linha>("x", () => s.montar());
    expect(r).toEqual({ data: null, error: { message: "falhou" } });
  });

  it("desempate: null não acrescenta ordem", async () => {
    const s = servidor(linhas(10));
    await buscarTudo<Linha>("x", () => s.montar().order("id"), { desempate: null });
    expect(s.pedidos[0].ordem).toEqual(["id.asc"]);
  });

  it("páginas de 1.000", () => expect(TAMANHO_PAGINA).toBe(1000));
});

/** Com o supabase-js de verdade e um PostgREST falso que corta em 1.000. */
describe("buscarTudo com supabase-js", () => {
  it("pede offset/limit em blocos, com ordem data,id, e junta 2.345 linhas", async () => {
    const t = linhas(2345);
    const urls: URL[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = new URL(String(input instanceof Request ? input.url : input));
      urls.push(u);
      const offset = Number(u.searchParams.get("offset") ?? 0);
      const limit = Math.min(Number(u.searchParams.get("limit") ?? 1000), 1000);
      const ordenado = esperado(t);
      return new Response(JSON.stringify(ordenado.slice(offset, offset + limit)), { status: 200, headers: { "content-type": "application/json" } });
    });
    const sb = createClient("https://exemplo.supabase.co", "chave-publica", {
      global: { fetch: fetch as unknown as typeof globalThis.fetch },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const r = await buscarTudo<Linha>("Pesagens", () => sb.from("weighings").select("*").eq("farm_id", "f1").order("data"));
    expect(r.error).toBeNull();
    expect(r.data).toEqual(esperado(t));
    expect(urls.map((u) => [u.searchParams.get("offset"), u.searchParams.get("limit")])).toEqual([
      ["0", "1000"],
      ["1000", "1000"],
      ["2000", "1000"],
    ]);
    for (const u of urls) {
      expect(u.searchParams.get("order")).toBe("data.asc,id.asc");
      expect(u.searchParams.get("farm_id")).toBe("eq.f1");
    }
  });
});

/** Nenhuma consulta nova pode voltar a pedir mais de 1.000 linhas com .limit(). */
describe("varredura do código", () => {
  const raiz = path.resolve(import.meta.dirname, "..");
  const arquivos = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      if (statSync(p).isDirectory()) return arquivos(p);
      return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
    });

  it("não há .limit() acima de 1.000 em src/", () => {
    const achados: string[] = [];
    for (const p of arquivos(raiz)) {
      const s = readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      for (const m of s.matchAll(/\.limit\(\s*([\d_]+)\s*\)/g)) {
        if (Number(m[1].replace(/_/g, "")) > 1000) achados.push(`${path.relative(raiz, p)}: ${m[0]}`);
      }
    }
    expect(achados).toEqual([]);
  });
});
