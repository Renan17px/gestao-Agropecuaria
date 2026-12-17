import { APP_NAME } from "@/lib/config";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <img src="/marca/kn3-marca.webp" alt="" className="h-8 w-auto" />
      <span className="sr-only">{APP_NAME}</span>
      <span aria-hidden="true" className="text-base font-semibold tracking-tight">Agropecuária</span>
    </div>
  );
}
