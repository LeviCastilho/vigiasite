import type { SessionUser } from "@vigiasite/api/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { useRef } from "react";
import { Button, FormError, PageHeader, Panel, TextField } from "../components/ui";
import { api, fieldErrors } from "../lib/api";
import { sessionQuery, useUser } from "../lib/session";
import { onSubmit } from "../lib/submit";

export function AccountPage() {
  const user = useUser();
  const queryClient = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const save = useMutation({
    mutationFn: (fields: FormData) =>
      api<SessionUser>("/account", {
        method: "PUT",
        body: {
          email: fields.get("email"),
          currentPassword: fields.get("currentPassword"),
          newPassword: fields.get("newPassword") || undefined,
        },
      }),
    onSuccess: (updated) => {
      form.current?.reset();
      queryClient.setQueryData(sessionQuery.queryKey, updated);
    },
  });
  const errors = fieldErrors(save.error);

  return (
    <>
      <PageHeader title="Minha conta">
        {user.isDemo
          ? "Esta é uma conta pública de demonstração. E-mail e senha não podem ser alterados."
          : "Troque aqui o e-mail e a senha que você usa para entrar."}
      </PageHeader>
      <Panel className="max-w-xl">
        <form ref={form} onSubmit={onSubmit(save.mutate)} noValidate>
          <fieldset disabled={user.isDemo} className="grid gap-5">
            <legend className="sr-only">Dados de acesso</legend>
            <TextField
              label="E-mail"
              name="email"
              type="email"
              autoComplete="email"
              defaultValue={user.email}
              error={errors.email}
            />
            <TextField
              label="Senha nova (opcional)"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              hint="Pelo menos 10 caracteres. Trocar a senha encerra as sessões em outros aparelhos."
              error={errors.newPassword}
            />
            <TextField
              label="Senha atual"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              hint="Pedimos para confirmar que é você."
              error={errors.currentPassword}
            />
            <FormError error={save.error} />
            {save.isSuccess && (
              <p role="status" className="flex gap-2 text-up">
                <CircleCheck className="size-5 shrink-0" aria-hidden="true" />
                Dados de acesso atualizados.
              </p>
            )}
            <Button type="submit" busy={save.isPending} className="justify-self-start">
              Salvar dados de acesso
            </Button>
          </fieldset>
        </form>
      </Panel>
    </>
  );
}
