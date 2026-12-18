import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown, ArrowRightLeft, ArrowUp, Beef, MapPinned, Download, LogOut, Plus, Scale, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { byId, useFarmQuery, useLots, usePaddocks, type Animal } from "@/lib/db";
import { fmtData, fmtKg, idade } from "@/lib/format";
import { CATEGORIAS, CATEGORIA_LABEL, SEXO_LABEL, STATUS_ANIMAL_LABEL, type StatusAnimal } from "@/lib/pecuaria";
import { baixarCsv } from "@/lib/csv";
import { useLocalStorage } from "@/lib/useLocalStorage";
import { Badge, EmptyState, ErrorNote, Loading, PageHeader, Panel, Table } from "@/components/ui";
import { BotaoOutraFazenda, TransferirAnimaisModal } from "@/forms/transferencia";
import { EntradaAnimaisModal, MoverAnimaisModal, MoverPastoModal, SaidaModal } from "@/forms/rebanho";
import { PesagemModal } from "@/forms/manejo";
import { buscarTudo } from "@/lib/buscarTudo";

type Row = Animal & { ultimo_peso: number | null; ultima_pesagem: string | null };

type Campo = "brinco" | "categoria" | "raca" | "idade" | "lote" | "pasto" | "peso" | "pesagem" | "entrada";
type Ordem = { campo: Campo; dir: "asc" | "desc" };

/** Opções do seletor de ordem, com o sentido escrito do jeito que se fala. */
const ORDENS: Array<[Campo, "asc" | "desc", string]> = [
  ["peso", "desc", "Mais pesados primeiro"],
  ["peso", "asc", "Mais leves primeiro"],
  ["idade", "desc", "Mais velhos primeiro"],
  ["idade", "asc", "Mais novos primeiro"],
  ["pasto", "asc", "Pasto (A a Z)"],
  ["lote", "asc", "Lote (A a Z)"],
  ["brinco", "asc", "Brinco (menor primeiro)"],
  ["brinco", "desc", "Brinco (maior primeiro)"],
  ["categoria", "asc", "Categoria"],
  ["raca", "asc", "Raça (A a Z)"],
  ["pesagem", "desc", "Pesados há menos tempo"],
  ["pesagem", "asc", "Sem pesar há mais tempo"],
  ["entrada", "desc", "Entrada mais recente"],
  ["entrada", "asc", "Entrada mais antiga"],
];

const texto = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").localeCompare(b ?? "", "pt-BR", { numeric: true, sensitivity: "base" });

