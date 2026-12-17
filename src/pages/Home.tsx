import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { APP_NAME } from "@/lib/config";

/**
 * Página pública de entrada (quem não está logado cai aqui em "/").
 * A capa é a própria logo da KN3 sobre preto puro (mesmo fundo da imagem).
 */
export function Home() {
  return (
    <div className="home bg-cal text-carvao">
      <Cabecalho />
      <Capa />
      <Satelite />
      <OQueControla />
      <ComoComecar />
      <Rodape />
    </div>
  );
}

function Cabecalho() {
  // A marca pequena só aparece depois que a capa (com a logo grande) sai da tela.
  const [rolou, setRolou] = useState(false);
  useEffect(() => {
    const onScroll = () => setRolou(window.scrollY > window.innerHeight * 0.6);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-30 transition-colors duration-300 ${
        rolou ? "bg-black/90 backdrop-blur" : "bg-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <a
          href="#topo"
          aria-label={`${APP_NAME}, voltar ao topo`}
          className={`transition-opacity duration-300 ${rolou ? "opacity-100" : "pointer-events-none opacity-0"}`}
          tabIndex={rolou ? 0 : -1}
        >
          <img src="/marca/kn3-marca.webp" alt="" className="h-8 w-auto" />
        </a>
        <nav className="flex items-center gap-1 sm:gap-3">
          <Link to="/cadastro" className="hidden rounded-full px-4 py-2 text-sm text-white/75 transition hover:text-white sm:inline-flex">
            Criar conta
          </Link>
          <Link to="/entrar" className="btn-ouro-contorno">
            Entrar
          </Link>
        </nav>
      </div>
    </header>
  );
}

function Capa() {
  return (
    <section id="topo" className="relative flex min-h-[100svh] flex-col items-center justify-center bg-black px-5 pb-16 pt-24 text-center">
      <h1 className="sr-only">{APP_NAME}</h1>
      <img
        src="/marca/kn3-capa.webp"
        alt="KN3 Agropecuária: força, genética, resultados"
        width={1000}
        height={1000}
        fetchPriority="high"
        className="capa-logo w-[min(78vw,30rem)] sm:w-[min(60vh,34rem)]"
      />
      <div className="capa-texto mt-2 max-w-xl">
        <p className="titulo-largo text-[1.375rem] leading-snug text-white sm:text-[1.75rem]">
          Rebanho e pasto na mesma tela.
        </p>
        <p className="mx-auto mt-4 max-w-md text-[1.0625rem] leading-relaxed text-white/65">
          Controle do gado de corte com a leitura de satélite de cada piquete. Você vê onde o capim está bom e quanto gado ele aguenta.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link to="/cadastro" className="btn-ouro">
            Criar conta
          </Link>
          <a href="#satelite" className="rounded-full px-5 py-3 text-sm text-white/70 transition hover:text-white">
            Ver como funciona
          </a>
        </div>
      </div>
    </section>
  );
}

function Satelite() {
  return (
    <section id="satelite" className="px-5 py-24 sm:px-8 sm:py-32">
      <div className="mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
        <div className="max-w-lg">
          <h2 className="titulo-largo text-[2rem] leading-[1.1] sm:text-[2.625rem]">
            Saiba como está o capim antes de mudar o gado de piquete.
          </h2>
          <p className="mt-6 text-lg leading-relaxed text-carvao/75">
            Toda vez que o satélite Sentinel-2 passa pela fazenda, medimos o vigor da pastagem em cada piquete que você desenhou no mapa.
          </p>
          <p className="mt-4 text-lg leading-relaxed text-carvao/75">
            Em vez de um gráfico para interpretar, você recebe a resposta: quantas cabeças o piquete suporta, quantos dias de descanso ele já teve e qual é o próximo da rotação.
          </p>
        </div>
        <MapaPiquetes />
      </div>
    </section>
  );
}

/* Mapa ilustrativo: piquetes coloridos pelo vigor da pastagem. */
const VIGOR = { bom: "#5f9433", medio: "#a9a63f", baixo: "#c68a3a" } as const;
type Vigor = keyof typeof VIGOR;

const PIQUETES: { n: number; pts: string; v: Vigor; lx: number; ly: number }[] = [
  { n: 1, pts: "16,16 162,16 147,128 16,140", v: "bom", lx: 80, ly: 78 },
  { n: 2, pts: "162,16 312,16 322,142 147,128", v: "medio", lx: 236, ly: 76 },
  { n: 3, pts: "312,16 464,16 464,122 322,142", v: "baixo", lx: 393, ly: 70 },
  { n: 4, pts: "16,140 147,128 172,242 16,252", v: "medio", lx: 86, ly: 192 },
  { n: 5, pts: "147,128 322,142 297,256 172,242", v: "bom", lx: 236, ly: 193 },
  { n: 6, pts: "322,142 464,122 464,236 297,256", v: "bom", lx: 388, ly: 192 },
  { n: 7, pts: "16,252 172,242 152,344 16,344", v: "bom", lx: 88, ly: 296 },
  { n: 8, pts: "172,242 297,256 312,344 152,344", v: "baixo", lx: 233, ly: 298 },
  { n: 9, pts: "297,256 464,236 464,344 312,344", v: "medio", lx: 384, ly: 294 },
];

function MapaPiquetes() {
  return (
    <figure className="w-full">
      <div className="relative">
        <svg viewBox="0 0 480 360" className="block h-auto w-full" role="img" aria-labelledby="mapa-titulo">
          <title id="mapa-titulo">
            Exemplo de mapa da fazenda com nove piquetes coloridos pelo vigor da pastagem. O piquete 7 está pronto para receber o lote.
          </title>
          <rect x="0" y="0" width="480" height="360" rx="10" fill="#2a3a1f" />
          {PIQUETES.map((p) => (
            <g key={p.n}>
              <polygon points={p.pts} fill={VIGOR[p.v]} stroke="#f3f1e7" strokeWidth="3" strokeLinejoin="round" />
              <text x={p.lx} y={p.ly} textAnchor="middle" dominantBaseline="central" className="mapa-num">
                {p.n}
              </text>
            </g>
          ))}
          {/* córrego */}
          <path d="M 470 30 C 420 90, 380 110, 340 170 S 270 300, 210 352" fill="none" stroke="#7fb3c9" strokeWidth="4" strokeLinecap="round" opacity="0.85" />
          {/* destaque no piquete 7 */}
          <polygon points="16,252 172,242 152,344 16,344" fill="none" stroke="#e3b23c" strokeWidth="4" strokeLinejoin="round" />
        </svg>

        <div className="mt-3 rounded-lg border-l-4 border-ouro bg-white px-4 py-3 text-left sm:absolute sm:-bottom-9 sm:left-[6%] sm:mt-0 sm:w-max sm:border-l-0 sm:shadow-[0_10px_30px_-12px_rgba(20,30,10,0.5)]">
          <p className="text-sm font-semibold">Piquete 7 pronto para o lote</p>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-carvao/65">34 dias de descanso, 2,1 UA/ha sugeridas</p>
        </div>
      </div>
      <figcaption className="mt-4 flex sm:mt-14 flex-wrap items-center gap-x-5 gap-y-2 text-sm text-carvao/65">
        <span>Vigor da pastagem:</span>
        <Legenda cor={VIGOR.bom} texto="bom" />
        <Legenda cor={VIGOR.medio} texto="médio" />
        <Legenda cor={VIGOR.baixo} texto="baixo" />
        <span className="text-carvao/45 sm:ml-auto">Mapa de exemplo</span>
      </figcaption>
    </figure>
  );
}

function Legenda({ cor, texto }: { cor: string; texto: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-3 w-3 rounded-sm" style={{ background: cor }} />
      {texto}
    </span>
  );
}

const AREAS: { titulo: string; itens: string[] }[] = [
  {
    titulo: "Rebanho",
    itens: ["Animais e lotes", "Pesagens e ganho de peso diário", "Vacinas, vermífugos e tratamentos", "Coberturas, prenhez e nascimentos"],
  },
  {
    titulo: "Pasto",
    itens: ["Mapa dos piquetes, desenhado ou importado (KML)", "Vigor de cada piquete pelo satélite", "Lotação e rotação sugeridas", "Aviso quando um piquete começa a cair"],
  },
  {
    titulo: "Dinheiro",
    itens: ["Compras e vendas de gado", "Custos da fazenda por categoria", "Resultado por lote, por cabeça e por arroba"],
  },
];

function OQueControla() {
  return (
    <section className="border-t border-carvao/10 px-5 py-24 sm:px-8 sm:py-28">
      <div className="mx-auto max-w-6xl">
        <h2 className="titulo-largo max-w-2xl text-[1.75rem] leading-tight sm:text-[2.25rem]">
          O dia a dia da fazenda, sem planilha.
        </h2>
        <div className="mt-14 grid gap-12 sm:grid-cols-3 sm:gap-10">
          {AREAS.map((a) => (
            <div key={a.titulo} className="border-t-2 border-ouro pt-5">
              <h3 className="text-lg font-semibold">{a.titulo}</h3>
              <ul className="mt-4 space-y-3 text-[1.0625rem] leading-snug text-carvao/75">
                {a.itens.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-14 max-w-2xl text-[1.0625rem] leading-relaxed text-carvao/70">
          Funciona no computador e no celular. O dono, o gerente e os vaqueiros entram com o próprio acesso, e cada um vê o que precisa.
        </p>
      </div>
    </section>
  );
}

const PASSOS = [
  { titulo: "Crie a conta e cadastre a fazenda", texto: "Nome, município e área. Leva dois minutos." },
  { titulo: "Desenhe os piquetes", texto: "Direto no mapa de satélite, ou importe o arquivo KML que você já tem." },
  { titulo: "Lance os lotes", texto: "Diga qual lote está em qual piquete. A primeira leitura do satélite chega em poucos dias." },
];

function ComoComecar() {
  return (
    <section className="bg-pasto-fundo px-5 py-24 text-white sm:px-8 sm:py-28">
      <div className="mx-auto max-w-6xl">
        <h2 className="titulo-largo text-[1.75rem] leading-tight sm:text-[2.25rem]">Como começar</h2>
        <ol className="mt-12 grid gap-10 sm:grid-cols-3">
          {PASSOS.map((p, i) => (
            <li key={p.titulo} className="flex gap-4">
              <span className="titulo-largo text-3xl leading-none text-ouro" aria-hidden="true">
                {i + 1}
              </span>
              <div>
                <h3 className="font-semibold">{p.titulo}</h3>
                <p className="mt-2 leading-relaxed text-white/65">{p.texto}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-14">
          <Link to="/cadastro" className="btn-ouro">
            Criar conta
          </Link>
        </div>
      </div>
    </section>
  );
}

function Rodape() {
  return (
    <footer className="bg-black px-5 py-12 text-white/55 sm:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <img src="/marca/kn3-marca.webp" alt={APP_NAME} className="h-10 w-auto self-start" />
        <div className="flex flex-col gap-1 text-sm sm:items-end">
          <Link to="/entrar" className="text-white/80 hover:text-white">
            Entrar na minha conta
          </Link>
          <span>
            © {new Date().getFullYear()} {APP_NAME}
          </span>
        </div>
      </div>
    </footer>
  );
}
