import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Plus, Truck } from "lucide-react";
import { EmptyState, ErrorNote, Loading, PageHeader, Panel, Table } from "@/components/ui";
import { usePode } from "@/farm/FarmProvider";
import { byId } from "@/lib/db";
import { fmtBRL } from "@/lib/format";
import { baixarCsv } from "@/lib/csv";
import { resumoPeriodo } from "./calculo";
import { useAbastecimentos, useCaminhoes, useFretes, useGastos, useMotoristas } from "./dados";
import { Placa, SeletorMes, fmt2, limitesMes, useMes, AvisoOutroMes } from "./comuns";

export function ResumoFrete() {
  const pode = usePode();
  const [mes, setMes] = useMes();
  const [cam, setCam] = useState("");
  const { de, ate } = limitesMes(mes);
  const caminhoes = useCaminhoes();
  const motoristas = useMotoristas();
  const fretesQ = useFretes(de, ate);
  const fretes = useMemo(() => (fretesQ.data ?? []).filter((f) => !cam || f.caminhao_id === cam), [fretesQ.data, cam]);
  const ids = fretesQ.data?.map((f) => f.id);
  const abast = useAbastecimentos(ids);
  const gastosQ = useGastos(de, ate, ids);
  const gastos = useMemo(() => (gastosQ.data ?? []).filter((g) => !cam || g.caminhao_id === cam || fretes.some((f) => f.id === g.frete_id)), [gastosQ.data, cam, fretes]);
  const r = useMemo(() => resumoPeriodo(fretes, abast.data ?? [], gastos.filter((g) => !g.frete_id ? g.data >= de && g.data <= ate : true)), [fretes, abast.data, gastos, de, ate]);
  const camMap = byId(caminhoes.data);
  const motMap = byId(motoristas.data);
  const t = r.total;
  const falta = t.resultado < 0;
  const carregando = fretesQ.isLoading || abast.isLoading || gastosQ.isLoading;

  const motoristaDo = (id: string | null) => {
    const f = fretes.find((x) => x.caminhao_id === id && x.motorista_id);
    return f?.motorista_id ? motMap.get(f.motorista_id)?.nome ?? "" : "";
  };

  function exportar() {
    baixarCsv(`frete-resumo-${mes}`, ["Caminhão", "Fretes", "Toneladas", "Receita líquida", "Diesel", "Comissão", "Pedágio e outros", "Gastos do caminhão", "Resultado"], [
      ...r.linhas.map((l) => [l.caminhao_id ? camMap.get(l.caminhao_id)?.placa : "Sem caminhão", l.fretes, l.toneladas, l.receita, l.diesel, l.comissao, l.pedagioOutros, l.gastosCaminhao, l.resultado]),
      ["Total", t.fretes, t.toneladas, t.receita, t.diesel, t.comissao, t.pedagioOutros, t.gastosCaminhao, t.resultado],
    ]);
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Resumo do mês"
        description="Quanto sobrou de cada caminhão e da frota no mês, depois de diesel, comissão, pedágio e gastos."
        actions={pode.editar("frete") && <Link className="btn-primary" to="/transportes/fretes/novo"><Plus className="h-4 w-4" /> Lançar frete</Link>}
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SeletorMes mes={mes} onChange={setMes} />
        <select className="input w-auto" value={cam} onChange={(e) => setCam(e.target.value)} aria-label="Caminhão">
          <option value="">Frota toda</option>
          {caminhoes.data?.map((c) => <option key={c.id} value={c.id}>{c.placa}</option>)}
        </select>
        <button className="btn-secondary ml-auto" onClick={exportar} disabled={!r.linhas.length}><Download className="h-4 w-4" /> Exportar CSV</button>
      </div>
      <ErrorNote error={fretesQ.error || abast.error || gastosQ.error} />
      {carregando ? <Loading /> : t.fretes === 0 && t.gastosCaminhao === 0 ? (
        <Panel>
          <EmptyState
            icon={<Truck className="h-8 w-8" />}
            title="Nada lançado neste mês"
            text={caminhoes.data?.length ? <>O resumo mostra os fretes pela data do carregamento.<AvisoOutroMes mes={mes} onIr={setMes} /></> : "Comece cadastrando os caminhões e os motoristas."}
            action={pode.editar("frete") && (caminhoes.data?.length ? <Link className="btn-primary" to="/transportes/fretes/novo">Lançar frete</Link> : <Link className="btn-primary" to="/transportes/caminhoes">Cadastrar caminhão</Link>)}
          />
        </Panel>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <Placa
              rotulo={falta ? "Faltou no mês" : "Sobrou no mês"}
              valor={fmtBRL(Math.abs(t.resultado))}
              falta={falta}
              sub={`${t.fretes} ${t.fretes === 1 ? "frete" : "fretes"}, ${fmt2(t.toneladas)} t${t.toneladas ? `, ${fmtBRL(t.receita / t.toneladas)} por tonelada` : ""}`}
            />
            <Panel className="flex-1">
              <dl className="divide-y divide-stone-100 text-sm">
                {[
                  ["Receita líquida dos fretes", t.receita],
                  ["Diesel", -t.diesel],
                  ["Comissão dos motoristas", -t.comissao],
                  ["Pedágio e outros gastos de viagem", -t.pedagioOutros],
                  ["Gastos dos caminhões fora de viagem", -t.gastosCaminhao],
                ].map(([l, v]) => (
                  <div key={l as string} className="flex justify-between gap-4 py-2"><dt className="text-stone-600">{l}</dt><dd className="numero-sm">{fmtBRL(v as number)}</dd></div>
                ))}
                <div className="flex justify-between gap-4 pt-3 text-base font-semibold"><dt>{falta ? "Falta" : "Sobra"}</dt><dd className={`numero-sm ${falta ? "text-barro-texto" : "text-capim-escuro"}`}>{fmtBRL(t.resultado)}</dd></div>
              </dl>
            </Panel>
          </div>

          <Panel title="Por caminhão" flush>
            <Table head={<tr><th>Caminhão</th><th className="hidden md:table-cell">Motorista</th><th className="num">Fretes</th><th className="num">Toneladas</th><th className="num">Receita líquida</th><th className="num">Diesel</th><th className="num">Comissão</th><th className="num hidden lg:table-cell">Pedágio e outros</th><th className="num hidden lg:table-cell">Gastos do caminhão</th><th className="num">Resultado</th></tr>}>
              {r.linhas.map((l) => {
                const c = l.caminhao_id ? camMap.get(l.caminhao_id) : undefined;
                return (
                  <tr key={l.caminhao_id ?? "sem"}>
                    <td><div className="font-medium">{c?.placa ?? "Sem caminhão"}</div><div className="text-xs text-stone-500">{c?.modelo}</div></td>
                    <td className="hidden md:table-cell">{motoristaDo(l.caminhao_id)}</td>
                    <td className="num">{l.fretes}</td>
                    <td className="num">{fmt2(l.toneladas)}</td>
                    <td className="num">{fmt2(l.receita)}</td>
                    <td className="num">{fmt2(l.diesel)}</td>
                    <td className="num">{fmt2(l.comissao)}</td>
                    <td className="num hidden lg:table-cell">{fmt2(l.pedagioOutros)}</td>
                    <td className="num hidden lg:table-cell">{fmt2(l.gastosCaminhao)}</td>
                    <td className={`num font-semibold ${l.resultado < 0 ? "text-barro-texto" : "text-capim-escuro"}`}>{fmtBRL(l.resultado)}</td>
                  </tr>
                );
              })}
            </Table>
          </Panel>
          {r.linhas.filter((l) => l.resultado < 0).map((l) => (
            <p key={l.caminhao_id ?? "sem"} className="text-sm text-stone-600">
              O {l.caminhao_id ? camMap.get(l.caminhao_id)?.placa : "lançamento sem caminhão"} fechou o mês com falta de {fmtBRL(-l.resultado)}
              {l.gastosCaminhao > 0 ? `, com ${fmtBRL(l.gastosCaminhao)} de gastos fora de viagem.` : "."}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
