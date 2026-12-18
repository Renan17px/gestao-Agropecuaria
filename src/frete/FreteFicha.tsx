import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Fuel, Pencil, Plus, Trash2 } from "lucide-react";
import { ErrorNote, Field, Loading, Modal, PageHeader, Panel, Table, confirmar } from "@/components/ui";
import { usePode } from "@/farm/FarmProvider";
import { fmtBRL, fmtData, fmtInt, fmtNum, hoje } from "@/lib/format";
import { QuemFez } from "@/components/QuemFez";
import { contaFrete } from "./calculo";
import { nomeCidade } from "./cidades";
import { Decimal, Dinheiro, Inteiro } from "./campos";
import { useAbastecimentos, useApagar, useCaminhoes, useFrete, useGastosDoFrete, useMotoristas, useSalvar } from "./dados";
import { EtiquetaStatus, Placa, fmt2 } from "./comuns";
import { CATEGORIAS_GASTO, type Abastecimento, type Frete, type GastoCaminhao } from "./tipos";

export function FreteFicha() {
  const { id } = useParams();
  const nav = useNavigate();
  const pode = usePode();
  const edita = pode.editar("frete");
  const q = useFrete(id);
  const abastQ = useAbastecimentos(id ? [id] : undefined);
  const gastosQ = useGastosDoFrete(id);
  const cam = useCaminhoes().data?.find((c) => c.id === q.data?.caminhao_id);
  const mot = useMotoristas().data?.find((m) => m.id === q.data?.motorista_id);
  const [modal, setModal] = useState<"" | "abast" | "gasto" | "km">("");
  const salvarFrete = useSalvar<Partial<Frete> & { id: string }>("fretes");
  const apagarFrete = useApagar("fretes", () => nav("/transportes/fretes"));
  const apagarAbast = useApagar("frete_abastecimentos");
  const apagarGasto = useApagar("frete_gastos");

  if (q.isLoading) return <Loading />;
  const f = q.data;
  if (!f) return <div className="mx-auto max-w-3xl"><PageHeader title="Frete não encontrado" /><Link className="btn-secondary" to="/transportes/fretes">Voltar para os fretes</Link></div>;

  const abast = (abastQ.data ?? []).slice().sort((a, b) => a.data.localeCompare(b.data));
  const gastos = (gastosQ.data ?? []).slice().sort((a, b) => a.data.localeCompare(b.data));
  const c = contaFrete(f, abast, gastos);
  const falta = c.sobra < 0;
  const partes = [
    { n: "Diesel", v: c.diesel, cor: "bg-carvao" },
    { n: "Comissão", v: c.comissao, cor: "bg-stone-500" },
    { n: "Outros gastos", v: c.outrosGastos, cor: "bg-palha-texto" },
    { n: "Sobra", v: Math.max(c.sobra, 0), cor: "bg-campo-700" },
  ].filter((p) => p.v > 0);
  const base = Math.max(c.liquido, c.despesas, 1);
  const primeiro = mot?.nome.split(" ")[0] ?? "motorista";
  const pct = fmtNum(f.comissao_pct, 2);
  const frase = [f.cliente, f.origem && f.destino ? `de ${nomeCidade(f.origem)} para ${nomeCidade(f.destino)}` : ""].filter(Boolean).join(", ");
  const proximo = f.status === "em_andamento" ? "finalizado" : f.status === "finalizado" ? "pago" : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <Link to={`/transportes/fretes?mes=${f.data.slice(0, 7)}`} className="mb-1 inline-block text-sm text-stone-500 hover:text-stone-800">← Fretes</Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="titulo-app">Frete {f.numero || "sem número"}</h1>
            <EtiquetaStatus status={f.status} />
          </div>
          <p className="mt-2 max-w-2xl text-stone-700">
            {frase ? frase + ". " : ""}Carregado em {fmtData(f.data)}{cam ? ` no ${cam.placa}` : ""}{mot ? `, com ${mot.nome}` : ""}.
          </p>
          {edita && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Link className="btn-secondary" to={`/transportes/fretes/${f.id}/editar`}><Pencil className="h-4 w-4" /> Editar frete</Link>
              <button className="btn-secondary" onClick={() => setModal("abast")}><Fuel className="h-4 w-4" /> Lançar abastecimento</button>
              <button className="btn-secondary" onClick={() => setModal("gasto")}><Plus className="h-4 w-4" /> Lançar gasto</button>
              {proximo && <button className="btn-secondary" disabled={salvarFrete.isPending} onClick={() => salvarFrete.mutate({ id: f.id, status: proximo, ...(proximo === "pago" && { saldo_recebido_em: hoje() }) })}>{proximo === "finalizado" ? "Marcar como finalizado" : "Marcar como pago"}</button>}
            </div>
          )}
        </div>
        <Placa rotulo={falta ? "Faltou neste frete" : "Sobrou neste frete"} valor={fmtBRL(Math.abs(c.sobra))} falta={falta} sub={`${fmtBRL(c.porTonelada)} por tonelada antes dos gastos`} />
      </div>
      <ErrorNote error={salvarFrete.error || apagarFrete.error || apagarAbast.error || apagarGasto.error} />

      <section aria-labelledby="para-onde" className="space-y-2">
        <h2 id="para-onde" className="font-semibold">Para onde foi o frete líquido de {fmtBRL(c.liquido)}</h2>
        {/* A barra só mostra a proporção; nomes e valores ficam na legenda, que nunca fica apertada. */}
        <div aria-hidden className="flex h-5 overflow-hidden rounded-md bg-stone-200">
          {partes.map((p) => (
            <div key={p.n} className={`${p.cor} min-w-[4px] border-r-2 border-cal last:border-r-0`} style={{ width: `${(p.v / base) * 100}%` }} title={`${p.n}: ${fmtBRL(p.v)}`} />
          ))}
        </div>
        <div aria-hidden className="h-1" style={{ background: "repeating-linear-gradient(90deg, var(--color-ouro) 0 28px, transparent 28px 48px)" }} />
        <ul className="grid grid-cols-2 gap-x-6 gap-y-3 pt-1 lg:grid-cols-4">
          {partes.map((p) => (
            <li key={p.n} className="flex items-start gap-2.5">
              <span aria-hidden className={`${p.cor} mt-1 h-3 w-3 shrink-0 rounded-sm`} />
              <span className="min-w-0">
                <span className="block text-sm text-stone-600">{p.n} <span className="text-stone-400">{Math.round((p.v / base) * 100)}%</span></span>
                <span className="numero-sm block text-base">{fmtBRL(p.v)}</span>
              </span>
            </li>
          ))}
        </ul>
        {falta && <p className="text-sm font-medium text-barro-texto">Os gastos passaram o frete líquido em {fmtBRL(-c.sobra)}.</p>}
      </section>

      <div className="grid gap-5 md:grid-cols-3">
        <Panel title="Carga">
          <Linhas linhas={[...(f.produto ? [["Produto", f.produto] as [string, string]] : []), ["Peso", `${fmtNum(f.peso_t, 3)} t`], ["Tarifa", `${fmtBRL(f.tarifa)} por t`], ["Valor bruto", fmtBRL(c.bruto)], ...(f.distancia_km ? [["Distância", `${fmtInt(f.distancia_km)} km`] as [string, string]] : [])]} />
        </Panel>
        <Panel title="Recebimentos">
          <Linhas linhas={[["Adiantamento", fmtBRL(f.adiantamento)], ["Saldo", fmtBRL(f.saldo)]]} total={["Frete líquido", fmtBRL(c.liquido)]} />
          {(f.seguro > 0 || f.pedagio > 0) && <p className="mt-2 text-xs text-stone-500">O saldo já vem sem {[f.seguro > 0 && `seguro (${fmtBRL(f.seguro)})`, f.pedagio > 0 && `pedágio (${fmtBRL(f.pedagio)})`].filter(Boolean).join(" e ")}.</p>}
        </Panel>
        <Panel title={`Comissão de ${primeiro} (${pct}%)`}>
          <Linhas linhas={[["Sobre o adiantamento", fmtBRL(c.comissaoAdiantamento)], ["Sobre o saldo", fmtBRL(c.comissaoSaldo)]]} total={["Total", fmtBRL(c.comissao)]} />
        </Panel>
      </div>

      <Panel title="Abastecimentos" flush actions={edita && <button className="btn-secondary btn-sm" onClick={() => setModal("abast")}><Plus className="h-3.5 w-3.5" /> Lançar</button>}>
        {abast.length === 0 ? <p className="px-4 py-6 text-sm text-stone-500">Nenhum abastecimento lançado neste frete.</p> : (
          <Table head={<tr><th>Data</th><th>Posto</th><th className="num">Litros</th><th className="num">R$ por litro</th><th className="num">Total pago</th>{edita && <th><span className="sr-only">Ações</span></th>}</tr>}>
            {abast.map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap">{fmtData(a.data)}<QuemFez row={a} /></td><td>{a.posto}</td>
                <td className="num">{fmtNum(a.litros, 3)}</td><td className="num">{fmtNum(a.total / a.litros, 3)}</td><td className="num">{fmt2(a.total)}</td>
                {edita && <td className="num"><button className="btn-ghost btn-sm" aria-label={`Excluir abastecimento de ${fmtData(a.data)}`} onClick={() => confirmar("Excluir este abastecimento?") && apagarAbast.mutate(a.id)}><Trash2 className="h-4 w-4" /></button></td>}
              </tr>
            ))}
            <tr className="font-semibold">
              <td colSpan={2}>{abast.length} {abast.length === 1 ? "abastecimento" : "abastecimentos"}</td>
              <td className="num">{fmtNum(c.litros, 3)}</td><td className="num">{fmtNum(c.diesel / c.litros, 3)}</td><td className="num">{fmtBRL(c.diesel)}</td>{edita && <td />}
            </tr>
          </Table>
        )}
      </Panel>

      <Panel title="Outros gastos da viagem" flush actions={edita && <button className="btn-secondary btn-sm" onClick={() => setModal("gasto")}><Plus className="h-3.5 w-3.5" /> Lançar</button>}>
        {gastos.length === 0 ? <p className="px-4 py-6 text-sm text-stone-500">Nenhum gasto extra nesta viagem.</p> : (
          <Table head={<tr><th>Data</th><th>Categoria</th><th>Descrição</th><th className="num">Valor</th>{edita && <th><span className="sr-only">Ações</span></th>}</tr>}>
            {gastos.map((g) => (
              <tr key={g.id}>
                <td className="whitespace-nowrap">{fmtData(g.data)}</td><td>{g.categoria}</td><td>{g.descricao}</td><td className="num">{fmt2(g.valor)}</td>
                {edita && <td className="num"><button className="btn-ghost btn-sm" aria-label="Excluir gasto" onClick={() => confirmar("Excluir este gasto?") && apagarGasto.mutate(g.id)}><Trash2 className="h-4 w-4" /></button></td>}
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel title="Quilometragem" actions={edita && <button className="btn-secondary btn-sm" onClick={() => setModal("km")}>{c.kmRodado ? "Corrigir KM" : "Informar KM"}</button>}>
        {c.kmRodado ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><div className="text-sm text-stone-500">Saída e chegada</div><div className="numero-sm">{fmtInt(f.km_inicial)} a {fmtInt(f.km_final)}</div></div>
            <div><div className="text-sm text-stone-500">Rodados</div><div className="numero-sm">{fmtInt(c.kmRodado)} km</div></div>
            <div><div className="text-sm text-stone-500">Consumo</div><div className="numero-sm">{c.consumo ? `${fmtNum(c.consumo, 2)} km/L` : "—"}</div></div>
            <div><div className="text-sm text-stone-500">Custo por km</div><div className="numero-sm">{fmtBRL(c.custoPorKm)}</div></div>
          </div>
        ) : <p className="text-sm text-stone-500">Informe o KM de saída e de chegada para ver o consumo em km por litro e o custo por km deste frete.</p>}
      </Panel>

      {f.observacao && <Panel title="Observação"><p className="whitespace-pre-line text-sm">{f.observacao}</p></Panel>}

      {pode.editar("frete") && (
        <button className="btn-danger" onClick={() => confirmar(`Excluir o frete ${f.numero} com os abastecimentos e gastos dele? Isso não pode ser desfeito.`) && apagarFrete.mutate(f.id)}>
          <Trash2 className="h-4 w-4" /> Excluir frete
        </button>
      )}

      <AbastecimentoModal open={modal === "abast"} onClose={() => setModal("")} freteId={f.id} />
      <GastoModal open={modal === "gasto"} onClose={() => setModal("")} frete={f} />
      <KmModal open={modal === "km"} onClose={() => setModal("")} frete={f} />
    </div>
  );
}

function Linhas({ linhas, total }: { linhas: [string, string][]; total?: [string, string] }) {
  return (
    <dl className="divide-y divide-stone-100 text-sm">
      {linhas.map(([l, v]) => <div key={l} className="flex justify-between gap-3 py-1.5"><dt className="text-stone-600">{l}</dt><dd className="numero-sm whitespace-nowrap">{v}</dd></div>)}
      {total && <div className="flex justify-between gap-3 pt-2 font-semibold"><dt>{total[0]}</dt><dd className="numero-sm whitespace-nowrap">{total[1]}</dd></div>}
    </dl>
  );
}

function AbastecimentoModal({ open, onClose, freteId }: { open: boolean; onClose: () => void; freteId: string }) {
  const [a, setA] = useState({ data: hoje(), posto: "", litros: null as number | null, total: 0 });
  const [erro, setErro] = useState<string | null>(null);
  const salvar = useSalvar<Partial<Abastecimento>>("frete_abastecimentos", () => { setA({ data: hoje(), posto: "", litros: null, total: 0 }); onClose(); });
  const enviar = () => {
    if (!a.litros || !a.total) return setErro("Informe os litros e o total pago.");
    setErro(null);
    salvar.mutate({ frete_id: freteId, data: a.data, posto: a.posto, litros: a.litros, total: a.total });
  };
  return (
    <Modal open={open} onClose={onClose} title="Lançar abastecimento" footer={<><button className="btn-secondary" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={enviar}>Salvar abastecimento</button></>}>
      <div className="space-y-3">
        {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
        <ErrorNote error={salvar.error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Data"><input className="input" type="date" value={a.data} onChange={(e) => setA({ ...a, data: e.target.value })} /></Field>
          <Field label="Posto ou cidade"><input className="input" placeholder="Ex: Tailândia (PA)" value={a.posto} onChange={(e) => setA({ ...a, posto: e.target.value })} /></Field>
          <Field label="Litros"><Decimal casas={3} sufixo="L" value={a.litros} onChange={(n) => setA({ ...a, litros: n })} /></Field>
          <Field label="Total pago" hint={a.litros && a.total ? `R$ ${fmtNum(a.total / a.litros, 3)} por litro` : "O preço por litro é calculado."}><Dinheiro value={a.total} onChange={(n) => setA({ ...a, total: n ?? 0 })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function GastoModal({ open, onClose, frete }: { open: boolean; onClose: () => void; frete: Frete }) {
  const vazio = { data: hoje(), categoria: "Alimentação e estadia", descricao: "", valor: 0 };
  const [g, setG] = useState(vazio);
  const [erro, setErro] = useState<string | null>(null);
  const salvar = useSalvar<Partial<GastoCaminhao>>("frete_gastos", () => { setG(vazio); onClose(); });
  const enviar = () => {
    if (!g.valor) return setErro("Informe o valor.");
    setErro(null);
    salvar.mutate({ ...g, frete_id: frete.id, caminhao_id: frete.caminhao_id });
  };
  return (
    <Modal open={open} onClose={onClose} title="Lançar gasto da viagem" footer={<><button className="btn-secondary" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={enviar}>Salvar gasto</button></>}>
      <div className="space-y-3">
        {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
        <ErrorNote error={salvar.error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Data"><input className="input" type="date" value={g.data} onChange={(e) => setG({ ...g, data: e.target.value })} /></Field>
          <Field label="Categoria"><select className="input" value={g.categoria} onChange={(e) => setG({ ...g, categoria: e.target.value })}>{CATEGORIAS_GASTO.map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Descrição"><input className="input" placeholder="Ex: Borracharia em Redenção" value={g.descricao} onChange={(e) => setG({ ...g, descricao: e.target.value })} /></Field>
          <Field label="Valor"><Dinheiro value={g.valor} onChange={(n) => setG({ ...g, valor: n ?? 0 })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function KmModal({ open, onClose, frete }: { open: boolean; onClose: () => void; frete: Frete }) {
  const [ki, setKi] = useState(frete.km_inicial);
  const [kf, setKf] = useState(frete.km_final);
  const [erro, setErro] = useState<string | null>(null);
  const salvar = useSalvar<Partial<Frete> & { id: string }>("fretes", onClose);
  const enviar = () => {
    if (ki != null && kf != null && kf < ki) return setErro("O KM na chegada é menor que o KM na saída.");
    setErro(null);
    salvar.mutate({ id: frete.id, km_inicial: ki, km_final: kf });
  };
  return (
    <Modal open={open} onClose={onClose} title="Quilometragem" footer={<><button className="btn-secondary" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={salvar.isPending} onClick={enviar}>Salvar KM</button></>}>
      <div className="space-y-3">
        {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
        <ErrorNote error={salvar.error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="KM na saída"><Inteiro sufixo="km" value={ki} onChange={setKi} /></Field>
          <Field label="KM na chegada"><Inteiro sufixo="km" value={kf} onChange={setKf} /></Field>
        </div>
      </div>
    </Modal>
  );
}
