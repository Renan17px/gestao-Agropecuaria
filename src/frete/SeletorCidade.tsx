import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cidades, estados, nomeCidade, normalizar, type Estado } from "./cidades";
import type { Cidade } from "./tipos";

/** Estado (lista do IBGE) e cidade com pesquisa. Sem estado, pesquisa no país todo. */
export function SeletorCidade({ rotulo, valor, onChange }: { rotulo: string; valor: Cidade | null; onChange: (c: Cidade | null) => void }) {
  const id = useId();
  const [ufs, setUfs] = useState<Estado[]>([]);
  const [uf, setUf] = useState(valor?.uf ?? "");
  const [lista, setLista] = useState<Cidade[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [texto, setTexto] = useState(nomeCidade(valor));
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const ul = useRef<HTMLUListElement>(null);

  useEffect(() => void estados().then(setUfs), []);
  useEffect(() => {
    setTexto(nomeCidade(valor));
    if (valor) setUf(valor.uf);
  }, [valor?.codigo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    void cidades(uf || null).then((l) => {
      if (!vivo) return;
      setLista(l);
      setCarregando(false);
    });
    return () => {
      vivo = false;
    };
  }, [uf]);

  const filtradas = useMemo(() => {
    const q = normalizar(texto.replace(/\s*\([A-Z]{2}\)\s*$/, ""));
    if (!q) return lista.slice(0, 60);
    const comeca: Cidade[] = [];
    const contem: Cidade[] = [];
    for (const c of lista) {
      const n = normalizar(c.nome);
      if (n.startsWith(q)) comeca.push(c);
      else if (n.includes(q)) contem.push(c);
      if (comeca.length >= 60) break;
    }
    return [...comeca, ...contem].slice(0, 60);
  }, [lista, texto]);
  useEffect(() => setAtivo(0), [texto, uf]);
  useEffect(() => ul.current?.children[ativo]?.scrollIntoView({ block: "nearest" }), [ativo]);

  const escolher = (c: Cidade) => {
    onChange(c);
    setUf(c.uf);
    setTexto(nomeCidade(c));
    setAberto(false);
  };

  return (
    <fieldset className="min-w-0">
      <legend className="label">{rotulo}</legend>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <select
          className="input"
          aria-label={`Estado de ${rotulo.toLowerCase()}`}
          value={uf}
          onChange={(e) => {
            setUf(e.target.value);
            if (valor && valor.uf !== e.target.value) {
              onChange(null);
              setTexto("");
            }
          }}
        >
          <option value="">Todos os estados</option>
          {ufs.map((e) => <option key={e.sigla} value={e.sigla}>{e.nome} ({e.sigla})</option>)}
        </select>
        <div className="relative">
          <input
            className="input"
            role="combobox"
            aria-label={`Cidade de ${rotulo.toLowerCase()}`}
            aria-expanded={aberto}
            aria-controls={id}
            aria-autocomplete="list"
            aria-activedescendant={aberto && filtradas[ativo] ? `${id}-${ativo}` : undefined}
            autoComplete="off"
            placeholder={carregando ? "Carregando cidades…" : "Digite para pesquisar a cidade"}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setAberto(true);
              if (valor) onChange(null);
            }}
            onFocus={() => setAberto(true)}
            onBlur={() => setTimeout(() => setAberto(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAberto(true);
                setAtivo((a) => Math.min(a + 1, filtradas.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAtivo((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && aberto && filtradas[ativo]) {
                e.preventDefault();
                escolher(filtradas[ativo]);
              } else if (e.key === "Escape") setAberto(false);
            }}
          />
          {aberto && (
            <ul id={id} ref={ul} role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-stone-300 bg-white p-1 shadow-lg">
              {filtradas.length === 0 && !carregando && <li className="px-3 py-2 text-sm text-stone-500">Nenhuma cidade com esse nome{uf ? ` em ${uf}` : ""}.</li>}
              {filtradas.map((c, i) => (
                <li
                  key={c.codigo}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === ativo}
                  className={`flex cursor-pointer justify-between gap-2 rounded-md px-3 py-2 text-sm ${i === ativo ? "bg-campo-100" : ""}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    escolher(c);
                  }}
                  onMouseEnter={() => setAtivo(i)}
                >
                  {c.nome} <span className="text-stone-500">{c.uf}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </fieldset>
  );
}