export function Animais() {
  const nav = useNavigate();
  const lots = useLots(false);
  const paddocks = usePaddocks();
  const [status, setStatus] = useState<StatusAnimal>("ativo");
  const [busca, setBusca] = useState("");
  const [lote, setLote] = useState("");
  const [categoria, setCategoria] = useState("");
  const [modulo, setModulo] = useState("");
  const [ordem, setOrdem] = useLocalStorage<Ordem>("animais-ordem", { campo: "brinco", dir: "asc" });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<null | "entrada" | "mover" | "modulo" | "saida" | "pesagem" | "fazenda">(null);

  const q = useFarmQuery<Row[]>("animals", async (f) => {
    const { data, error } = await buscarTudo<Animal>("Animais", () => supabase.from("animals").select("*").eq("farm_id", f).eq("status", status).order("brinco"), { teto: 5000 });
    if (error) return { data: null, error };
    const ids = (data ?? []).map((a) => a.id);
    const pesos = new Map<string, { peso_kg: number; data: string }>();
    // Busca as últimas pesagens em blocos, para não estourar o tamanho da URL.
    for (let i = 0; i < ids.length; i += 300) {
      const { data: w, error: e2 } = await supabase.from("animal_last_weight").select("animal_id, peso_kg, data").in("animal_id", ids.slice(i, i + 300));
      if (e2) return { data: null, error: e2 };
      for (const r of w ?? []) pesos.set(r.animal_id as string, { peso_kg: Number(r.peso_kg), data: r.data as string });
    }
    return {
      data: (data ?? []).map((a) => ({ ...(a as Animal), ultimo_peso: pesos.get(a.id)?.peso_kg ?? null, ultima_pesagem: pesos.get(a.id)?.data ?? null })),
      error: null,
    };
  }, [status]);

  const lotMap = byId(lots.data);
  const paddockMap = byId(paddocks.data);
  // Cada animal tem o seu Pasto, independente do lote.
  const moduloDe = (a: Animal) => (a.paddock_id ? paddockMap.get(a.paddock_id) ?? null : null);
  const modulosComAnimais = useMemo(() => {
    const ids = new Set((q.data ?? []).map((a) => a.paddock_id).filter(Boolean));
    return (paddocks.data ?? []).filter((p) => ids.has(p.id));
  }, [q.data, paddocks.data]);
  const rows = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const filtrados = (q.data ?? []).filter(
      (a) =>
        (!t || a.brinco.toLowerCase().includes(t) || (a.nome ?? "").toLowerCase().includes(t) || (a.raca ?? "").toLowerCase().includes(t)) &&
        (!lote || (lote === "-" ? !a.lot_id : a.lot_id === lote)) &&
        (!categoria || a.categoria === categoria) &&
        (!modulo || (modulo === "-" ? !moduloDe(a) : moduloDe(a)?.id === modulo)),
    );
    // Valor usado para ordenar; vazio (null) fica sempre no fim, nos dois sentidos.
    const valor = (a: Row): string | number | null => {
      switch (ordem.campo) {
        case "brinco": return a.brinco;
        case "categoria": return CATEGORIAS.indexOf(a.categoria);
        case "raca": return a.raca || null;
        case "idade": return a.nascimento ? -new Date(a.nascimento).getTime() : null; // mais velho = nasceu antes
        case "lote": return a.lot_id ? lotMap.get(a.lot_id)?.nome ?? null : null;
        case "pasto": return moduloDe(a)?.nome ?? null;
        case "peso": return a.ultimo_peso ?? a.peso_entrada_kg ?? null;
        case "pesagem": return a.ultima_pesagem;
        case "entrada": return a.data_entrada;
      }
    };
    const sinal = ordem.dir === "asc" ? 1 : -1;
    return filtrados
      .map((a) => ({ a, v: valor(a) }))
      .sort((x, y) => {
        if (x.v === null && y.v === null) return texto(x.a.brinco, y.a.brinco);
        if (x.v === null) return 1;
        if (y.v === null) return -1;
        const c = typeof x.v === "number" && typeof y.v === "number" ? x.v - y.v : texto(String(x.v), String(y.v));
        return c !== 0 ? c * sinal : texto(x.a.brinco, y.a.brinco);
      })
      .map((x) => x.a);
  }, [q.data, busca, lote, categoria, modulo, lots.data, paddocks.data, ordem]);

  // Clicar no título da coluna: primeiro no sentido mais útil, depois inverte.
  const ordenarPor = (campo: Campo) => {
    const primeiro: "asc" | "desc" = campo === "peso" || campo === "idade" || campo === "pesagem" || campo === "entrada" ? "desc" : "asc";
    setOrdem(ordem.campo === campo ? { campo, dir: ordem.dir === "asc" ? "desc" : "asc" } : { campo, dir: primeiro });
  };
  const th = (campo: Campo, rotulo: ReactNode, className = "") => (
    <th className={className} aria-sort={ordem.campo === campo ? (ordem.dir === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" onClick={() => ordenarPor(campo)} className={`inline-flex items-center gap-1 hover:text-stone-900 ${ordem.campo === campo ? "text-stone-900" : ""}`}>
        {rotulo}
        {ordem.campo === campo && (ordem.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
      </button>
    </th>
  );

  const todosSel = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selIds = [...sel].filter((id) => rows.some((r) => r.id === id));

  function exportar() {
    baixarCsv(
      `animais-${status}`,
      ["Brinco", "Nome", "Sexo", "Categoria", "Raça", "Nascimento", "Lote", "Pasto", "Último peso (kg)", "Data da pesagem", "Entrada", "Status"],
      rows.map((a) => [a.brinco, a.nome, SEXO_LABEL[a.sexo], CATEGORIA_LABEL[a.categoria], a.raca, fmtData(a.nascimento), a.lot_id ? lotMap.get(a.lot_id)?.nome : "", moduloDe(a)?.nome ?? "", a.ultimo_peso, fmtData(a.ultima_pesagem), fmtData(a.data_entrada), STATUS_ANIMAL_LABEL[a.status]]),
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Animais"
        description="Cada animal com brinco, do nascimento ou da compra até a saída."
        actions={
          <>
            <button className="btn-secondary livre" onClick={exportar} disabled={rows.length === 0}><Download className="h-4 w-4" /> Exportar</button>
            <button className="btn-secondary" onClick={() => setModal("pesagem")}><Scale className="h-4 w-4" /> Pesagem</button>
            <button className="btn-primary" onClick={() => setModal("entrada")}><Plus className="h-4 w-4" /> Entrada de animais</button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[11rem] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input className="input pl-9" placeholder="Buscar por brinco, nome ou raça" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <select className="input w-auto" value={lote} onChange={(e) => setLote(e.target.value)} aria-label="Filtrar por lote">
          <option value="">Todos os lotes</option>
          <option value="-">Sem lote</option>
          {lots.data?.filter((l) => l.ativo).map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select>
        {modulosComAnimais.length > 0 && (
          <select className="input w-auto" value={modulo} onChange={(e) => setModulo(e.target.value)} aria-label="Filtrar por Pasto">
            <option value="">Todos os Pastos</option>
            <option value="-">Fora de Pasto</option>
            {modulosComAnimais.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
        )}
        <select className="input w-auto" value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Filtrar por categoria">
          <option value="">Todas as categorias</option>
          {CATEGORIAS.map((c) => <option key={c} value={c}>{CATEGORIA_LABEL[c]}</option>)}
        </select>
        <select className="input w-auto" value={status} onChange={(e) => { setStatus(e.target.value as StatusAnimal); setSel(new Set()); }} aria-label="Situação">
          {Object.entries(STATUS_ANIMAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select
          className="input w-auto"
          aria-label="Ordenar"
          value={`${ordem.campo}:${ordem.dir}`}
          onChange={(e) => { const [campo, dir] = e.target.value.split(":") as [Campo, "asc" | "desc"]; setOrdem({ campo, dir }); }}
        >
          {!ORDENS.some(([c, d]) => c === ordem.campo && d === ordem.dir) && <option value={`${ordem.campo}:${ordem.dir}`}>Ordem da tabela</option>}
          {ORDENS.map(([c, d, rotulo]) => <option key={`${c}:${d}`} value={`${c}:${d}`}>{rotulo}</option>)}
        </select>
      </div>

      {selIds.length > 0 && status === "ativo" && (
        <div className="sticky top-[4.25rem] z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-carvao px-4 py-2.5 text-sm text-cal shadow-lg md:static md:shadow-none">
          <span className="mr-auto">{selIds.length} selecionado{selIds.length > 1 ? "s" : ""}</span>
          <button className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/20" onClick={() => setModal("mover")}><ArrowRightLeft className="h-3.5 w-3.5" /> Mudar de lote</button>
          <button className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/20" onClick={() => setModal("modulo")}><MapPinned className="h-3.5 w-3.5" /> Mudar de Pasto</button>
          <button className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/20" onClick={() => setModal("saida")}><LogOut className="h-3.5 w-3.5" /> Venda, morte ou perda</button>
          <BotaoOutraFazenda onClick={() => setModal("fazenda")} className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/20 [&>svg]:h-3.5 [&>svg]:w-3.5" />
          <button className="btn-sm rounded-md text-stone-400 hover:text-white" onClick={() => setSel(new Set())}>Limpar</button>
        </div>
      )}

      <Panel flush>
        <ErrorNote error={q.error} />
        {q.isLoading ? (
          <Loading />
        ) : (
          <Table
            head={
              <tr>
                {status === "ativo" && (
                  <th className="w-8">
                    <input type="checkbox" aria-label="Selecionar todos" checked={todosSel} onChange={() => setSel(todosSel ? new Set() : new Set(rows.map((r) => r.id)))} className="h-4 w-4 accent-[#1d2b15]" />
                  </th>
                )}
                {th("brinco", "Brinco")}
                {th("categoria", "Categoria")}
                {th("raca", "Raça", "hidden sm:table-cell")}
                {th("idade", "Idade", "hidden md:table-cell")}
                {th("lote", "Lote")}
                {th("pasto", "Pasto", "hidden sm:table-cell")}
                {th("peso", "Último peso", "num")}
                {th("pesagem", "Pesado em", "num hidden md:table-cell")}
              </tr>
            }
            empty={
              rows.length === 0 && (
                <EmptyState
                  icon={<Beef className="h-9 w-9" />}
                  title={q.data?.length ? "Nenhum animal com esses filtros" : status === "ativo" ? "Nenhum animal cadastrado ainda" : "Nenhum animal nessa situação"}
                  text={q.data?.length ? "Mude a busca ou os filtros." : status === "ativo" ? "Registre a entrada dos animais por brinco. Faixas como 101-150 cadastram vários de uma vez." : undefined}
                  action={!q.data?.length && status === "ativo" ? <button className="btn-primary" onClick={() => setModal("entrada")}><Plus className="h-4 w-4" /> Entrada de animais</button> : undefined}
                />
              )
            }
          >
            {rows.map((a) => (
              <tr key={a.id} className="clicavel" onClick={() => nav(`/animais/${a.id}`)}>
                {status === "ativo" && (
                  <td onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label={`Selecionar ${a.brinco}`} checked={sel.has(a.id)} onChange={() => toggle(a.id)} className="h-4 w-4 accent-[#1d2b15]" />
                  </td>
                )}
                <td>
                  <span className="numero-sm">{a.brinco}</span>
                  {a.nome && <span className="ml-2 text-stone-500">{a.nome}</span>}
                </td>
                <td>{CATEGORIA_LABEL[a.categoria]}</td>
                <td className="hidden text-stone-600 sm:table-cell">{a.raca ?? "—"}</td>
                <td className="hidden text-stone-600 md:table-cell">{idade(a.nascimento)}</td>
                <td>{a.lot_id ? lotMap.get(a.lot_id)?.nome ?? "—" : <Badge>sem lote</Badge>}</td>
                <td className="hidden text-stone-600 sm:table-cell">{moduloDe(a)?.nome ?? "—"}</td>
                <td className="num numero-sm">{fmtKg(a.ultimo_peso ?? a.peso_entrada_kg)}</td>
                <td className="num hidden text-stone-500 md:table-cell">{fmtData(a.ultima_pesagem)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      {rows.length > 0 && <p className="mt-2 text-xs text-stone-500">{rows.length.toLocaleString("pt-BR")} {rows.length === 1 ? "animal" : "animais"}</p>}

      <EntradaAnimaisModal open={modal === "entrada"} onClose={() => setModal(null)} />
      <PesagemModal open={modal === "pesagem"} onClose={() => setModal(null)} />
      <MoverAnimaisModal open={modal === "mover"} onClose={() => setModal(null)} ids={selIds} onDone={() => setSel(new Set())} />
      <TransferirAnimaisModal open={modal === "fazenda"} onClose={() => setModal(null)} ids={selIds} onDone={() => setSel(new Set())} />
      <MoverPastoModal open={modal === "modulo"} onClose={() => setModal(null)} ids={selIds} onDone={() => setSel(new Set())} />
      <SaidaModal open={modal === "saida"} onClose={() => setModal(null)} ids={selIds} onDone={() => setSel(new Set())} />
    </div>
  );
}
