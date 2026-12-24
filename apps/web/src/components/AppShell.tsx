import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { Link, NavLink, Outlet, ScrollRestoration, useNavigate } from "react-router";
import { api } from "../lib/api";
import { useUser } from "../lib/session";
import { Logo } from "./Logo";

export function AppShell() {
  const user = useUser();
  const links = [
    { to: "/", label: "Painel" },
    { to: "/chamados", label: "Chamados" },
    { to: "/relatorios", label: "Relatórios" },
    ...(user.role === "ADMIN" ? [{ to: "/clientes", label: "Clientes" }] : []),
    { to: "/conta", label: "Minha conta" },
  ];

  return (
    <>
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-10 focus:rounded-md focus:bg-signal focus:px-4 focus:py-2 focus:text-night"
      >
        Pular para o conteúdo
      </a>
      <header className="border-b border-line print:hidden">
        {user.isDemo && (
          <p className="bg-raised px-4 py-2 text-center text-sm text-soft">
            <strong className="text-ink">Demonstração.</strong> Sites e medições são reais. Contas e
            chamados são fictícios, e qualquer visitante pode mexer aqui.
          </p>
        )}
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 py-4 text-xl font-semibold">
            <Logo />
            VigiaSite
          </Link>
          <nav
            aria-label="Principal"
            className="order-last -mx-4 flex w-screen overflow-x-auto px-2 sm:mx-0 sm:w-auto sm:px-0 lg:order-none"
          >
            {links.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className="flex min-h-12 items-center border-b-2 border-transparent px-3 whitespace-nowrap text-soft transition-colors hover:text-ink aria-[current=page]:border-signal aria-[current=page]:font-semibold aria-[current=page]:text-ink lg:min-h-16"
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <SignOut name={user.name} />
        </div>
      </header>
      <main id="conteudo" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 print:p-0">
        <Outlet />
      </main>
      <ScrollRestoration />
    </>
  );
}

function SignOut({ name }: { name: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => api("/auth/logout", { method: "POST" }),
    onSuccess: async () => {
      await navigate("/entrar");
      // Nada do que esta pessoa viu pode sobrar para a próxima.
      queryClient.clear();
    },
  });

  return (
    <div className="ml-auto flex items-center gap-2">
      <span className="hidden text-soft md:block">{name}</span>
      <button
        type="button"
        onClick={() => signOut.mutate()}
        disabled={signOut.isPending}
        className="flex min-h-11 items-center gap-2 rounded-md px-3 text-soft transition-colors hover:bg-raised hover:text-ink"
      >
        <LogOut className="size-4" aria-hidden="true" />
        Sair
      </button>
    </div>
  );
}
