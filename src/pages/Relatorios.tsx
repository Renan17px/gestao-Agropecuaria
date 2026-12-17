// Central de relatórios: lista à esquerda (ou seletor no celular) e o relatório escolhido à direita.
import type { ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers } from "@/lib/types";
import { byId, usePartners } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { VisaoGeral } from "./relatorios/visao-geral";
import { Inventario, Origem, PesagensLote, Racas } from "./relatorios/rebanho";
import { MapaSanitario, Reprodutivo } from "./relatorios/sanidade";
import { VendaFinanceiro, VendaGanho, VendaGeral } from "./relatorios/vendas";
import { CustosMes, GanhoMes, MovimentacoesMes, ResultadoMes } from "./relatorios/mensal";

interface Item {
  slug: string;
  nome: string;
  gestor?: boolean;
}

const GRUPOS: Array<{ nome: string; itens: Item[] }> = [
  { nome: "", itens: [{ slug: "visao-geral", nome: "Visão geral" }] },
  {
    nome: "Rebanho",
    itens: [
      { slug: "inventario", nome: "Inventário de animais" },
      { slug: "pesagens-lote", nome: "Pesagens do lote" },
      { slug: "criadores", nome: "Desempenho dos criadores" },
      { slug: "racas", nome: "Desempenho das raças" },
    ],
  },
  {
    nome: "Sanidade e reprodução",
    itens: [
      { slug: "mapa-sanitario", nome: "Mapa sanitário" },
      { slug: "reprodutivo", nome: "Desempenho reprodutivo" },
    ],
  },
  {
    nome: "Vendas",
    itens: [
      { slug: "venda-ganho", nome: "Ganho de peso" },
      { slug: "venda-financeiro", nome: "Financeiro", gestor: true },
      { slug: "venda-geral", nome: "Geral" },
    ],
  },
  {
    nome: "Mês a mês",
    itens: [
      { slug: "custos-mes", nome: "Custos", gestor: true },
      { slug: "resultado-mes", nome: "Resultado", gestor: true },
      { slug: "movimentacoes-mes", nome: "Movimentações" },
      { slug: "ganho-mes", nome: "Ganho de peso" },
    ],
  },
];

export function Relatorios() {
  const { slug = "visao-geral" } = useParams();
  const navigate = useNavigate();
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const partners = usePartners();
  const grupos = GRUPOS.map((g) => ({ ...g, itens: g.itens.filter((i) => gestor || !i.gestor) })).filter((g) => g.itens.length);
  const item = grupos.flatMap((g) => g.itens).find((i) => i.slug === slug);
  if (!item) return <Navigate to="/relatorios" replace />;

  const telas: Record<string, ReactNode> = {
    "visao-geral": <VisaoGeral />,
    inventario: <Inventario />,
    "pesagens-lote": <PesagensLote />,
    criadores: <Origem parceiros={byId(partners.data)} />,
    racas: <Racas />,
    "mapa-sanitario": <MapaSanitario />,
    reprodutivo: <Reprodutivo />,
    "venda-ganho": <VendaGanho />,
    "venda-financeiro": <VendaFinanceiro />,
    "venda-geral": <VendaGeral gestor={gestor} />,
    "custos-mes": <CustosMes />,
    "resultado-mes": <ResultadoMes />,
    "movimentacoes-mes": <MovimentacoesMes />,
    "ganho-mes": <GanhoMes />,
  };

  return (
    <div className="mx-auto max-w-7xl">
      <div className="print:hidden">
        <PageHeader title="Relatórios" description="Escolha um relatório. Todos podem ser filtrados, impressos e baixados em CSV para o Excel." />
      </div>

      <div className="mb-5 lg:hidden print:hidden">
        <select className="input" value={slug} onChange={(e) => navigate(`/relatorios/${e.target.value}`)} aria-label="Relatório">
          {grupos.map((g) =>
            g.nome ? (
              <optgroup key={g.nome} label={g.nome}>
                {g.itens.map((i) => <option key={i.slug} value={i.slug}>{i.nome}</option>)}
              </optgroup>
            ) : (
              g.itens.map((i) => <option key={i.slug} value={i.slug}>{i.nome}</option>)
            ),
          )}
        </select>
      </div>

      <div className="grid gap-8 lg:grid-cols-[13rem_1fr]">
        <nav className="hidden lg:block print:hidden" aria-label="Relatórios">
          <div className="sticky top-20 space-y-5">
            {grupos.map((g) => (
              <div key={g.nome || "geral"}>
                {g.nome && <p className="mb-1.5 px-3 text-xs font-medium text-stone-500">{g.nome}</p>}
                <ul className="space-y-0.5">
                  {g.itens.map((i) => {
                    const ativo = i.slug === slug;
                    return (
                      <li key={i.slug}>
                        <Link
                          to={`/relatorios/${i.slug}`}
                          aria-current={ativo ? "page" : undefined}
                          className={`relative block rounded-md px-3 py-1.5 text-sm transition ${ativo ? "bg-white font-medium text-stone-900 shadow-sm ring-1 ring-stone-200" : "text-stone-600 hover:bg-white/60 hover:text-stone-900"}`}
                        >
                          {ativo && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-ouro" />}
                          {i.nome}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </nav>
        <div className="min-w-0" key={slug}>{telas[slug]}</div>
      </div>
    </div>
  );
}
