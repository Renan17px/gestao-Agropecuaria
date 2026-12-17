import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { Logo } from "@/components/Logo";
import { errorMessage } from "@/lib/errors";

// Não há cadastro público: as contas são criadas pelo administrador.
type Mode = "entrar" | "esqueci";

export function AuthPage({ mode }: { mode: Mode }) {
  const { user } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const from = (location.state as { from?: string } | null)?.from ?? "/";
  if (user && mode !== "esqueci") return <Navigate to={from} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "entrar") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/redefinir-senha`,
        });
        if (error) throw error;
        setInfo("Se existir uma conta com esse e-mail, você vai receber um link para criar uma nova senha.");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const title = { entrar: "Entrar", esqueci: "Recuperar senha" }[mode];

  return (
    <div className="flex min-h-screen items-center justify-center bg-black p-4">
      <div className="w-full max-w-sm">
        <Link to="/" aria-label="Voltar à página inicial" className="mb-6 flex justify-center">
          <Logo className="text-white" />
        </Link>
        <form onSubmit={onSubmit} className="card space-y-4">
          <h1 className="text-xl font-semibold">{title}</h1>

          <div>
            <label className="label" htmlFor="email">E-mail</label>
            <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>

          {mode !== "esqueci" && (
            <div>
              <label className="label" htmlFor="password">Senha</label>
              <input
                id="password"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
          )}

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {info && <p className="rounded-lg bg-campo-50 px-3 py-2 text-sm text-campo-800">{info}</p>}

          <button type="submit" className="btn-ouro w-full disabled:cursor-not-allowed disabled:opacity-60" disabled={busy}>
            {busy ? "Aguarde..." : title}
          </button>

          <div className="flex flex-col gap-1 text-center text-sm">
            {mode === "entrar" ? (
              <>
                <Link to="/esqueci-senha" className="text-stone-500 hover:underline">Esqueci a senha</Link>
                <p className="mt-2 text-stone-400">Ainda não tem acesso? Peça ao administrador.</p>
              </>
            ) : (
              <Link to="/entrar" className="text-campo-700 hover:underline">Voltar para entrar</Link>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
