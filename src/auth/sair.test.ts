import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { QueryClient } from "@tanstack/react-query";
import { deveLimparCache, sair, type EscopoSaida } from "./sair";

function fakeAuth(error: unknown = null) {
  return { signOut: vi.fn(async (_: { scope: EscopoSaida }) => ({ error })) };
}

describe("sair (lógica)", () => {
  it("local: pede scope 'local' e limpa o cache", async () => {
    const auth = fakeAuth();
    const limparCache = vi.fn();
    expect(await sair("local", { auth, limparCache })).toEqual({ ok: true });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(limparCache).toHaveBeenCalledOnce();
  });

  it("local com erro do servidor: este aparelho sai e o cache é limpo mesmo assim", async () => {
    const limparCache = vi.fn();
    expect(await sair("local", { auth: fakeAuth(new Error("rede")), limparCache })).toEqual({ ok: true });
    expect(limparCache).toHaveBeenCalledOnce();
  });

  it("global: pede scope 'global' e limpa o cache", async () => {
    const auth = fakeAuth();
    const limparCache = vi.fn();
    expect(await sair("global", { auth, limparCache })).toEqual({ ok: true });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(limparCache).toHaveBeenCalledOnce();
  });

  it("global com erro: devolve o erro e não limpa nada (a sessão continua)", async () => {
    const erro = new Error("offline");
    const limparCache = vi.fn();
    expect(await sair("global", { auth: fakeAuth(erro), limparCache })).toEqual({ ok: false, erro });
    expect(limparCache).not.toHaveBeenCalled();
  });

  it("limpa o cache só quando a sessão acaba", () => {
    expect(deveLimparCache("SIGNED_OUT")).toBe(true);
    expect(deveLimparCache("SIGNED_IN")).toBe(false);
    expect(deveLimparCache("TOKEN_REFRESHED")).toBe(false);
    expect(deveLimparCache("USER_UPDATED")).toBe(false);
  });
});

/**
 * Com o supabase-js de verdade: só a rede é falsa. Confere o que vai para o
 * servidor (/logout?scope=...) e o que sobra guardado no aparelho.
 */
describe("sair com supabase-js e react-query de verdade", () => {
  const URL_SB = "https://exemplo.supabase.co";
  const CHAVE_SESSAO = "sb-exemplo-auth-token";

  function montar(respostaLogout: () => Response | Promise<Response>) {
    const guardado = new Map<string, string>();
    const agora = Math.floor(Date.now() / 1000);
    guardado.set(
      CHAVE_SESSAO,
      JSON.stringify({
        access_token: "token-de-acesso",
        refresh_token: "token-de-renovacao",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: agora + 3600,
        user: { id: "u1", aud: "authenticated", email: "a@b.c", app_metadata: {}, user_metadata: {}, created_at: "" },
      }),
    );
    const chamadas: string[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      chamadas.push(url);
      if (url.includes("/auth/v1/logout")) return respostaLogout();
      return new Response("{}", { status: 404 });
    });
    const sb = createClient(URL_SB, "chave-publica", {
      global: { fetch: fetch as unknown as typeof globalThis.fetch },
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: CHAVE_SESSAO,
        storage: {
          getItem: (k) => guardado.get(k) ?? null,
          setItem: (k, v) => void guardado.set(k, v),
          removeItem: (k) => void guardado.delete(k),
        },
      },
    });
    const qc = new QueryClient();
    qc.setQueryData(["animais", "fazenda-1"], [{ brinco: "001" }]);
    const deps = { auth: sb.auth, limparCache: () => qc.clear() };
    return { sb, qc, deps, guardado, chamadas };
  }

  const ok = () => new Response(null, { status: 204 });

  it("Sair (local): manda scope=local, apaga a sessão e o cache deste aparelho", async () => {
    const { qc, deps, guardado, chamadas } = montar(ok);
    expect(await sair("local", deps)).toEqual({ ok: true });
    expect(chamadas.some((u) => u.includes("/auth/v1/logout?scope=local"))).toBe(true);
    expect(chamadas.some((u) => u.includes("scope=global"))).toBe(false);
    expect(guardado.has(CHAVE_SESSAO)).toBe(false);
    expect(qc.getQueryData(["animais", "fazenda-1"])).toBeUndefined();
  });

  it("Sair (local) sem internet: o aparelho sai do mesmo jeito", async () => {
    const { qc, deps, guardado } = montar(() => Promise.reject(new TypeError("Failed to fetch")));
    expect((await sair("local", deps)).ok).toBe(true);
    expect(guardado.has(CHAVE_SESSAO)).toBe(false);
    expect(qc.getQueryData(["animais", "fazenda-1"])).toBeUndefined();
  });

  it("Sair de todos: manda scope=global, apaga a sessão e o cache", async () => {
    const { qc, deps, guardado, chamadas } = montar(ok);
    expect(await sair("global", deps)).toEqual({ ok: true });
    expect(chamadas.some((u) => u.includes("/auth/v1/logout?scope=global"))).toBe(true);
    expect(guardado.has(CHAVE_SESSAO)).toBe(false);
    expect(qc.getQueryData(["animais", "fazenda-1"])).toBeUndefined();
  });

  it("Sair de todos com falha no servidor: avisa e não finge que saiu", async () => {
    const { qc, deps, guardado } = montar(
      () => new Response(JSON.stringify({ message: "erro" }), { status: 500, headers: { "content-type": "application/json" } }),
    );
    const r = await sair("global", deps);
    expect(r.ok).toBe(false);
    expect(guardado.has(CHAVE_SESSAO)).toBe(true);
    expect(qc.getQueryData(["animais", "fazenda-1"])).toEqual([{ brinco: "001" }]);
  });
});

/** Garante que nenhum botão "Sair" volte a sair de todos os aparelhos sem querer. */
describe("pontos do app que chamam signOut", () => {
  const raiz = path.resolve(import.meta.dirname, "..");
  function arquivos(dir: string): string[] {
    return readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      if (statSync(p).isDirectory()) return arquivos(p);
      return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
    });
  }
  const fontes = arquivos(raiz).map((p) => ({ p: path.relative(raiz, p), s: readFileSync(p, "utf8") }));

  it("fora de auth/, supabase.auth.signOut só aparece com scope 'local'", () => {
    const fora = fontes.filter(
      ({ p, s }) => !p.startsWith("auth" + path.sep) && [...s.matchAll(/auth\.signOut\(([^)]*)\)/g)].some((m) => !/scope:\s*["']local["']/.test(m[1])),
    );
    expect(fora.map((f) => f.p)).toEqual([]);
  });

  it("nenhum onClick passa o evento do clique como escopo", () => {
    const ruins = fontes.filter(({ s }) => /onClick=\{signOut\}/.test(s));
    expect(ruins.map((f) => f.p)).toEqual([]);
  });

  it("só Configurações usa o escopo global", () => {
    const globais = fontes.filter(({ s }) => /signOut\(\s*["']global["']\s*\)/.test(s)).map((f) => f.p);
    expect(globais).toEqual([path.join("pages", "Configuracoes.tsx")]);
  });
});
