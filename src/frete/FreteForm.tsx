import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ErrorNote, Field, Loading, PageHeader, Panel } from "@/components/ui";
import { fmtBRL, fmtInt, hoje } from "@/lib/format";
import { contaFrete, r2 } from "./calculo";
import { distancia, type Distancia } from "./cidades";
import { Decimal, Dinheiro, Inteiro } from "./campos";
import { SeletorCidade } from "./SeletorCidade";
import { useCaminhoes, useFrete, useFretes, useMotoristas, useSalvar } from "./dados";
import { lembrarMes } from "./comuns";
import type { Frete } from "./tipos";

type Rascunho = Omit<Frete, "id" | "farm_id"> & { id?: string };

const NOVO: Rascunho = {
  numero: "", data: hoje(), cliente: "", produto: "", origem: null, destino: null, distancia_km: null, caminhao_id: null, motorista_id: null,
  peso_t: 0, tarifa: 0, adiantamento: 0, saldo: 0, seguro: 0, pedagio: 0, comissao_pct: 12, km_inicial: null, km_final: null,
  status: "em_andamento", observacao: "",
  adiantamento_recebido_em: null, saldo_recebido_em: null, comissao_paga_em: null, comissao_saldo_paga_em: null,
};

export function FreteForm() {
  const { id } = useParams();
  const existente = useFrete(id);
  if (id && existente.isLoading) return <Loading />;
  if (id && !existente.data) return <div className="mx-auto max-w-3xl"><PageHeader title="Frete não encontrado" /><Link className="btn-secondary" to="/transportes/fretes">Voltar para os fretes</Link></div>;
  return <Formulario inicial={existente.data ?? null} />;
}

