import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Map, Layers, Settings } from "lucide-react";
import { useFarm } from "@/farm/FarmProvider";
import { useAuth } from "@/auth/AuthProvider";

export function Inicio() {
  const { current } = useFarm();
  const { user } = useAuth();
  const firstName = (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-stone-500">{firstName ? `Olá, ${firstName}` : "Olá"}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{current?.name}</h1>
        {(current?.city || current?.state) && (
          <p className="text-sm text-stone-500">{[current.city, current.state].filter(Boolean).join(" / ")}</p>
        )}
      </div>

      <div className="card border-dashed bg-campo-50/50">
        <h2 className="font-semibold">Alertas e recomendações</h2>
        <p className="mt-1 text-sm text-stone-600">
          Aqui vão aparecer os avisos de cada piquete (vigor, descanso, lotação) assim que os piquetes forem desenhados no mapa.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Atalho to="/mapa" icon={<Map className="h-5 w-5" />} titulo="Mapa" texto="Desenhar ou importar piquetes" />
        <Atalho to="/lotes" icon={<Layers className="h-5 w-5" />} titulo="Lotes" texto="Organizar o rebanho" />
        <Atalho to="/configuracoes" icon={<Settings className="h-5 w-5" />} titulo="Equipe" texto="Convidar gerente e vaqueiros" />
      </div>
    </div>
  );
}

function Atalho({ to, icon, titulo, texto }: { to: string; icon: ReactNode; titulo: string; texto: string }) {
  return (
    <Link to={to} className="card flex items-start gap-3 transition hover:border-campo-300 hover:shadow">
      <span className="rounded-lg bg-campo-100 p-2 text-campo-700">{icon}</span>
      <span>
        <span className="block font-medium">{titulo}</span>
        <span className="block text-sm text-stone-500">{texto}</span>
      </span>
    </Link>
  );
}
