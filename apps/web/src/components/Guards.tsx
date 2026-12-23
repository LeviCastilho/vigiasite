import { useQuery } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation } from "react-router";
import { sessionQuery, useUser } from "../lib/session";
import { NotFoundPage } from "../pages/NotFoundPage";
import { AppShell } from "./AppShell";
import { ErrorState, Loading } from "./ui";

export function Protected() {
  const session = useQuery(sessionQuery);
  const { pathname } = useLocation();

  if (session.isPending) return <Loading blocks={1} className="m-6 h-40" />;
  if (session.error) {
    return (
      <main className="mx-auto max-w-2xl p-6">
        <ErrorState error={session.error} onRetry={() => void session.refetch()} />
      </main>
    );
  }
  if (!session.data) return <Navigate to="/entrar" replace state={{ from: pathname }} />;
  return <AppShell />;
}

/** Só conforto de navegação. Quem barra de verdade é a API. */
export function AdminOnly() {
  return useUser().role === "ADMIN" ? <Outlet /> : <NotFoundPage />;
}
