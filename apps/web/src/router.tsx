import { createBrowserRouter } from "react-router";
import { AdminOnly, Protected } from "./components/Guards";
import { Loading } from "./components/ui";
import { AccountPage } from "./pages/AccountPage";
import { ClientsPage } from "./pages/ClientsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ReportsPage } from "./pages/ReportsPage";
import { TicketPage } from "./pages/TicketPage";
import { TicketsPage } from "./pages/TicketsPage";

export const router = createBrowserRouter([
  { path: "/entrar", element: <LoginPage /> },
  {
    element: <Protected />,
    HydrateFallback: () => <Loading blocks={1} className="m-6 h-40" />,
    children: [
      { index: true, element: <DashboardPage /> },
      {
        path: "/sites/:id",
        // O gráfico é a parte mais pesada do painel e só carrega aqui.
        lazy: async () => ({ Component: (await import("./pages/SitePage")).SitePage }),
      },
      { path: "/chamados", element: <TicketsPage /> },
      { path: "/chamados/:id", element: <TicketPage /> },
      { path: "/relatorios", element: <ReportsPage /> },
      { path: "/conta", element: <AccountPage /> },
      { element: <AdminOnly />, children: [{ path: "/clientes", element: <ClientsPage /> }] },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
