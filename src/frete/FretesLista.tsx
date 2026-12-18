import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Download, Plus, Truck } from "lucide-react";
import { EmptyState, ErrorNote, Loading, PageHeader, Panel, Table } from "@/components/ui";
import { usePode } from "@/farm/FarmProvider";
import { byId } from "@/lib/db";
import { fmtBRL, fmtData } from "@/lib/format";
import { baixarCsv } from "@/lib/csv";
import { contaFrete } from "./calculo";
import { nomeCidade, normalizar } from "./cidades";
import { useAbastecimentos, useCaminhoes, useFretes, useGastos, useMotoristas } from "./dados";
import { EtiquetaStatus, SeletorMes, fmt2, limitesMes, useMes, AvisoOutroMes } from "./comuns";
import type { Frete, StatusFrete } from "./tipos";

export const rota = (f: Pick<Frete, "origem" | "destino">) => (f.origem && f.destino ? `${nomeCidade(f.origem)} para ${nomeCidade(f.destino)}` : "");

export function FretesLista() {
  const pode = usePode();
  const nav = useNavigate();
  const [mes, setMes] = useMes();
  const [busca, setBusca] = useState("");
  const [cam, setCam] = useState("");
  const [status, setStatus] = useState<"" | StatusFrete>("");
  const { de, ate } = limitesMes(mes);
  const fretesQ = useFretes(de, ate);
  const ids = fretesQ.data?.map((f) => f.id);
  const abast = useAbastecimentos(ids);
  const gastos = useGastos(de, ate, ids);
  const camMap = byId(useCaminhoes().data);
  const motMap = byId(useMotoristas().data);

  const linhas = useMemo(() => {
    const q = normalizar(busca);
    return (fretesQ.data ?? [])
      .filter((f) => (!cam || f.caminhao_id === cam) && (!status || f.status === status))
      .filter((f) => !q || normalizar(`${f.numero} ${f.cliente} ${f.produto} ${rota(f)}`).includes(q))
      .map((f) => ({ f, c: contaFrete(f, (abast.data ?? []).filter((a) => a.frete_id === f.id), (gastos.data ?? []).filter((g) => g.frete_id === f.id)) }));
  }, [fretesQ.data, abast.data, gastos.data, busca, cam, status]);
  const tot = linhas.reduce((s, { f, c }) => ({ t: s.t + f.peso_t, l: s.l + c.liquido, so: s.so + c.sobra }), { t: 0, l: 0, so: 0 });

  function exportar() {
    baixarCsv(`fretes-${mes}`, ["Nº", "Data", "Cliente", "Produto", "Rota", "Distância (km)", "Caminhão", "Motorista", "Peso (t)", "Tarifa", "Bruto", "Adiantamento", "Saldo", "Seguro", "Frete líquido", "R$ por t", "Diesel", "Litros", "Comissão", "Pedágio", "Outros gastos", "Sobra", "KM rodado", "Situação"],
      linhas.map(({ f, c }) => [f.numero, fmtData(f.data), f.cliente, f.produto, rota(f), f.distancia_km, f.caminhao_id ? camMap.get(f.caminhao_id)?.placa : "", f.motorista_id ? motMap.get(f.motorista_id)?.nome : "", f.peso_t, f.tarifa, c.bruto, f.adiantamento, f.saldo, f.seguro, c.liquido, c.porTonelada, c.diesel, c.litros, c.comissao, c.pedagio, c.outrosGastos, c.sobra, c.kmRodado, f.status]));
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Fretes" description="Cada frete com o que entrou, o que saiu e quanto sobrou." actions={pode.editar("frete") && <Link className="btn-primary" to="/transportes/fretes/novo"><Plus className="h-4 w-4" /> Lançar frete</Link>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SeletorMes mes={mes} onChange={setMes} />
        <input className="input w-full sm:w-64" type="search" placeholder="Número, cliente, produto ou cidade" aria-label="Buscar frete" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="input w-auto" value={cam} onChange={(e) => setCam(e.target.value)} aria-label="Caminhão">
          <option value="">Todos os caminhões</option>
          {[...camMap.values()].map((c) => <option key={c.id} value={c.id}>{c.placa}</option>)}
        </select>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as StatusFrete | "")} aria-label="Situação">
          <option value="">Todas as situações</option>
          <option value="em_andamento">Em andamento</option>
          <option value="finalizado">Finalizado</option>
          <option value="pago">Pago</option>
        </select>
        <button className="btn-secondary ml-auto" onClick={exportar} disabled={!linhas.length}><Download className="h-4 w-4" /> Exportar CSV</button>
      </div>
      <ErrorNote error={fretesQ.error || abast.error || gastos.error} />
      <Panel flush>
        {fretesQ.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Nº</th><th>Data</th><th>Cliente e rota</th><th className="hidden md:table-cell">Caminhão</th><th className="num hidden sm:table-cell">Peso (t)</th><th className="num">Frete líquido</th><th className="num">Sobra</th><th>Situação</th></tr>}
            empty={linhas.length === 0 && <EmptyState icon={<Truck className="h-8 w-8" />} title="Nenhum frete neste mês" text={busca || cam || status ? "Mude a busca ou os filtros." : <>A lista mostra os fretes pela data do carregamento.<AvisoOutroMes mes={mes} onIr={setMes} /></>} action={pode.editar("frete") && <Link className="btn-primary" to="/transportes/fretes/novo">Lançar frete</Link>} />}
          >
            {linhas.map(({ f, c }) => (
              <tr key={f.id} className="clicavel" onClick={() => nav(`/transportes/fretes/${f.id}`)}>
                <td className="font-medium"><Link to={`/transportes/fretes/${f.id}`} onClick={(e) => e.stopPropagation()}>{f.numero || "sem nº"}</Link></td>
                <td className="whitespace-nowrap">{fmtData(f.data)}</td>
                <td>{f.cliente}<div className="text-xs text-stone-500">{[f.produto, rota(f)].filter(Boolean).join(", ")}</div></td>
                <td className="hidden md:table-cell">{f.caminhao_id ? camMap.get(f.caminhao_id)?.placa : ""}<div className="text-xs text-stone-500">{f.motorista_id ? motMap.get(f.motorista_id)?.nome.split(" ")[0] : ""}</div></td>
                <td className="num hidden sm:table-cell">{fmt2(f.peso_t)}</td>
                <td className="num">{fmt2(c.liquido)}</td>
                <td className={`num font-semibold ${c.sobra < 0 ? "text-barro-texto" : "text-capim-escuro"}`}>{fmt2(c.sobra)}</td>
                <td><EtiquetaStatus status={f.status} /></td>
              </tr>
            ))}
            {linhas.length > 1 && (
              <tr className="font-semibold">
                <td colSpan={3}>{linhas.length} fretes</td>
                <td className="hidden md:table-cell" />
                <td className="num hidden sm:table-cell">{fmt2(tot.t)}</td>
                <td className="num">{fmt2(tot.l)}</td>
                <td className={`num ${tot.so < 0 ? "text-barro-texto" : "text-capim-escuro"}`}>{fmtBRL(tot.so)}</td>
                <td />
              </tr>
            )}
          </Table>
        )}
      </Panel>
      <p className="mt-3 text-sm text-stone-500">A sobra aqui é só do frete. Gastos do caminhão fora de viagem, como pneus e manutenção, entram no Resumo.</p>
    </div>
  );
}
