// Consultas públicas de endereço, sem chave: CEP pela ViaCEP e CNPJ pela BrasilAPI.
// Servem só para preencher o formulário; a pessoa confere antes de emitir.
import { HttpError } from "./http.ts";

async function getJson(url: string): Promise<Record<string, any> | null> {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new HttpError(502, `A consulta de endereço não respondeu agora (${res.status}). Preencha à mão.`);
  return await res.json();
}

export async function buscarCep(cep: string) {
  if (cep.length !== 8) throw new HttpError(400, "CEP deve ter 8 dígitos.");
  const r = await getJson(`https://viacep.com.br/ws/${cep}/json/`);
  if (!r || r.erro) throw new HttpError(404, "CEP não encontrado.");
  return {
    cep,
    logradouro: r.logradouro ?? "",
    bairro: r.bairro ?? "",
    codigo_municipio: String(r.ibge ?? ""),
    cidade: r.localidade ?? "",
    uf: r.uf ?? "",
    complemento: r.complemento ?? "",
  };
}

export async function buscarCnpj(cnpj: string) {
  if (cnpj.length !== 14) throw new HttpError(400, "CNPJ deve ter 14 dígitos.");
  const r = await getJson(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
  if (!r) throw new HttpError(404, "CNPJ não encontrado.");
  return {
    nome: r.razao_social ?? "",
    logradouro: [r.descricao_tipo_de_logradouro, r.logradouro].filter(Boolean).join(" "),
    numero: r.numero ?? "",
    complemento: r.complemento ?? "",
    bairro: r.bairro ?? "",
    cep: String(r.cep ?? "").replace(/\D/g, ""),
    uf: r.uf ?? "",
    cidade: r.municipio ?? "",
    codigo_municipio: r.codigo_municipio_ibge ? String(r.codigo_municipio_ibge) : "",
    email: r.email ?? "",
  };
}
