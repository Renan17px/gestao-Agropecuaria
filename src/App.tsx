import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/auth/AuthProvider";
import { RequireAuth } from "@/auth/RequireAuth";
import { FarmProvider } from "@/farm/FarmProvider";
import { AppLayout } from "@/components/AppLayout";
import { RouteErrorBoundary } from "@/components/ErrorBoundary";
import { AuthPage } from "@/pages/AuthPage";
import { RedefinirSenha } from "@/pages/RedefinirSenha";
import { NovaFazenda } from "@/pages/NovaFazenda";
import { Inicio } from "@/pages/Inicio";
import { Loading } from "@/components/ui";
import { Configuracoes } from "@/pages/Configuracoes";
import { Usuarios } from "@/admin/Usuarios";
import { Animais } from "@/pages/Animais";
import { AnimalFicha } from "@/pages/AnimalFicha";
import { Lotes } from "@/pages/Lotes";
import { LoteFicha } from "@/pages/LoteFicha";
import { Manejo } from "@/pages/Manejo";
import { Movimentacoes } from "@/pages/Movimentacoes";
import { Nutricao } from "@/pages/Nutricao";
import { Estoque } from "@/pages/Estoque";
import { Tarefas } from "@/pages/Tarefas";
import { Financeiro } from "@/pages/Financeiro";
import { Parceiros } from "@/pages/Parceiros";
import { Relatorios } from "@/pages/Relatorios";
import { NotasFiscais } from "@/pages/NotasFiscais";
import { ConfinamentoPage } from "@/confinamento/ConfinamentoPage";

// O mapa (MapLibre) é pesado: carrega só quando a rota abre.
const MapaPage = lazy(() => import("@/mapa/MapaPage"));
const RotacaoPage = lazy(() => import("@/rotacao/RotacaoPage"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <RouteErrorBoundary>
            <Routes>
              <Route path="/entrar" element={<AuthPage mode="entrar" />} />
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
                    <Route path="/rotacao" element={<Suspense fallback={<Loading />}><RotacaoPage /></Suspense>} />
                    <Route path="/lotes" element={<Lotes />} />
                    <Route path="/lotes/:id" element={<LoteFicha />} />
                    <Route path="/animais" element={<Animais />} />
                    <Route path="/animais/:id" element={<AnimalFicha />} />
                    <Route path="/manejo" element={<Manejo />} />
                    <Route path="/movimentacoes" element={<Movimentacoes />} />
                    <Route path="/nutricao" element={<Nutricao />} />
                    <Route path="/confinamento" element={<ConfinamentoPage />} />
                    <Route path="/estoque" element={<Estoque />} />
                    <Route path="/tarefas" element={<Tarefas />} />
                    <Route path="/financeiro" element={<Financeiro />} />
                    <Route path="/parceiros" element={<Parceiros />} />
                    <Route path="/notas-fiscais" element={<NotasFiscais />} />
                    <Route path="/relatorios" element={<Relatorios />} />
                    <Route path="/relatorios/:slug" element={<Relatorios />} />
                    <Route path="/configuracoes" element={<Configuracoes />} />
                    <Route path="/usuarios" element={<Usuarios />} />
                  </Route>
                </Route>
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </RouteErrorBoundary>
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
