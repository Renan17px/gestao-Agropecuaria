import { Sprout } from "lucide-react";

export function EmBreve({ titulo, descricao }: { titulo: string; descricao: string }) {
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">{titulo}</h1>
      <div className="card flex flex-col items-center py-16 text-center">
        <Sprout className="mb-3 h-10 w-10 text-campo-500" />
        <p className="font-medium">Em construção</p>
        <p className="mt-1 max-w-sm text-sm text-stone-500">{descricao}</p>
      </div>
    </div>
  );
}
