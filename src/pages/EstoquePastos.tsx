// Estoque > Para Pastos > Uso nos Pastos: cada Pasto da fazenda com o último
// produto usado, e o lançamento de uso (adubo, calcário, herbicida, semente).
// Mesmas regras da sanidade: só produtos do estoque, só o que tem de saldo,
// e o banco baixa o estoque sozinho (e não deixa ficar negativo).
import { useEffect, useMemo, useState } from "react";
import { Pencil, Sprout, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { useAuth } from "@/auth/AuthProvider";
import { canManageMembers } from "@/lib/types";
import {
  run, useFarmMutation, useMembers, usePaddockApplications, usePaddocks, useStockBalance, useStockItems,
  type PaddockApplication,
} from "@/lib/db";
import { fmtData, fmtNum, hoje, parseNum } from "@/lib/format";
import { USO_PASTO_LABEL, USO_PELA_CATEGORIA, type TipoUsoPasto } from "@/lib/pecuaria";
import { EmptyState, ErrorNote, Field, Grid, Loading, Modal, Panel, Table, confirmar } from "@/components/ui";
import { NumInput, PaddockSelect } from "@/components/selects";
import { QuemFez } from "@/components/QuemFez";

export type UsoAlvo = { pasto?: string; item?: string; uso?: PaddockApplication } | null;

export function UsoNosPastos({ onUsar }: { onUsar: (alvo: UsoAlvo) => void }) {
  const { current } = useFarm();
  const gestor = canManageMembers(current?.role);
  const pastos = usePaddocks();
  const usos = usePaddockApplications(365);
  const apagar = useFarmMutation(async (id: string) => {
    await run(supabase.from("paddock_applications").delete().eq("id", id).select("id").single());
  });

  // Último uso e quantos usos no ano, por Pasto.
  const porPasto = useMemo(() => {
    const m = new Map<string, { ultimo: PaddockApplication; n: number }>();
    for (const u of usos.data ?? []) {
      if (!u.paddock_id) continue;
      const x = m.get(u.paddock_id);
      if (x) x.n += 1;
      else m.set(u.paddock_id, { ultimo: u, n: 1 });
    }
    return m;
  }, [usos.data]);
  const lista = (pastos.data ?? []).filter((p) => p.status !== "inativo" || porPasto.has(p.id));

  return (
    <>
      <ErrorNote error={pastos.error || usos.error || apagar.error} />
      <Panel flush className="mb-5" title="Pastos">
        {pastos.isLoading || usos.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Pasto</th><th className="num hidden sm:table-cell">Área</th><th>Último uso</th><th className="num hidden md:table-cell">Usos em 12 meses</th><th className="w-36" /></tr>}
            empty={lista.length === 0 && <EmptyState icon={<Sprout className="h-8 w-8" />} title="Nenhum Pasto cadastrado" text="Desenhe os Pastos na tela Pastos. Eles aparecem aqui para lançar adubo, calcário, herbicida e sementes." />}
          >
            {lista.map((p) => {
              const x = porPasto.get(p.id);
              return (
                <tr key={p.id}>
                  <td className="font-medium">{p.nome}</td>
                  <td className="num hidden sm:table-cell">{p.area_ha ? `${fmtNum(Number(p.area_ha), 1)} ha` : "—"}</td>
                  <td className="text-stone-600">
                    {x ? <>{fmtData(x.ultimo.data)} · {x.ultimo.produto} ({fmtNum(Number(x.ultimo.quantidade), 2)})</> : "Nenhum ainda"}
                  </td>
                  <td className="num hidden md:table-cell">{x?.n ?? 0}</td>
                  <td className="text-right">
                    <button className="btn-secondary btn-sm whitespace-nowrap" onClick={() => onUsar({ pasto: p.id })}><Sprout className="h-3.5 w-3.5" /> Usar produto</button>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>

      <Panel flush title="Histórico de uso nos Pastos (12 meses)">
        {usos.isLoading ? <Loading /> : (
          <Table
            head={<tr><th>Data</th><th>Pasto</th><th>Produto</th><th className="hidden sm:table-cell">Uso</th><th className="num">Quantidade</th><th className="num hidden md:table-cell">Por ha</th><th className="hidden md:table-cell">Responsável</th><th className="w-16" /></tr>}
            empty={!usos.data?.length && <EmptyState title="Nenhum produto usado nos Pastos ainda" />}
          >
            {usos.data?.map((u) => (
              <tr key={u.id}>
                <td>{fmtData(u.data)}<QuemFez row={u} /></td>
                <td>{u.pasto_nome || "—"}{!u.paddock_id && <span className="ml-1 text-xs text-stone-400">(apagado)</span>}</td>
                <td>{u.produto}</td>
                <td className="hidden sm:table-cell">{USO_PASTO_LABEL[u.tipo]}</td>
                <td className="num numero-sm">{fmtNum(Number(u.quantidade), 2)} <UnidadeDo itemId={u.item_id} /></td>
                <td className="num hidden md:table-cell">{u.area_ha ? <>{fmtNum(Number(u.quantidade) / Number(u.area_ha), 2)} <UnidadeDo itemId={u.item_id} />/ha</> : "—"}</td>
                <td className="hidden text-stone-600 md:table-cell">{u.responsavel ?? "—"}</td>
                <td className="whitespace-nowrap text-right">
                  <button className="btn-ghost btn-sm" title="Editar" onClick={() => onUsar({ uso: u })}><Pencil className="h-3.5 w-3.5" /></button>
                  {gestor && <button className="text-stone-400 hover:text-red-700" aria-label="Apagar" onClick={() => confirmar("Apagar este uso? O produto volta para o estoque.") && apagar.mutate(u.id)}><Trash2 className="h-4 w-4" /></button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  );
}

function UnidadeDo({ itemId }: { itemId: string }) {
  const itens = useStockItems();
  return <>{itens.data?.find((i) => i.id === itemId)?.unidade ?? ""}</>;
}

export function UsoPastoModal({ alvo, onClose }: { alvo: UsoAlvo; onClose: () => void }) {
  const open = alvo !== null;
  const uso = alvo?.uso ?? null;
  const pastos = usePaddocks();
  const itens = useStockItems();
  const saldos = useStockBalance();
  const members = useMembers();
  const { user } = useAuth();
  const [pasto, setPasto] = useState("");
  const [itemId, setItemId] = useState("");
  const [qtd, setQtd] = useState("");
  const [area, setArea] = useState("");
  const [tipo, setTipo] = useState<TipoUsoPasto>("adubacao");
  const [data, setData] = useState(hoje());
  const [resp, setResp] = useState("");
  const [obs, setObs] = useState("");
  const [err, setErr] = useState<unknown>(null);

  const pessoas = (members.data ?? []).map((m) => m.full_name?.trim()).filter((x): x is string => !!x);
  const responsaveis = resp && !pessoas.includes(resp) ? [resp, ...pessoas] : pessoas;
  const meuNome = members.data?.find((m) => m.user_id === user?.id)?.full_name?.trim() ?? "";

  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (uso) {
      setPasto(uso.paddock_id ?? "");
      setItemId(uso.item_id);
      setQtd(String(uso.quantidade).replace(".", ","));
      setArea(uso.area_ha ? String(uso.area_ha).replace(".", ",") : "");
      setTipo(uso.tipo);
      setData(uso.data);
      setResp(uso.responsavel ?? "");
      setObs(uso.observacao ?? "");
    } else {
      setPasto(alvo?.pasto ?? "");
      setItemId(alvo?.item ?? "");
      setQtd("");
      const cat = alvo?.item ? itens.data?.find((i) => i.id === alvo.item)?.categoria : undefined;
      setTipo((cat && USO_PELA_CATEGORIA[cat]) || "adubacao");
      setData(hoje());
      setResp(meuNome);
      setObs("");
    }
    // meuNome entra só para preencher quando a lista de pessoas chega.
  }, [open, uso, alvo?.pasto, alvo?.item, meuNome]);

  // Área do Pasto como sugestão (ao criar ou ao trocar de Pasto).
  const pastoSel = pastos.data?.find((p) => p.id === pasto);
  useEffect(() => {
    if (!open || (uso && uso.paddock_id === pasto)) return;
    setArea(pastoSel?.area_ha ? String(+Number(pastoSel.area_ha).toFixed(2)).replace(".", ",") : "");
  }, [open, pasto, pastoSel?.area_ha, uso]);

  // Quanto dá para usar. Na edição, a quantidade já lançada volta ao saldo.
  const disponivel = (id: string) =>
    Math.max(0, Number(saldos.data?.find((b) => b.item_id === id)?.saldo ?? 0) + (uso && uso.item_id === id ? Number(uso.quantidade) : 0));
  const item = itens.data?.find((i) => i.id === itemId);
  const saldoDisponivel = itemId ? disponivel(itemId) : 0;
  // Só produtos "para Pastos" com saldo (e o já escolhido, ao editar).
  const produtos = (itens.data ?? []).filter((i) => i.destino === "pastos" && (i.id === itemId || (i.ativo && disponivel(i.id) > 0)));
  const temSemSaldo = (itens.data ?? []).some((i) => i.destino === "pastos" && i.ativo);
  const qtdNum = parseNum(qtd) ?? 0;
  const areaNum = parseNum(area) ?? 0;
  const acimaDoSaldo = !!item && qtdNum > saldoDisponivel + 1e-9;

  const salvar = useFarmMutation(async (_: void, farmId) => {
    if (!pasto && !(uso && !uso.paddock_id)) throw new Error("Escolha o Pasto.");
    if (!itemId) throw new Error("Escolha o produto do estoque.");
    const q = parseNum(qtd);
    if (!(q && q > 0)) throw new Error("Informe a quantidade usada.");
    if (q > saldoDisponivel + 1e-9) throw new Error(`O estoque tem só ${fmtNum(saldoDisponivel, 2)} ${item?.unidade ?? ""} de ${item?.nome ?? "produto"}. O saldo não pode ficar negativo.`);
    const a = parseNum(area);
    const campos = {
      paddock_id: pasto || null,
      item_id: itemId,
      quantidade: q,
      area_ha: a && a > 0 ? a : null,
      tipo,
      data,
      responsavel: resp || null,
      observacao: obs.trim() || null,
    };
    // O banco refaz a baixa no estoque sozinho quando o uso é criado ou editado.
    if (uso) await run(supabase.from("paddock_applications").update(campos).eq("id", uso.id).select("id").single());
    else await run(supabase.from("paddock_applications").insert({ farm_id: farmId, ...campos }));
  }, onClose);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={uso ? "Editar uso no Pasto" : pastoSel ? `Usar produto em ${pastoSel.nome}` : "Usar produto no Pasto"}
      wide
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={salvar.isPending} onClick={() => salvar.mutate(undefined, { onError: setErr })}>{uso ? "Salvar alterações" : "Salvar"}</button>
      </>}
    >
      <div className="space-y-4">
        <Grid cols={3}>
          <Field label="Pasto"><PaddockSelect value={pasto} onChange={setPasto} vazio={uso && !uso.paddock_id ? `${uso.pasto_nome} (apagado)` : "Escolha o Pasto"} /></Field>
          <Field label="Área aplicada" hint={pastoSel?.area_ha ? `O Pasto tem ${fmtNum(Number(pastoSel.area_ha), 1)} ha.` : undefined}><NumInput value={area} onChange={setArea} suffix="ha" /></Field>
          <Field label="Data"><input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        </Grid>

        <div className="rounded-lg border border-stone-200 bg-stone-50/60 p-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
            <div>
              <span className="label">Produto do estoque</span>
              <select className="input" value={itemId} onChange={(e) => {
                const id = e.target.value;
                setItemId(id);
                setQtd("");
                const cat = itens.data?.find((i) => i.id === id)?.categoria;
                const sug = cat ? USO_PELA_CATEGORIA[cat] : undefined;
                if (sug) setTipo(sug);
              }}>
                <option value="">Escolha o produto</option>
                {produtos.map((i) => (
                  <option key={i.id} value={i.id}>{i.nome} · {fmtNum(disponivel(i.id), 2)} {i.unidade} disponíveis</option>
                ))}
              </select>
            </div>
            <div>
              <span className="label">Quantidade usada</span>
              <NumInput
                value={qtd}
                onChange={(v) => setQtd((parseNum(v) ?? 0) > saldoDisponivel ? String(+saldoDisponivel.toFixed(3)).replace(".", ",") : v)}
                suffix={item?.unidade ?? ""}
                disabled={!itemId}
                placeholder={itemId ? `até ${fmtNum(saldoDisponivel, 2)}` : "—"}
                aria-invalid={acimaDoSaldo}
              />
            </div>
          </div>
          <p className="mt-2 text-xs text-stone-500">
            {item ? (
              <>
                Máximo {fmtNum(saldoDisponivel, 2)} {item.unidade}, o que tem no estoque.{" "}
                <button type="button" className="underline decoration-stone-300 underline-offset-2 hover:text-stone-800" onClick={() => setQtd(String(+saldoDisponivel.toFixed(3)).replace(".", ","))}>Usar tudo</button>
                {" · "}Saldo depois: {fmtNum(Math.max(0, saldoDisponivel - qtdNum), 2)} {item.unidade}.
                {qtdNum > 0 && areaNum > 0 && <> Dose: {fmtNum(qtdNum / areaNum, 2)} {item.unidade}/ha.</>}
              </>
            ) : produtos.length ? (
              "Só aparecem os produtos para Pastos com saldo no Estoque. O que for usado sai do estoque ao salvar."
            ) : temSemSaldo ? (
              "Os produtos para Pastos estão sem saldo. Lance a entrada em Estoque para aparecerem aqui."
            ) : (
              "Nenhum produto para Pastos no Estoque ainda. Cadastre o produto (marcando \"Para Pastos\") e lance a entrada."
            )}
          </p>
        </div>

        <Grid cols={2}>
          <Field label="Tipo de uso">
            <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoUsoPasto)}>
              {Object.entries(USO_PASTO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Responsável">
            <select className="input" value={resp} onChange={(e) => setResp(e.target.value)}>
              <option value="">Ninguém</option>
              {responsaveis.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
            </select>
          </Field>
        </Grid>
        <Field label="Observações"><textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
        <ErrorNote error={err} />
      </div>
    </Modal>
  );
}
