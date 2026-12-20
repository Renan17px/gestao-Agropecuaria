import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/auth/AuthProvider";
import { RequireAuth } from "@/auth/RequireAuth";
import { FarmProvider } from "@/farm/FarmProvider";
import { AppLayout } from "@/components/AppLayout";
import { AreaGuard } from "@/components/AreaGuard";
import { useFarm, usePode } from "@/farm/FarmProvider";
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
import { PerdasMortes } from "@/pages/PerdasMortes";
import { Nutricao } from "@/pages/Nutricao";
import { Estoque } from "@/pages/Estoque";
import { Tarefas } from "@/pages/Tarefas";
import { Financeiro } from "@/pages/Financeiro";
import { Parceiros } from "@/pages/Parceiros";
import { Relatorios } from "@/pages/Relatorios";
import { NotasFiscais } from "@/pages/NotasFiscais";
import { ConfinamentoPage } from "@/confinamento/ConfinamentoPage";
import { ResumoFrete } from "@/frete/ResumoFrete";
import { FretesLista } from "@/frete/FretesLista";
import { FreteForm } from "@/frete/FreteForm";
import { FreteFicha } from "@/frete/FreteFicha";
import { Caminhoes } from "@/frete/Caminhoes";
import { Motoristas } from "@/frete/Motoristas";
import { GastosCaminhao } from "@/frete/GastosCaminhao";
import { TransportesLayout } from "@/transportes/TransportesLayout";
import { Financeiro as FinanceiroTransporte } from "@/frete/Financeiro";

// O mapa (MapLibre) é pesado: carrega só quando a rota abre.
const MapaPage = lazy(() => import("@/mapa/MapaPage"));
// Maquete 3D (three.js): só baixa quando a tela abre.
const MaquetePage = lazy(() => import("@/maquete/MaquetePage"));
const RotacaoPage = lazy(() => import("@/rotacao/RotacaoPage"));
const ManutencaoPage = lazy(() => import("@/manutencao/ManutencaoPage"));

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
                      <MapaGuard>
                        <Suspense fallback={<div className="mapa fixed inset-0 bg-nevoa" aria-busy="true" />}>
                          <MapaPage />
                        </Suspense>
                      </MapaGuard>
                    }
                  />
                  <Route
                    path="/maquete"
                    element={
                      <MapaGuard>
                        <Suspense fallback={<div className="mapa fixed inset-0 bg-nevoa" aria-busy="true" />}>
                          <MaquetePage />
                        </Suspense>
                      </MapaGuard>
                    }
                  />
                  {/* Site de Transportes: mesma conta e banco, menu e visual próprios */}
                  <Route path="/transportes" element={<TransportesLayout />}>
                    <Route index element={<ResumoFrete />} />
                    <Route path="fretes" element={<FretesLista />} />
                    <Route path="fretes/novo" element={<FreteForm />} />
                    <Route path="fretes/:id" element={<FreteFicha />} />
                    <Route path="fretes/:id/editar" element={<FreteForm />} />
                    <Route path="caminhoes" element={<Caminhoes />} />
                    <Route path="motoristas" element={<Motoristas />} />
                    <Route path="gastos" element={<GastosCaminhao />} />
                    <Route path="financeiro" element={<FinanceiroTransporte />} />
                  </Route>
                  <Route path="/frete/*" element={<Navigate to="/transportes" replace />} />
                  <Route element={<AppLayout />}>
                    <Route index element={<Inicio />} />
                    <Route path="/rotacao" element={<AreaGuard area="pastos"><Suspense fallback={<Loading />}><RotacaoPage /></Suspense></AreaGuard>} />
                    <Route path="/manutencao-pastos" element={<AreaGuard area="pastos"><Suspense fallback={<Loading />}><ManutencaoPage /></Suspense></AreaGuard>} />
                    <Route path="/lotes" element={<AreaGuard area="rebanho"><Lotes /></AreaGuard>} />
                    <Route path="/lotes/:id" element={<AreaGuard area="rebanho"><LoteFicha /></AreaGuard>} />
                    <Route path="/animais" element={<AreaGuard area="rebanho"><Animais /></AreaGuard>} />
                    <Route path="/animais/:id" element={<AreaGuard area="rebanho"><AnimalFicha /></AreaGuard>} />
                    <Route path="/manejo" element={<AreaGuard area="manejo"><Manejo /></AreaGuard>} />
                    <Route path="/movimentacoes" element={<AreaGuard area="rebanho"><Movimentacoes /></AreaGuard>} />
                    <Route path="/perdas-e-mortes" element={<AreaGuard area="rebanho"><PerdasMortes /></AreaGuard>} />
                    <Route path="/nutricao" element={<AreaGuard area="nutricao"><Nutricao /></AreaGuard>} />
                    <Route path="/confinamento" element={<AreaGuard area="confinamento"><ConfinamentoPage /></AreaGuard>} />
                    <Route path="/estoque" element={<AreaGuard area="estoque"><Estoque /></AreaGuard>} />
                    <Route path="/tarefas" element={<AreaGuard area="tarefas"><Tarefas /></AreaGuard>} />
                    <Route path="/financeiro" element={<AreaGuard area="financeiro"><Financeiro /></AreaGuard>} />
                    <Route path="/parceiros" element={<AreaGuard area="parceiros"><Parceiros /></AreaGuard>} />
                    <Route path="/notas-fiscais" element={<AreaGuard area="notas_fiscais"><NotasFiscais /></AreaGuard>} />
                    <Route path="/relatorios" element={<AreaGuard area="relatorios"><Relatorios /></AreaGuard>} />
                    <Route path="/relatorios/:slug" element={<AreaGuard area="relatorios"><Relatorios /></AreaGuard>} />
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

/** O mapa fica fora do menu lateral: sem acesso a Pastos, volta ao Painel. */
function MapaGuard({ children }: { children: ReactNode }) {
  const pode = usePode();
  const { loading } = useFarm();
  // Ao abrir /mapa direto (ou recarregar), espera as fazendas antes de decidir.
  if (loading) return <div className="mapa fixed inset-0 bg-nevoa" aria-busy="true" />;
  if (!pode.ver("pastos")) return <Navigate to="/" replace />;
  return <>{children}</>;
}
