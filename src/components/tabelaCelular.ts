// No celular, tabela larga vira lista de cartões (sem arrastar para o lado).
// Este gancho observa a área de conteúdo e marca cada tabela ".tabela":
//   - cada célula ganha data-rotulo com o título da coluna (o CSS mostra o
//     rótulo em cima do valor);
//   - no cartão, a primeira célula com texto é o título e a última coluna de
//     número (classe "num") com valor vai para o lado dele, em destaque;
//     texto comprido ganha data-largo e usa a largura toda;
//   - a tabela ganha data-cartoes quando tem mais de 3 colunas ou quando não
//     cabe na largura da tela. Tabelas pequenas continuam como tabela.
// Assim todas as telas mudam juntas, sem reescrever cada tabela.
// Uma tabela pode recusar com data-sem-cartoes.
import { useEffect } from "react";

const CELULAR = "(max-width: 767px)";

function textoDoCabecalho(th: Element): string {
  // Ignora ícones de ordenação e espaços extras.
  return (th.textContent ?? "").replace(/\s+/g, " ").trim();
}

function soTemControles(td: HTMLElement): boolean {
  // Célula só com botões, links-ícone ou caixa de marcar (sem texto próprio).
  if (!td.querySelector("button, a, input, select")) return false;
  const clone = td.cloneNode(true) as HTMLElement;
  // Link com texto é conteúdo (ex.: nome do lote); botão é ação.
  clone.querySelectorAll("button, input, select, svg").forEach((n) => n.remove());
  return (clone.textContent ?? "").trim() === "";
}

export function marcarTabela(t: HTMLTableElement) {
  if (t.hasAttribute("data-sem-cartoes")) return;
  const cab = t.tHead?.rows[t.tHead.rows.length - 1];
  const rotulos: string[] = [];
  if (cab) {
    let col = 0;
    for (const th of Array.from(cab.cells)) {
      const txt = textoDoCabecalho(th);
      for (let i = 0; i < th.colSpan; i++) rotulos[col++] = txt;
    }
  }
  const colunas = rotulos.length || t.rows[0]?.cells.length || 0;

  const linhas = [...Array.from(t.tBodies).flatMap((b) => Array.from(b.rows)), ...Array.from(t.tFoot?.rows ?? [])];
  for (const tr of linhas) {
    let col = 0;
    let titulo = false;
    const celulas = Array.from(tr.cells) as HTMLElement[];
    // Valor em destaque: a última coluna de número que tem algo escrito.
    const valor = [...celulas].reverse().find(
      (td) => td.classList.contains("num") && !td.classList.contains("hidden") && (td.textContent ?? "").trim() !== "",
    );
    for (const td of celulas) {
      const c = td as HTMLTableCellElement;
      const r = c.colSpan > 1 ? "" : (rotulos[col] ?? "");
      if (td.getAttribute("data-rotulo") !== r) td.setAttribute("data-rotulo", r);
      let papel = "";
      if (c.colSpan >= colunas && colunas > 1) papel = "inteira";
      else if (td.querySelector('input[type="checkbox"]') && soTemControles(td)) papel = "marcar";
      else if (soTemControles(td)) papel = "acoes";
      else if (!titulo && td !== valor) {
        papel = "titulo";
        titulo = true;
      } else if (td === valor && titulo) papel = "valor";
      if ((td.getAttribute("data-cel") ?? "") !== papel) {
        if (papel) td.setAttribute("data-cel", papel);
        else td.removeAttribute("data-cel");
      }
      const largo = !papel && (td.textContent ?? "").trim().length > 22;
      if (largo !== td.hasAttribute("data-largo")) td.toggleAttribute("data-largo", largo);
      col += c.colSpan;
    }
  }

  // Decide se vira cartão: mede como tabela, sem o estilo de cartão.
  const tinha = t.hasAttribute("data-cartoes");
  if (tinha) t.removeAttribute("data-cartoes");
  const caixa = t.parentElement;
  const larga = caixa ? t.scrollWidth > caixa.clientWidth + 1 : false;
  if (colunas > 3 || larga) t.setAttribute("data-cartoes", "");
}

export function useTabelasEmCartao(raiz: HTMLElement | null) {
  useEffect(() => {
    if (!raiz) return;
    const mq = window.matchMedia(CELULAR);
    let agendado = 0;

    const marcarTudo = () => {
      agendado = 0;
      if (!mq.matches) {
        raiz.querySelectorAll("table.tabela[data-cartoes]").forEach((t) => t.removeAttribute("data-cartoes"));
        return;
      }
      obs.disconnect();
      raiz.querySelectorAll<HTMLTableElement>("table.tabela").forEach(marcarTabela);
      obs.observe(raiz, { childList: true, subtree: true, characterData: true });
    };
    const agendar = () => {
      if (!agendado) agendado = requestAnimationFrame(marcarTudo);
    };

    const obs = new MutationObserver(agendar);
    obs.observe(raiz, { childList: true, subtree: true, characterData: true });
    mq.addEventListener("change", agendar);
    marcarTudo();
    return () => {
      obs.disconnect();
      mq.removeEventListener("change", agendar);
      if (agendado) cancelAnimationFrame(agendado);
    };
  }, [raiz]);
}
