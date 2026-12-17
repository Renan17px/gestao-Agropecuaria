// Levar registros para outra fazenda do mesmo usuário.
// Regra: a fazenda de origem guarda o registro como "transferido" e a de
// destino recebe uma cópia com o histórico (ver a migração
// 20261218020000_transferencia_entre_fazendas.sql). Só aparece para quem é
// dono ou gerente da fazenda atual e de pelo menos mais uma.
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Truck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useFarm } from "@/farm/FarmProvider";
import { canManageMembers, type MyFarm } from "@/lib/types";
import { run, useFarmMutation } from "@/lib/db";
import { fmtBRL, fmtNum, hoje, parseNum } from "@/lib/format";
import { ErrorNote, Field, Modal } from "@/components/ui";
import { NumInput } from "@/components/selects";

/** Fazendas para onde a pessoa pode levar coisas da fazenda atual. */
export function useDestinos(): MyFarm[] {
  const { farms, current } = useFarm();
  if (!current || !canManageMembers(current.role)) return [];
  return farms.filter((f) => f.id !== current.id && canManageMembers(f.role));
}

/** Botão que só aparece quando há outra fazenda de destino. */
export function BotaoOutraFazenda({ onClick, children = "Outra fazenda", className = "btn-secondary" }: { onClick: () => void; children?: ReactNode; className?: string }) {
  const destinos = useDestinos();
  if (!destinos.length) return null;
  return (
    <button className={className} onClick={onClick} title="Levar para outra fazenda sua">
      <Truck className="h-4 w-4" /> {children}
    </button>
  );
}

function DestinoSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const destinos = useDestinos();
  return (
    <Field label="Fazenda de destino" hint="Aparecem as fazendas em que você é dono ou gerente.">
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {destinos.length > 1 && <option value="">Escolha a fazenda</option>}
        {destinos.map((f) => (
          <option key={f.id} value={f.id}>{f.name}{f.city ? ` (${[f.city, f.state].filter(Boolean).join("/")})` : ""}</option>
        ))}
      </select>
    </Field>
  );
}

/** Estado comum: fazenda escolhida (já vem marcada quando só há uma) e o "feito". */
function useTransferencia(open: boolean) {
  const destinos = useDestinos();
  const { current } = useFarm();
  const [destino, setDestino] = useState("");
  const [data, setData] = useState(hoje());
  const [err, setErr] = useState<unknown>(null);
  const [feito, setFeito] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setDestino(destinos.length === 1 ? destinos[0].id : "");
      setData(hoje());
      setErr(null);
      setFeito(null);
    }
  }, [open]);
  const nomeDestino = destinos.find((f) => f.id === destino)?.name ?? "";
  return { destino, setDestino, data, setData, err, setErr, feito, setFeito, nomeDestino, nomeOrigem: current?.name ?? "" };
}

/** Rodapé do modal: antes e depois de transferir. */
function Rodape({ feito, destino, nomeDestino, onClose, pendente, onConfirmar, rotulo }: {
  feito: string | null; destino: string; nomeDestino: string; onClose: () => void;
  pendente: boolean; onConfirmar: () => void; rotulo: string;
}) {
  const { selectFarm } = useFarm();
  if (feito)
    return (
      <>
        <button className="btn-ghost" onClick={onClose}>Fechar</button>
        <button className="btn-primary" data-autofocus onClick={() => { onClose(); selectFarm(destino); }}>
          Abrir {nomeDestino} <ArrowRight className="h-4 w-4" />
        </button>
      </>
    );
  return (
    <>
      <button className="btn-ghost" onClick={onClose}>Cancelar</button>
      <button className="btn-primary" disabled={pendente || !destino} onClick={onConfirmar}>{rotulo}</button>
    </>
  );
}

