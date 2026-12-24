import type { DemoAccount, Role, SessionUser } from "@vigiasite/api/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useLocation } from "react-router";
import { Logo, Porthole } from "../components/Logo";
import { Button, FormError, TextField } from "../components/ui";
import { api, fieldErrors } from "../lib/api";
import { ROLE } from "../lib/labels";
import { sessionQuery } from "../lib/session";
import { onSubmit } from "../lib/submit";

type Credentials = Pick<DemoAccount, "email" | "password">;

const SEES: Record<Role, string> = {
  ADMIN: "Todos os clientes e sites",
  CLIENT: "Só o que é dele",
};

export function LoginPage() {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery);
  const demo = useQuery({
    queryKey: ["demo-accounts"],
    queryFn: () => api<DemoAccount[]>("/auth/demo-accounts"),
    staleTime: Infinity,
  });
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";

  const signIn = useMutation({
    mutationFn: ({ email, password }: Credentials) =>
      api<SessionUser>("/auth/login", { method: "POST", body: { email, password } }),
    onSuccess: (user) => queryClient.setQueryData(sessionQuery.queryKey, user),
  });

  if (session.data) return <Navigate to={from} replace />;

  const errors = fieldErrors(signIn.error);
  const accounts = demo.data ?? [];
  const sending = signIn.isPending ? signIn.variables : null;
  const sendingDemo = accounts.some((account) => account === sending);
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
        {accounts.length > 0 && (
          <section className="mt-7" aria-labelledby="demo">
            <h2 id="demo" className="text-xl font-semibold">
              Demonstração, com sites de verdade
            </h2>
            <p className="mt-1 text-soft">Escolha um perfil e entre sem digitar nada.</p>
            <div className="mt-3 grid gap-2">
              {accounts.map((account) => (
                <Button
                  key={account.email}
                  look="secondary"
                  disabled={signIn.isPending}
                  busy={account === sending}
                  onClick={() => signIn.mutate(account)}
                  className="w-full py-2"
                >
                  <span className="flex flex-1 flex-col text-left sm:flex-row sm:items-baseline sm:justify-between">
                    Entrar como {ROLE[account.role]}{" "}
                    <span className="text-sm font-normal text-soft">{SEES[account.role]}</span>
                  </span>
                </Button>
              ))}
            </div>
            <p className="mt-7 border-t border-line pt-5 text-soft">Ou entre com e-mail e senha.</p>
          </section>
        )}
        <form
          onSubmit={onSubmit((form) => signIn.mutate(Object.fromEntries(form) as Credentials))}
          className={`grid gap-5 ${accounts.length > 0 ? "mt-3" : "mt-8"}`}
          noValidate
        >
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
          <Button type="submit" disabled={signIn.isPending} busy={signIn.isPending && !sendingDemo}>
            Entrar
          </Button>
        </form>
      </main>
    </div>
  );
}
