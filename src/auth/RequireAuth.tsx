import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthProvider";
import { FullScreenLoader } from "@/components/FullScreenLoader";
import { Home } from "@/pages/Home";

export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullScreenLoader />;
  // Visitante na raiz vê a página pública; nas outras rotas vai para o login.
  if (!user && location.pathname === "/") return <Home />;
  if (!user) return <Navigate to="/entrar" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
