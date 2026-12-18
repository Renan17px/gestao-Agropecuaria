import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { Panel } from "@/components/ui";
import { NumInput } from "@/components/selects";
import { supabase } from "@/lib/supabase";
import { errorMessage } from "@/lib/errors";
import { fmtBRL, parseNum } from "@/lib/format";

// Widget oficial do Cepea ("Cotações do Cepea no seu site"). Indicador 2 = Boi Gordo CEPEA/ESALQ (SP, R$/@).
// Roda num iframe isolado (sandbox sem allow-same-origin): o script do Cepea não enxerga
// a sessão nem os dados do app. Os dados são do Cepea (uso não comercial com citação);
// para vender o app é preciso licença.
const WIDGET_CEPEA =
  "https://www.cepea.org.br/br/widgetproduto.js.php?fonte=arial&tamanho=12&largura=100%25" +
  "&corfundo=ffffff&cortexto=1b1d18&corlinha=eef0e9&id_indicador%5B%5D=2";

const SRCDOC = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank">
<style>html,body{margin:0;padding:0;background:#fff;font-family:Arial,sans-serif;font-size:12px;color:#1b1d18}
table{width:100%!important;border-collapse:collapse}td,th{padding:3px 4px}a{color:#57534e}</style></head>
<body><script src="${WIDGET_CEPEA}"></script></body></html>`;

/**
 * Arroba do boi no Painel: o preço da praça da fazenda (digitado pelo dono/gerente,
 * o mesmo "preço da arroba" de Configurações) e o indicador do Cepea, atualizado sozinho.
 */
export function CotacaoArrobaPanel({ farmId, uf, precoPraca, gestor }: { farmId: string | undefined; uf: string | null | undefined; precoPraca: number | null; gestor: boolean }) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  const salvar = useMutation({
    mutationFn: async () => {
      const n = parseNum(valor);
      if (n !== null && (n <= 0 || n > 5000)) throw new Error("Informe o preço em R$ por arroba (ex.: 310,00).");
      const { error } = await supabase.from("farm_settings").update({ preco_arroba: n }).eq("farm_id", farmId!);
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["farm_settings"] });
      setEditando(false);
    },
    onError: (e) => setErro(errorMessage(e)),
  });

  const abrir = () => {
    setValor(precoPraca !== null ? String(precoPraca).replace(".", ",") : "");
    setErro(null);
    setEditando(true);
  };

  return (
    <Panel title="Arroba do boi">
      <div className="space-y-3">
        <div>
          <p className="text-xs text-stone-500">Preço na sua praça{uf ? ` (${uf})` : ""}</p>
          {editando ? (
            <form className="mt-1 flex flex-wrap items-start gap-2" onSubmit={(e) => { e.preventDefault(); setErro(null); salvar.mutate(); }}>
              <div className="w-36"><NumInput value={valor} onChange={setValor} suffix="R$/@" autoFocus aria-label="Preço da arroba na praça" placeholder="0,00" /></div>
              <button className="btn-primary" disabled={salvar.isPending}>{salvar.isPending ? "Salvando…" : "Salvar"}</button>
              <button type="button" className="btn-secondary" onClick={() => setEditando(false)}>Cancelar</button>
            </form>
          ) : (
            <div className="flex items-baseline gap-2">
              <p className="numero mt-0.5 text-3xl">{precoPraca !== null ? `${fmtBRL(precoPraca)}/@` : "—"}</p>
              {gestor && (
                <button type="button" onClick={abrir} className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800">
                  <Pencil className="h-3 w-3" /> {precoPraca !== null ? "atualizar" : "informar"}
                </button>
              )}
            </div>
          )}
          {erro && <p className="mt-1 text-xs text-red-700">{erro}</p>}
          <p className="mt-1 text-xs text-stone-500">
            {precoPraca === null && !gestor ? (
              "O dono ou o gerente informa o preço praticado na região."
            ) : (
              <>Digitado pela fazenda; também calcula o valor das arrobas no Pasto e fica em <Link to="/configuracoes" className="underline">Configurações</Link>.</>
            )}
          </p>
        </div>

        <div className="border-t border-stone-200 pt-2.5">
          <p className="mb-1 text-xs text-stone-500">Indicador do Boi Gordo Cepea/Esalq (SP), atualizado pelo Cepea</p>
          <iframe
            title="Indicador do Boi Gordo Cepea/Esalq"
            srcDoc={SRCDOC}
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
            loading="lazy"
            className="h-[118px] w-full border-0"
          />
        </div>
      </div>
    </Panel>
  );
}
