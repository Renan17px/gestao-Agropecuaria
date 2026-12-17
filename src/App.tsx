import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/auth/AuthProvider";
import { RequireAuth } from "@/auth/RequireAuth";
import { FarmProvider } from "@/farm/FarmProvider";
import { AppLayout } from "@/components/AppLayout";
import { AuthPage } from "@/pages/AuthPage";
import { RedefinirSenha } from "@/pages/RedefinirSenha";
import { NovaFazenda } from "@/pages/NovaFazenda";
import { Inicio } from "@/pages/Inicio";
import { EmBreve } from "@/pages/EmBreve";
import { Configuracoes } from "@/pages/Configuracoes";

// O mapa (MapLibre) é pesado: carrega só quando a rota abre.
const MapaPage = lazy(() => import("@/mapa/MapaPage"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/entrar" element={<AuthPage mode="entrar" />} />
            <Route path="/cadastro" element={<AuthPage mode="cadastro" />} />
            <Route path="/esqueci-senha" element={<AuthPage mode="esqueci" />} />
            <Route path="/redefinir-senha" element={<RedefinirSenha />} />

            <Route element={<RequireAuth />}>
              <Route element={<FarmProviderOutlet />}>
                <Route path="/nova-fazenda" element={<NovaFazenda />} />
                {/* Mapa em tela cheia, fora do layout com menu lateral */}
                <Route
                  path="/mapa"
                  element={
                    <Suspense fallback={<div className="mapa fixed inset-0 bg-nevoa" aria-busy="true" />}>
                      <MapaPage />
                    </Suspense>
                  }
                />
                <Route element={<AppLayout />}>
                  <Route index element={<Inicio />} />
                  <Route path="/rotacao" element={<EmBreve titulo="Rotação" descricao="Qual piquete usar a seguir, por quantos dias e quando voltar." />} />
                  <Route path="/lotes" element={<EmBreve titulo="Lotes" descricao="Lotes do rebanho e em qual piquete cada um está." />} />
                  <Route path="/animais" element={<EmBreve titulo="Animais" descricao="Cadastro individual, pesagens, sanidade e reprodução." />} />
                  <Route path="/financeiro" element={<EmBreve titulo="Financeiro" descricao="Compras, vendas, custos e resultado por lote, cabeça e arroba." />} />
                  <Route path="/configuracoes" element={<Configuracoes />} />
                </Route>
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function FarmProviderOutlet() {
  return (
    <FarmProvider>
      <Outlet />
    </FarmProvider>
  );
}