function Formulario({ inicial }: { inicial: Frete | null }) {
  const nav = useNavigate();
  const caminhoes = useCaminhoes();
  const motoristas = useMotoristas();
  const todos = useFretes();
  const [f, setF] = useState<Rascunho>(() => inicial ?? { ...NOVO });
  const [seguroManual, setSeguroManual] = useState(!!inicial);
  const [dist, setDist] = useState<{ estado: "ocioso" | "calculando" | "ok" | "erro"; d?: Distancia }>({ estado: "ocioso" });
  const [erros, setErros] = useState<Record<string, string>>({});
  const primeira = useRef(true);
  const salvar = useSalvar<Rascunho>("fretes", (r) => { lembrarMes(f.data.slice(0, 7)); nav(`/transportes/fretes/${r.id}`); });

  const set = <K extends keyof Rascunho>(k: K, v: Rascunho[K]) => setF((x) => ({ ...x, [k]: v }));

  // Seguro padrão: R$ 1,00 por tonelada, até a pessoa digitar outro valor.
  useEffect(() => {
    if (!seguroManual) setF((x) => ({ ...x, seguro: r2(x.peso_t || 0) }));
  }, [f.peso_t, seguroManual]);

  // Distância automática ao escolher origem e destino.
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      if (inicial) return;
    }
    if (!f.origem || !f.destino) return setDist({ estado: "ocioso" });
    let vivo = true;
    setDist({ estado: "calculando" });
    void distancia(f.origem, f.destino).then((d) => {
      if (!vivo) return;
      if (!d) return setDist({ estado: "erro" });
      setDist({ estado: "ok", d });
      setF((x) => ({ ...x, distancia_km: d.km }));
    });
    return () => {
      vivo = false;
    };
  }, [f.origem?.codigo, f.destino?.codigo]); // eslint-disable-line react-hooks/exhaustive-deps

  const conta = useMemo(() => contaFrete(f), [f]);
  const clientes = useMemo(() => [...new Set((todos.data ?? []).map((x) => x.cliente).filter(Boolean))].sort(), [todos.data]);
  const produtos = useMemo(() => [...new Set((todos.data ?? []).map((x) => x.produto).filter(Boolean))].sort(), [todos.data]);
  const antesDiesel = r2(conta.liquido - conta.comissao);

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!f.data) er.data = "Informe a data do carregamento.";
    if (!f.peso_t) er.peso = "Informe o peso em toneladas.";
    if (!f.tarifa) er.tarifa = "Informe a tarifa por tonelada.";
    if (f.km_inicial != null && f.km_final != null && f.km_final < f.km_inicial) er.km = "O KM na chegada é menor que o KM na saída.";
    setErros(er);
    // "Pago" na situação é o usuário confirmando o saldo; voltar atrás desfaz a confirmação.
    const saldo_recebido_em = f.status === "pago" ? f.saldo_recebido_em ?? hoje() : null;
    if (!Object.keys(er).length) salvar.mutate({ ...f, saldo_recebido_em });
  }

  const msgDist =
    dist.estado === "calculando" ? "Calculando a distância pela estrada…"
    : dist.estado === "ok" && dist.d?.fonte === "rota" ? "Calculada pela rota de estrada. Corrija se o caminho for outro."
    : dist.estado === "ok" ? "Estimativa: o serviço de rotas não respondeu, então usamos a linha reta com 30% a mais. Confira."
    : dist.estado === "erro" ? "Não achamos essas cidades no mapa. Digite a distância."
    : "Preenchida sozinha ao escolher origem e destino.";
  const err = (k: string) => erros[k] && <span className="mt-1 block text-xs font-medium text-red-700">{erros[k]}</span>;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        back={<Link to={inicial ? `/transportes/fretes/${inicial.id}` : "/transportes/fretes"} className="mb-1 inline-block text-sm text-stone-500 hover:text-stone-800">← {inicial ? `Frete ${inicial.numero}` : "Fretes"}</Link>}
        title={inicial ? `Editar frete ${inicial.numero}` : "Lançar frete"}
      />
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <form onSubmit={enviar} noValidate className="min-w-0 flex-1 space-y-5">
          <ErrorNote error={salvar.error} />
          <Panel title="Carga">
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nº do frete"><input className="input tabular-nums" inputMode="numeric" placeholder="Ex: 514183" value={f.numero} onChange={(e) => set("numero", e.target.value.replace(/\D/g, "").slice(0, 12))} /></Field>
                <Field label="Data do carregamento"><input className="input" type="date" value={f.data} onChange={(e) => set("data", e.target.value)} />{err("data")}</Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Cliente">
                  <input className="input" list="frete-clientes" placeholder="Ex: Rezende" value={f.cliente} onChange={(e) => set("cliente", e.target.value)} />
                  <datalist id="frete-clientes">{clientes.map((c) => <option key={c} value={c} />)}</datalist>
                </Field>
                <Field label="Produto">
                  <input className="input" list="frete-produtos" maxLength={120} placeholder="Ex: Soja em grão" value={f.produto} onChange={(e) => set("produto", e.target.value)} />
                  <datalist id="frete-produtos">{produtos.map((p) => <option key={p} value={p} />)}</datalist>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Peso"><Decimal casas={3} sufixo="t" placeholder="Ex: 48,92" value={f.peso_t || null} onChange={(n) => set("peso_t", n ?? 0)} />{err("peso")}</Field>
                <Field label="Tarifa por tonelada"><Dinheiro value={f.tarifa} onChange={(n) => set("tarifa", n ?? 0)} />{err("tarifa")}</Field>
              </div>
            </div>
          </Panel>

          <Panel title="Rota">
            <div className="space-y-4">
              <SeletorCidade rotulo="Origem" valor={f.origem} onChange={(c) => set("origem", c)} />
              <SeletorCidade rotulo="Destino" valor={f.destino} onChange={(c) => set("destino", c)} />
              <Field label="Distância" hint={<span aria-live="polite">{msgDist}</span>}>
                <div className="max-w-[14rem]"><Inteiro sufixo="km" value={f.distancia_km} onChange={(n) => set("distancia_km", n)} /></div>
              </Field>
            </div>
          </Panel>

          <Panel title="Caminhão e motorista">
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Caminhão" hint={!caminhoes.data?.length && <Link className="underline" to="/transportes/caminhoes">Cadastrar caminhão</Link>}>
                  <select className="input" value={f.caminhao_id ?? ""} onChange={(e) => set("caminhao_id", e.target.value || null)}>
                    <option value="">Escolher caminhão</option>
                    {caminhoes.data?.filter((c) => c.ativo || c.id === f.caminhao_id).map((c) => <option key={c.id} value={c.id}>{c.placa}{c.modelo ? ` (${c.modelo})` : ""}</option>)}
                  </select>
                </Field>
                <Field label="Motorista" hint={!motoristas.data?.length && <Link className="underline" to="/transportes/motoristas">Cadastrar motorista</Link>}>
                  <select className="input" value={f.motorista_id ?? ""} onChange={(e) => {
                    const m = motoristas.data?.find((x) => x.id === e.target.value);
                    setF((x) => ({ ...x, motorista_id: e.target.value || null, comissao_pct: m ? m.comissao_pct : x.comissao_pct }));
                  }}>
                    <option value="">Escolher motorista</option>
                    {motoristas.data?.filter((m) => m.ativo || m.id === f.motorista_id).map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                  </select>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="KM na saída" hint="Pode informar depois."><Inteiro sufixo="km" value={f.km_inicial} onChange={(n) => set("km_inicial", n)} /></Field>
                <Field label="KM na chegada" hint="Pode informar depois."><Inteiro sufixo="km" value={f.km_final} onChange={(n) => set("km_final", n)} />{err("km")}</Field>
              </div>
            </div>
          </Panel>

          <Panel title="Valores">
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Adiantamento"><Dinheiro value={f.adiantamento} onChange={(n) => set("adiantamento", n ?? 0)} /></Field>
                <div>
                  <Field label="Saldo"><Dinheiro value={f.saldo} onChange={(n) => set("saldo", n ?? 0)} /></Field>
                  <p className="mt-1 text-xs text-stone-500">
                    {conta.bruto && f.adiantamento ? <>Bruto menos adiantamento, seguro e pedágio: {fmtBRL(conta.saldoPrevisto)}.{" "}
                      {Math.abs(conta.saldoPrevisto - f.saldo) > 0.004 && conta.saldoPrevisto > 0 && <button type="button" className="font-medium text-capim-escuro underline" onClick={() => set("saldo", conta.saldoPrevisto)}>Usar este valor</button>}
                    </> : "Valor bruto menos adiantamento, seguro e pedágio."}
                  </p>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Seguro" hint={seguroManual ? "Já vem descontado do saldo." : "R$ 1,00 por tonelada, já descontado do saldo. Pode mudar."}>
                  <Dinheiro value={f.seguro} onChange={(n) => { setSeguroManual(true); set("seguro", n ?? 0); }} />
                </Field>
                <Field label="Pedágio" hint="Já vem descontado do saldo."><Dinheiro value={f.pedagio} onChange={(n) => set("pedagio", n ?? 0)} /></Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Comissão do motorista" hint="Sobre o adiantamento e sobre o saldo."><Decimal casas={2} sufixo="%" value={f.comissao_pct} onChange={(n) => set("comissao_pct", Math.min(n ?? 0, 100))} /></Field>
                <Field label="Situação">
                  <select className="input" value={f.status} onChange={(e) => set("status", e.target.value as Frete["status"])}>
                    <option value="em_andamento">Em andamento</option>
                    <option value="finalizado">Finalizado</option>
                    <option value="pago">Pago</option>
                  </select>
                </Field>
              </div>
              <Field label="Observação"><textarea className="input min-h-20" value={f.observacao} onChange={(e) => set("observacao", e.target.value)} /></Field>
            </div>
          </Panel>

          {/* No celular esta faixa gruda acima da barra de baixo: dá para salvar
              de qualquer ponto do formulário, vendo quanto sobra. */}
          <div className="barra-salvar flex items-center gap-2">
            <p className="mr-auto min-w-0 leading-tight md:hidden">
              <span className="block text-xs text-stone-500">Sobra antes do diesel</span>
              <span className={`numero text-lg ${antesDiesel < 0 ? "text-barro-texto" : "text-capim-escuro"}`}>{fmtBRL(antesDiesel)}</span>
            </p>
            <button className="btn-primary" disabled={salvar.isPending}>{salvar.isPending ? "Salvando…" : "Salvar frete"}</button>
            <Link className="btn-secondary" to={inicial ? `/transportes/fretes/${inicial.id}` : "/transportes/fretes"}>Cancelar</Link>
          </div>
        </form>

        <aside aria-label="Conta do frete" className="painel w-full p-5 lg:sticky lg:top-6 lg:w-80">
          <h2 className="font-semibold">Conta do frete</h2>
          <p className="mt-1 text-xs text-stone-500">Atualiza enquanto você digita. Diesel entra depois, a cada abastecimento.</p>
          <dl className="mt-3 divide-y divide-stone-100 text-sm">
            <div className="flex justify-between py-2"><dt>Valor bruto</dt><dd className="numero-sm">{fmtBRL(conta.bruto)}</dd></div>
            <div className="flex justify-between py-2 font-semibold"><dt>Frete líquido</dt><dd className="numero-sm">{fmtBRL(conta.liquido)}</dd></div>
            <div className="flex justify-between py-2"><dt>Valor por tonelada</dt><dd className="numero-sm">{fmtBRL(conta.porTonelada)}</dd></div>
            <div className="flex justify-between py-2"><dt>Comissão</dt><dd className="numero-sm">{fmtBRL(-conta.comissao)}</dd></div>
            {f.distancia_km ? <div className="flex justify-between py-2"><dt>Distância</dt><dd className="numero-sm">{fmtInt(f.distancia_km)} km</dd></div> : null}
            <div className="flex items-baseline justify-between gap-3 pt-3 font-semibold"><dt>Sobra antes do diesel</dt><dd className={`numero text-xl ${antesDiesel < 0 ? "text-barro-texto" : "text-capim-escuro"}`}>{fmtBRL(antesDiesel)}</dd></div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