function Feito({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-campo-50 px-3 py-3 text-sm text-stone-700 ring-1 ring-campo-200">{children}</p>;
}

function Aviso({ children }: { children: ReactNode }) {
  return <div className="space-y-1 rounded-lg bg-stone-50 px-3 py-2.5 text-xs leading-relaxed text-stone-600">{children}</div>;
}

// Lotes e Pastos da fazenda de destino (a pessoa é membro dela, o RLS deixa ler).
type LoteDestino = { id: string; nome: string; paddock_id: string | null };
function useLotesDestino(destino: string) {
  return useQuery({
    queryKey: ["destino-lotes", destino],
    enabled: !!destino,
    queryFn: async () => {
      const [lotes, pastos] = await Promise.all([
        run<LoteDestino[]>(supabase.from("lots").select("id, nome, paddock_id").eq("farm_id", destino).eq("ativo", true).order("nome")),
        run<Array<{ id: string; nome: string }>>(supabase.from("paddocks").select("id, nome").eq("farm_id", destino)),
      ]);
      const pasto = new Map(pastos.map((p) => [p.id, p.nome]));
      return lotes.map((l) => ({ ...l, pasto: l.paddock_id ? pasto.get(l.paddock_id) ?? null : null }));
    },
  });
}

// ---------------------------------------------------------------------------
// Animais
// ---------------------------------------------------------------------------
export function TransferirAnimaisModal({ open, onClose, ids, rotulo, onDone }: { open: boolean; onClose: () => void; ids: string[]; rotulo?: string; onDone?: () => void }) {
  const t = useTransferencia(open);
  const lotes = useLotesDestino(t.destino);
  const [loteId, setLoteId] = useState("");
  useEffect(() => { setLoteId(""); }, [t.destino]);
  const lote = lotes.data?.find((l) => l.id === loteId);
  // A lista é guardada ao abrir: a tela pode limpar a seleção depois de transferir.
  const [fixos, setFixos] = useState<string[]>(ids);
  useEffect(() => { if (open) setFixos(ids); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = fixos.length;
  const qual = rotulo ? `o animal ${rotulo}` : n === 1 ? "1 animal" : `${n} animais`;

  const salvar = useFarmMutation(async () => {
    if (!t.destino) throw new Error("Escolha a fazenda de destino.");
    return run<number>(supabase.rpc("transfer_animals", { p_animal_ids: fixos, p_farm_destino: t.destino, p_lot_destino: loteId || null, p_data: t.data }));
  }, (qtd) => { t.setFeito(`${qtd === 1 ? "1 animal foi" : `${qtd} animais foram`} para ${t.nomeDestino}${lote ? `, no lote ${lote.nome}` : ""}.`); onDone?.(); });

  return (
    <Modal open={open} onClose={onClose} title={`Levar ${qual} para outra fazenda`}
      footer={<Rodape feito={t.feito} destino={t.destino} nomeDestino={t.nomeDestino} onClose={onClose} pendente={salvar.isPending}
        onConfirmar={() => salvar.mutate(undefined, { onError: t.setErr })} rotulo={n === 1 ? "Transferir animal" : `Transferir ${n} animais`} />}>
      {t.feito ? <Feito>{t.feito} Aqui em {t.nomeOrigem} {n === 1 ? "ele fica" : "eles ficam"} como transferido{n === 1 ? "" : "s"}, com o histórico.</Feito> : (
        <div className="space-y-3">
          <DestinoSelect value={t.destino} onChange={t.setDestino} />
          {t.destino && (
            <Field label="Lote no destino" hint={lote ? (lote.pasto ? `Entra no Pasto do lote: ${lote.pasto}.` : "Esse lote não está em nenhum Pasto.") : "Depois dá para mudar de lote lá."}>
              <select className="input" value={loteId} onChange={(e) => setLoteId(e.target.value)} disabled={lotes.isLoading}>
                <option value="">Sem lote</option>
                {lotes.data?.map((l) => <option key={l.id} value={l.id}>{l.nome}{l.pasto ? ` · ${l.pasto}` : ""}</option>)}
              </select>
            </Field>
          )}
          <Field label="Data da transferência"><input type="date" className="input" value={t.data} onChange={(e) => t.setData(e.target.value)} /></Field>
          <Aviso>
            <p>Em {t.nomeOrigem} {n === 1 ? "o animal fica registrado" : "os animais ficam registrados"} como transferido{n === 1 ? "" : "s"}, e os relatórios passados continuam iguais.</p>
            <p>{t.nomeDestino || "O destino"} recebe pesagens, sanidade e reprodução. O financeiro continua aqui.</p>
          </Aviso>
          <ErrorNote error={t.err} />
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Lote inteiro
// ---------------------------------------------------------------------------
export function TransferirLoteModal({ open, onClose, lote, cabecas, onDone }: { open: boolean; onClose: () => void; lote: { id: string; nome: string }; cabecas: number; onDone?: () => void }) {
  const t = useTransferencia(open);
  const lotes = useLotesDestino(t.destino);
  const [loteId, setLoteId] = useState("");
  useEffect(() => { setLoteId(""); }, [t.destino]);
  const mesmoNome = lotes.data?.find((l) => l.nome.trim().toLowerCase() === lote.nome.trim().toLowerCase());
  const escolhido = lotes.data?.find((l) => l.id === loteId);
  const nomeFinal = escolhido?.nome ?? mesmoNome?.nome ?? lote.nome;

  const salvar = useFarmMutation(async () => {
    if (!t.destino) throw new Error("Escolha a fazenda de destino.");
    return run<string>(supabase.rpc("transfer_lot", { p_lot_id: lote.id, p_farm_destino: t.destino, p_lot_destino: loteId || null, p_data: t.data }));
  }, () => { t.setFeito(`O lote ${lote.nome} foi para ${t.nomeDestino}, no lote ${nomeFinal}.`); onDone?.(); });

  return (
    <Modal open={open} onClose={onClose} title={`Levar o lote ${lote.nome} para outra fazenda`}
      footer={<Rodape feito={t.feito} destino={t.destino} nomeDestino={t.nomeDestino} onClose={onClose} pendente={salvar.isPending}
        onConfirmar={() => salvar.mutate(undefined, { onError: t.setErr })} rotulo={`Transferir ${cabecas === 1 ? "1 cabeça" : `${cabecas} cabeças`}`} />}>
      {t.feito ? <Feito>{t.feito} Aqui em {t.nomeOrigem} o lote fica encerrado, com o histórico.</Feito> : (
        <div className="space-y-3">
          <DestinoSelect value={t.destino} onChange={t.setDestino} />
          {t.destino && (
            <Field label="Lote no destino">
              <select className="input" value={loteId} onChange={(e) => setLoteId(e.target.value)} disabled={lotes.isLoading}>
                <option value="">{mesmoNome ? `Juntar ao lote ${mesmoNome.nome} (mesmo nome)` : `Lote novo: ${lote.nome}`}</option>
                {lotes.data?.filter((l) => l.id !== mesmoNome?.id).map((l) => <option key={l.id} value={l.id}>Juntar ao lote {l.nome}{l.pasto ? ` · ${l.pasto}` : ""}</option>)}
              </select>
            </Field>
          )}
          <Field label="Data da transferência"><input type="date" className="input" value={t.data} onChange={(e) => t.setData(e.target.value)} /></Field>
          <Aviso>
            <p>Vão {cabecas === 1 ? "1 cabeça" : `${cabecas} cabeças`}: os animais com brinco, com o histórico de cada um, e as cabeças sem brinco.</p>
            <p>Aqui o lote sai do Pasto e fica encerrado. Num lote novo no destino vão também as pesagens do lote, a sanidade do lote e a dieta.</p>
          </Aviso>
          <ErrorNote error={t.err} />
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Estoque
// ---------------------------------------------------------------------------
export function TransferirEstoqueModal({ open, onClose, item, saldo, custoMedio }: {
  open: boolean; onClose: () => void; item: { id: string; nome: string; unidade: string }; saldo: number; custoMedio: number | null;
}) {
  const t = useTransferencia(open);
  const [qtd, setQtd] = useState("");
  useEffect(() => { if (open) setQtd(""); }, [open]);
  const q = parseNum(qtd) ?? 0;
  const maior = q > saldo + 1e-9;

  const salvar = useFarmMutation(async () => {
    if (!t.destino) throw new Error("Escolha a fazenda de destino.");
    if (q <= 0) throw new Error("Informe a quantidade.");
    if (maior) throw new Error(`Só há ${fmtNum(saldo, 2)} ${item.unidade} em estoque.`);
    return run<string>(supabase.rpc("transfer_stock", { p_item_id: item.id, p_farm_destino: t.destino, p_quantidade: q, p_data: t.data }));
  }, () => t.setFeito(`${fmtNum(q, 2)} ${item.unidade} de ${item.nome} foram para ${t.nomeDestino}.`));

  return (
    <Modal open={open} onClose={onClose} title={`Levar ${item.nome} para outra fazenda`}
      footer={<Rodape feito={t.feito} destino={t.destino} nomeDestino={t.nomeDestino} onClose={onClose} pendente={salvar.isPending}
        onConfirmar={() => salvar.mutate(undefined, { onError: t.setErr })} rotulo="Transferir" />}>
      {t.feito ? <Feito>{t.feito} Aqui ficou registrada a saída; lá, a entrada com o mesmo custo.</Feito> : (
        <div className="space-y-3">
          <DestinoSelect value={t.destino} onChange={t.setDestino} />
          <Field label="Quantidade" hint={
            <>
              Em estoque: {fmtNum(saldo, 2)} {item.unidade}.{" "}
              <button type="button" className="underline decoration-stone-300 underline-offset-2 hover:text-stone-800" onClick={() => setQtd(String(+saldo.toFixed(3)).replace(".", ","))}>Levar tudo</button>
            </>
          }>
            <NumInput value={qtd} onChange={setQtd} suffix={item.unidade} aria-invalid={maior} />
          </Field>
          {maior && <p className="text-sm text-red-700">Só há {fmtNum(saldo, 2)} {item.unidade} em estoque.</p>}
          <Field label="Data da transferência"><input type="date" className="input" value={t.data} onChange={(e) => t.setData(e.target.value)} /></Field>
          <Aviso>
            <p>Sai daqui e entra em {t.nomeDestino || "outra fazenda"} no item de mesmo nome (ou num item novo){custoMedio != null && q > 0 ? `, valendo ${fmtBRL(q * custoMedio)} pelo custo médio` : ""}. Não gera lançamento no financeiro.</p>
          </Aviso>
          <ErrorNote error={t.err} />
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Dieta e parceiro: cópia
// ---------------------------------------------------------------------------
export function CopiarParaFazendaModal({ open, onClose, tipo, registro }: { open: boolean; onClose: () => void; tipo: "dieta" | "parceiro"; registro: { id: string; nome: string } }) {
  const t = useTransferencia(open);
  const salvar = useFarmMutation(async () => {
    if (!t.destino) throw new Error("Escolha a fazenda de destino.");
    return tipo === "dieta"
      ? run<string>(supabase.rpc("transfer_diet", { p_diet_id: registro.id, p_farm_destino: t.destino }))
      : run<string>(supabase.rpc("transfer_partner", { p_partner_id: registro.id, p_farm_destino: t.destino }));
  }, () => t.setFeito(`${registro.nome} já está em ${t.nomeDestino}.`));

  return (
    <Modal open={open} onClose={onClose} title={`Levar ${registro.nome} para outra fazenda`}
      footer={<Rodape feito={t.feito} destino={t.destino} nomeDestino={t.nomeDestino} onClose={onClose} pendente={salvar.isPending}
        onConfirmar={() => salvar.mutate(undefined, { onError: t.setErr })} rotulo={tipo === "dieta" ? "Copiar dieta" : "Copiar parceiro"} />}>
      {t.feito ? <Feito>{t.feito} {tipo === "dieta" ? "A dieta" : "O parceiro"} continua aqui também.</Feito> : (
        <div className="space-y-3">
          <DestinoSelect value={t.destino} onChange={t.setDestino} />
          <Aviso>
            {tipo === "dieta" ? (
              <p>A dieta é copiada com os ingredientes. Ingrediente que não existe no estoque do destino é criado lá, sem saldo. Se já houver uma dieta com esse nome no destino, ela fica como está.</p>
            ) : (
              <p>O cadastro é copiado e continua aqui também. Se já houver um parceiro com esse nome no destino, ele fica como está.</p>
            )}
          </Aviso>
          <ErrorNote error={t.err} />
        </div>
      )}
    </Modal>
  );
}
