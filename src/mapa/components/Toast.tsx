import { useEffect } from "react";

export interface ToastMsg {
  id: number;
  text: string;
  tone?: "ok" | "alerta";
}

export function Toast({ toast, onDone }: { toast: ToastMsg | null; onDone(): void }) {
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(onDone, toast.tone === "alerta" ? 7000 : 3500);
    return () => window.clearTimeout(t);
  }, [toast, onDone]);

  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-14 top-2 z-50 flex justify-center md:inset-x-auto md:top-auto md:right-4 md:bottom-[124px]">
      {toast && (
        <p
          key={toast.id}
          className={`painel pointer-events-auto px-4 py-2.5 text-[14px] font-medium ${toast.tone === "alerta" ? "text-barro-texto" : "text-tinta"}`}
        >
          {toast.text}
        </p>
      )}
    </div>
  );
}
