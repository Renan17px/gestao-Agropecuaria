import { describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { invocarComSessao, sessaoVencida, type DepsFuncao } from "./funcoes";

const http = (status: number) => ({ data: null, error: { context: new Response(JSON.stringify({ error: "x" }), { status }) } });
const ok = (data: unknown) => ({ data, error: null });

function deps(respostas: ReturnType<typeof http | typeof ok>[], erroRenovar: unknown = null) {
  const fila = [...respostas];
  return {
    invoke: vi.fn(async () => fila.shift()!),
    refreshSession: vi.fn(async () => ({ error: erroRenovar })),
    irParaEntrar: vi.fn(),
  } satisfies DepsFuncao;
}

describe("sessaoVencida", () => {
  it("só 401 conta como sessão vencida", () => {
    expect(sessaoVencida(http(401).error)).toBe(true);
    expect(sessaoVencida(http(403).error)).toBe(false);
    expect(sessaoVencida(http(500).error)).toBe(false);
    expect(sessaoVencida(new Error("rede"))).toBe(false);
    expect(sessaoVencida(null)).toBe(false);
  });
});

describe("invocarComSessao", () => {
  it("deu certo de primeira: não renova", async () => {
    const d = deps([ok({ a: 1 })]);
    expect(await invocarComSessao("f", {}, d)).toEqual(ok({ a: 1 }));
    expect(d.refreshSession).not.toHaveBeenCalled();
    expect(d.irParaEntrar).not.toHaveBeenCalled();
  });

  it("erro que não é de sessão: devolve sem renovar", async () => {
    const r = http(400);
    const d = deps([r]);
    expect(await invocarComSessao("f", {}, d)).toBe(r);
    expect(d.refreshSession).not.toHaveBeenCalled();
    expect(d.irParaEntrar).not.toHaveBeenCalled();
  });

  it("401: renova uma vez, repete com o mesmo corpo e devolve o resultado", async () => {
    const d = deps([http(401), ok("feito")]);
    expect(await invocarComSessao("nfe-sincronizar", { farm_id: "x" }, d)).toEqual(ok("feito"));
    expect(d.refreshSession).toHaveBeenCalledOnce();
    expect(d.invoke).toHaveBeenCalledTimes(2);
    expect(d.invoke).toHaveBeenLastCalledWith("nfe-sincronizar", { farm_id: "x" });
    expect(d.irParaEntrar).not.toHaveBeenCalled();
  });

  it("401 e a renovação falha: vai para /entrar sem repetir", async () => {
    const d = deps([http(401)], new Error("refresh_token_not_found"));
    const r = await invocarComSessao("f", {}, d);
    expect(sessaoVencida(r.error)).toBe(true);
    expect(d.invoke).toHaveBeenCalledOnce();
    expect(d.irParaEntrar).toHaveBeenCalledOnce();
  });

  it("401 de novo depois de renovar: vai para /entrar e não tenta uma terceira vez", async () => {
    const d = deps([http(401), http(401)]);
    const r = await invocarComSessao("f", {}, d);
    expect(sessaoVencida(r.error)).toBe(true);
    expect(d.invoke).toHaveBeenCalledTimes(2);
    expect(d.refreshSession).toHaveBeenCalledOnce();
    expect(d.irParaEntrar).toHaveBeenCalledOnce();
  });

  it("depois de renovar, um erro comum (ex. 500) volta para a tela sem mandar ao login", async () => {
    const d = deps([http(401), http(500)]);
    const r = await invocarComSessao("f", {}, d);
    expect((r.error as { context: Response }).context.status).toBe(500);
    expect(d.irParaEntrar).not.toHaveBeenCalled();
  });
});

/** supabase-js de verdade: a segunda chamada sai com o token novo. */
describe("invocarComSessao com supabase-js", () => {
  it("renova o token e repete a chamada com o Authorization novo", async () => {
    const guardado = new Map<string, string>();
    const agora = Math.floor(Date.now() / 1000);
    const usuario = { id: "u1", aud: "authenticated", email: "a@b.c", app_metadata: {}, user_metadata: {}, created_at: "" };
    guardado.set("sb-t", JSON.stringify({ access_token: "velho", refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: agora + 3600, user: usuario }));
    const auths: string[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/auth/v1/token")) {
        return new Response(JSON.stringify({ access_token: "novo", refresh_token: "r2", token_type: "bearer", expires_in: 3600, expires_at: agora + 3600, user: usuario }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/functions/v1/nfe-sincronizar")) {
        const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        const a = h.get("Authorization") ?? "";
        auths.push(a);
        return a === "Bearer novo"
          ? new Response(JSON.stringify({ titulares: [] }), { status: 200, headers: { "content-type": "application/json" } })
          : new Response(JSON.stringify({ error: "Entre de novo para continuar." }), { status: 401, headers: { "content-type": "application/json" } });
      }
      return new Response("{}", { status: 404 });
    });
    const sb = createClient("https://exemplo.supabase.co", "chave-publica", {
      global: { fetch: fetch as unknown as typeof globalThis.fetch },
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "sb-t",
        storage: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => void guardado.set(k, v), removeItem: (k) => void guardado.delete(k) },
      },
    });
    const irParaEntrar = vi.fn();
    const r = await invocarComSessao("nfe-sincronizar", { farm_id: "x" }, {
      invoke: (n, body) => sb.functions.invoke(n, { body }),
      refreshSession: () => sb.auth.refreshSession(),
      irParaEntrar,
    });
    expect(r.error).toBeNull();
    expect(r.data).toEqual({ titulares: [] });
    expect(auths).toEqual(["Bearer velho", "Bearer novo"]);
    expect(irParaEntrar).not.toHaveBeenCalled();
  });
});
