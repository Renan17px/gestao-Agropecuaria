import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { Logo } from "@/components/Logo";
import { FullScreenLoader } from "@/components/FullScreenLoader";
import { errorMessage } from "@/lib/errors";

export function RedefinirSenha() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <FullScreenLoader />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (password.length < 8) throw new Error("A senha precisa ter pelo menos 8 caracteres.");
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      navigate("/", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-campo-50 to-palha-100 p-4">
      <div className="w-full max-w-sm">
        <Logo className="mb-6 justify-center text-campo-900" />
        <form onSubmit={onSubmit} className="card space-y-4">
          <h1 className="text-xl font-semibold">Nova senha</h1>
          {!user ? (
            <p className="text-sm text-stone-600">O link expirou ou é inválido. Peça um novo em "Esqueci a senha".</p>
          ) : (
            <>
              <div>
                <label className="label" htmlFor="password">Nova senha</label>
                <input id="password" type="password" className="input" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
              </div>
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <button className="btn-primary w-full" disabled={busy}>{busy ? "Salvando..." : "Salvar nova senha"}</button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
