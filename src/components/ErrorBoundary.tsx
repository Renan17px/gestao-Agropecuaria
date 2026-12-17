import { Component, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

const RELOAD_FLAG = "kn3-recarregou-por-versao";

/** Depois de uma nova publicação, os arquivos antigos somem e o import da tela falha. */
export function isStaleChunkError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|Unable to preload CSS/i.test(msg);
}

/** Recarrega uma vez só (evita laço se o servidor estiver fora do ar). */
export function reloadOnceForNewVersion() {
  if (sessionStorage.getItem(RELOAD_FLAG)) return false;
  sessionStorage.setItem(RELOAD_FLAG, "1");
  window.location.reload();
  return true;
}

export function clearReloadFlag() {
  sessionStorage.removeItem(RELOAD_FLAG);
}

type Props = { children: ReactNode };
type BoundaryProps = Props & { pathname: string };
type State = { error: unknown };

class Boundary extends Component<BoundaryProps, State> {
  state: State = { error: null };

  componentDidUpdate(prev: BoundaryProps) {
    // Saiu da tela com erro pelo menu: tenta montar a nova tela.
    if (this.state.error && prev.pathname !== this.props.pathname) this.setState({ error: null });
  }

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
    if (isStaleChunkError(error)) reloadOnceForNewVersion();
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main role="alert" className="min-h-dvh grid place-items-center bg-black px-6 text-cal">
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-semibold">Esta tela não abriu</h1>
          <p className="mt-2 text-sm text-cal/75">
            Algo deu errado ao montar a página. Tente de novo; se continuar, recarregue.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <button type="button" className="btn-ouro" onClick={() => this.setState({ error: null })}>
              Tentar de novo
            </button>
            <button type="button" className="btn-ouro-contorno" onClick={() => window.location.reload()}>
              Recarregar
            </button>
          </div>
        </div>
      </main>
    );
  }
}

/** Um erro numa tela mostra um aviso em vez de deixar tudo em branco. Ir para outra tela pelo menu limpa o erro. */
export function RouteErrorBoundary({ children }: Props) {
  const { pathname } = useLocation();
  return <Boundary pathname={pathname}>{children}</Boundary>;
}
