import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { useFarm } from "@/farm/FarmProvider";
import { Logo } from "@/components/Logo";
import { FullScreenLoader } from "@/components/FullScreenLoader";
import { errorMessage } from "@/lib/errors";
import { UFS } from "@/lib/ufs";

export function NovaFazenda() {
  const { signOut } = useAuth();
  const { farms, loading, refresh, selectFarm } = useFarm();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <FullScreenLoader />;
  const first = farms.length === 0;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data, error } = await supabase.rpc("create_farm", {
        p_name: name,
        p_city: city || null,
        p_state: state || null,
      });
      if (error) throw error;
      await refresh();
      selectFarm(data as string);
      navigate("/", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-black p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Logo className="text-white" />
          {first && (
            <button onClick={() => signOut()} className="btn-ghost px-2 text-sm text-white/70 hover:bg-white/10 hover:text-white"><LogOut className="h-4 w-4" /> Sair</button>
          )}
        </div>
        <form onSubmit={onSubmit} className="card space-y-4">
          <div>
            <h1 className="text-xl font-semibold">{first ? "Cadastre sua primeira fazenda" : "Nova fazenda"}</h1>
            <p className="mt-1 text-sm text-stone-500">
              Você será o dono e poderá convidar gerentes e vaqueiros depois, em Configurações.
            </p>
          </div>
          <div>
            <label className="label" htmlFor="name">Nome da fazenda</label>
            <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
          </div>
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <div>
              <label className="label" htmlFor="city">Município</label>
              <input id="city" className="input" value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="uf">UF</label>
              <select id="uf" className="input" value={state} onChange={(e) => setState(e.target.value)}>
                <option value="">—</option>
                {UFS.map((u) => <option key={u}>{u}</option>)}
              </select>
            </div>
          </div>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            {!first && <button type="button" className="btn-ghost" onClick={() => navigate(-1)}>Cancelar</button>}
            <button className="btn-primary flex-1" disabled={busy}>{busy ? "Criando..." : "Criar fazenda"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
