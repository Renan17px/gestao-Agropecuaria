import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { clearReloadFlag, reloadOnceForNewVersion } from "./components/ErrorBoundary";
import "./index.css";

// Depois de uma publicação nova, a aba aberta ainda pede os arquivos da versão
// anterior, que não existem mais: recarrega uma vez para pegar a versão nova.
window.addEventListener("vite:preloadError", (e) => {
  if (reloadOnceForNewVersion()) e.preventDefault();
});
window.addEventListener("load", () => setTimeout(clearReloadFlag, 10_000));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
