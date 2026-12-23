import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { RequestError } from "./lib/api";
import { sessionQuery } from "./lib/session";
import { router } from "./router";
import "./styles.css";

/** Sessão vencida em qualquer chamada leva de volta para a tela de entrada. */
function handleExpiredSession(error: Error) {
  if (error instanceof RequestError && error.status === 401) {
    queryClient.setQueryData(sessionQuery.queryKey, null);
  }
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleExpiredSession }),
  mutationCache: new MutationCache({ onError: handleExpiredSession }),
  defaultOptions: {
    queries: {
      // Repetir só ajuda em falha de rede ou do servidor, não em "não encontrado".
      retry: (failures, error) => {
        const status = error instanceof RequestError ? error.status : 0;
        return failures < 2 && (status === 0 || status >= 500);
      },
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
