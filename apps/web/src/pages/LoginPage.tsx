import type { SessionUser } from "@vigiasite/api/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useLocation } from "react-router";
import { Logo, Porthole } from "../components/Logo";
import { Button, FormError, TextField } from "../components/ui";
import { api, fieldErrors } from "../lib/api";
import { sessionQuery } from "../lib/session";
import { onSubmit } from "../lib/submit";

export function LoginPage() {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery);
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";

  const signIn = useMutation({
    mutationFn: (form: FormData) =>
      api<SessionUser>("/auth/login", { method: "POST", body: Object.fromEntries(form) }),
    onSuccess: (user) => queryClient.setQueryData(sessionQuery.queryKey, user),
  });

  if (session.data) return <Navigate to={from} replace />;

  const errors = fieldErrors(signIn.error);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <title>Entrar | VigiaSite</title>
      <div className="hidden items-center justify-center border-r border-line bg-panel p-12 lg:flex">
        <Porthole className="w-full max-w-md" />
      </div>
      <main className="mx-auto flex w-full max-w-md flex-col justify-center px-6 py-12">
        <div className="flex items-center gap-3 text-2xl font-semibold">
          <Logo className="size-10" />
          VigiaSite
        </div>
        <h1 className="mt-10 text-4xl font-semibold tracking-tight">Seu site está no ar?</h1>
        <p className="mt-3 text-lg text-soft">
          Entre para ver o que está funcionando, o que caiu e o que está sendo ajustado.
        </p>
        <form onSubmit={onSubmit(signIn.mutate)} className="mt-8 grid gap-5" noValidate>
          <TextField
            label="E-mail"
            name="email"
            type="email"
            autoComplete="username"
            error={errors.email}
          />
          <TextField
            label="Senha"
            name="password"
            type="password"
            autoComplete="current-password"
            error={errors.password}
          />
          <FormError error={signIn.error} />
          <Button type="submit" busy={signIn.isPending}>
            Entrar
          </Button>
        </form>
        <p className="mt-8 border-t border-line pt-5 text-sm text-soft">
          Projeto de demonstração. As contas de teste estão no README do repositório.
        </p>
      </main>
    </div>
  );
}
