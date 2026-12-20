/**
 * Worker do site: serve o app (assets) e, em /camadas/..., busca as camadas oficiais
 * (CAR e embargos do IBAMA) nos servidores do governo, que não liberam o navegador.
 * Só fala com os endereços de src/mapa/camadas/oficiaisProxy.ts e guarda em cache.
 */
import { safeProperties, upstreamInfoUrl, upstreamTileUrl } from "../src/mapa/camadas/oficiaisProxy";

interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
}

const TILE_TTL = 24 * 3600;
const INFO_TTL = 3600;

export async function handleCamadas(req: Request, fetcher: typeof fetch = fetch): Promise<Response> {
  if (req.method !== "GET") return new Response("Método não permitido", { status: 405 });
  const url = new URL(req.url);
  const uf = url.searchParams.get("uf")?.toLowerCase() ?? null;
  const tile = url.pathname.match(/^\/camadas\/tile\/([a-z]+)\/(\d+)\/(\d+)\/(\d+)\.png$/);
  const info = url.pathname.match(/^\/camadas\/info\/([a-z]+)$/);
  let upstream: string | null = null;
  if (tile) upstream = upstreamTileUrl(tile[1], Number(tile[2]), Number(tile[3]), Number(tile[4]), uf);
  else if (info) upstream = upstreamInfoUrl(info[1], Number(url.searchParams.get("lon")), Number(url.searchParams.get("lat")), uf);
  if (!upstream) return new Response("Pedido inválido", { status: 400 });

  const ttl = tile ? TILE_TTL : INFO_TTL;
  let res: Response;
  try {
    res = await fetcher(upstream, {
      headers: { "User-Agent": "KN3-Agropecuaria/1.0 (camadas publicas)" },
      signal: AbortSignal.timeout(20_000),
      // Cache da borda do Cloudflare: o mesmo tile não volta ao governo por 1 dia.
      cf: { cacheTtl: ttl, cacheEverything: true },
    } as RequestInit);
  } catch {
    return new Response("Servidor oficial não respondeu", { status: 504 });
  }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok) return new Response(`Servidor oficial respondeu ${res.status}`, { status: 502 });
  if (tile) {
    // GeoServer devolve XML de erro com status 200: não repassa como imagem.
    if (!type.startsWith("image/")) return new Response("Servidor oficial não devolveu imagem", { status: 502 });
    return new Response(res.body, { headers: { "content-type": type, "cache-control": `public, max-age=${ttl}` } });
  }
  if (!type.includes("json")) return new Response("Servidor oficial não devolveu dados", { status: 502 });
  const j = (await res.json()) as { features?: Array<{ properties?: Record<string, unknown> }> };
  const features = (j.features ?? []).slice(0, 10).map((f) => ({ properties: safeProperties(f.properties ?? {}) }));
  return new Response(JSON.stringify({ features }), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${ttl}` },
  });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/camadas/")) return handleCamadas(req);
    return env.ASSETS.fetch(req);
  },
};
