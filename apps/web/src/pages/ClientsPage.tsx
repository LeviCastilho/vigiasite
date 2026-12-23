import type { ClientItem } from "@vigiasite/api/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import {
  Button,
  EmptyState,
  ErrorState,
  FormError,
  IconButton,
  Loading,
  PageHeader,
  TextField,
} from "../components/ui";
import { api, fieldErrors } from "../lib/api";
import { onSubmit } from "../lib/submit";

type User = ClientItem["users"][number];
type OpenDialog =
  | { kind: "client"; client?: ClientItem }
  | { kind: "user"; client: ClientItem }
  | { kind: "remove-client"; client: ClientItem }
  | { kind: "remove-user"; client: ClientItem; user: User };

export function ClientsPage() {
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);
  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api<ClientItem[]>("/clients"),
  });

  return (
    <>
      <PageHeader
        title="Clientes"
        action={
          <Button onClick={() => setDialog({ kind: "client" })}>
            <Plus className="size-5" aria-hidden="true" />
            Cadastrar cliente
          </Button>
        }
      >
        Cada cliente vê só os próprios sites, chamados e relatórios.
      </PageHeader>

      {clients.error && <ErrorState error={clients.error} onRetry={() => void clients.refetch()} />}
      {clients.isPending && <Loading blocks={2} className="h-44" />}
      {clients.data?.length === 0 && (
        <EmptyState title="Nenhum cliente cadastrado">
          Cadastre o primeiro para depois ligar os sites a ele.
        </EmptyState>
      )}
      <ul className="grid gap-5">
        {clients.data?.map((client) => (
          <li key={client.id} className="rounded-lg border border-line bg-panel p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">{client.name}</h2>
              <div className="flex gap-1">
                <IconButton
                  label={`Mudar o nome de ${client.name}`}
                  onClick={() => setDialog({ kind: "client", client })}
                >
                  <Pencil className="size-5" aria-hidden="true" />
                </IconButton>
                <IconButton
                  label={`Excluir ${client.name}`}
                  onClick={() => setDialog({ kind: "remove-client", client })}
                >
                  <Trash2 className="size-5" aria-hidden="true" />
                </IconButton>
              </div>
            </div>
            <div className="mt-4 grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <div>
                <h3 className="text-soft">Sites</h3>
                {client.sites.length === 0 && <p>Nenhum site</p>}
                <ul>
                  {client.sites.map((site) => (
                    <li key={site.id}>
                      <Link
                        to={`/sites/${site.id}`}
                        className="rounded text-signal underline-offset-4 hover:underline"
                      >
                        {site.name}
                      </Link>
                    </li>
                  ))}
                </ul>
                <h3 className="mt-4 text-soft">Chamados em andamento</h3>
                <p>{client.openTickets}</p>
              </div>
              <div>
                <h3 className="text-soft">Quem acessa o painel</h3>
                {client.users.length === 0 && <p>Ninguém ainda</p>}
                <ul className="divide-y divide-line">
                  {client.users.map((user) => (
                    <li key={user.id} className="flex items-center justify-between gap-3 py-2">
                      <p className="min-w-0">
                        {user.name}
                        <span className="block text-sm break-all text-soft">
                          {user.email}
                          {user.isDemo && ", conta de demonstração"}
                        </span>
                      </p>
                      {!user.isDemo && (
                        <IconButton
                          label={`Remover o acesso de ${user.name}`}
                          onClick={() => setDialog({ kind: "remove-user", client, user })}
                        >
                          <Trash2 className="size-5" aria-hidden="true" />
                        </IconButton>
                      )}
                    </li>
                  ))}
                </ul>
                <Button
                  look="secondary"
                  className="mt-3"
                  onClick={() => setDialog({ kind: "user", client })}
                >
                  <UserPlus className="size-4" aria-hidden="true" />
                  Dar acesso
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {dialog?.kind === "client" && <ClientForm client={dialog.client} onClose={close} />}
      {dialog?.kind === "user" && <UserForm client={dialog.client} onClose={close} />}
      {dialog?.kind === "remove-client" && (
        <Remove
          title={`Excluir ${dialog.client.name}?`}
          confirmLabel="Excluir cliente"
          path={`/clients/${dialog.client.id}`}
          onClose={close}
        >
          Os acessos deste cliente também deixam de existir. Clientes com site ou chamado não podem
          ser excluídos.
        </Remove>
      )}
      {dialog?.kind === "remove-user" && (
        <Remove
          title={`Remover o acesso de ${dialog.user.name}?`}
          confirmLabel="Remover acesso"
          path={`/clients/${dialog.client.id}/users/${dialog.user.id}`}
          onClose={close}
        >
          A pessoa sai do painel na hora. O que ela escreveu nos chamados continua no histórico.
        </Remove>
      )}
    </>
  );
}

function useSaveClients(path: string, method: "POST" | "PUT" | "DELETE", onClose: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (form?: FormData) => api(path, { method, body: form && Object.fromEntries(form) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      onClose();
    },
  });
}

function ClientForm({ client, onClose }: { client?: ClientItem; onClose: () => void }) {
  const save = useSaveClients(
    client ? `/clients/${client.id}` : "/clients",
    client ? "PUT" : "POST",
    onClose,
  );
  return (
    <Dialog title={client ? "Mudar nome" : "Cadastrar cliente"} onClose={onClose}>
      <form onSubmit={onSubmit(save.mutate)} className="grid gap-5" noValidate>
        <TextField
          label="Nome do cliente"
          name="name"
          defaultValue={client?.name}
          error={fieldErrors(save.error).name}
        />
        <FormError error={save.error} />
        <Button type="submit" busy={save.isPending} className="justify-self-end">
          {client ? "Salvar nome" : "Cadastrar cliente"}
        </Button>
      </form>
    </Dialog>
  );
}

function UserForm({ client, onClose }: { client: ClientItem; onClose: () => void }) {
  const save = useSaveClients(`/clients/${client.id}/users`, "POST", onClose);
  const errors = fieldErrors(save.error);
  return (
    <Dialog title={`Dar acesso a ${client.name}`} onClose={onClose}>
      <form onSubmit={onSubmit(save.mutate)} className="grid gap-5" noValidate>
        <TextField label="Nome da pessoa" name="name" error={errors.name} />
        <TextField label="E-mail" name="email" type="email" error={errors.email} />
        <TextField
          label="Senha inicial"
          name="password"
          type="password"
          autoComplete="new-password"
          hint="Pelo menos 10 caracteres. A pessoa pode trocar depois em Minha conta."
          error={errors.password}
        />
        <FormError error={save.error} />
        <Button type="submit" busy={save.isPending} className="justify-self-end">
          Dar acesso
        </Button>
      </form>
    </Dialog>
  );
}

function Remove({
  title,
  confirmLabel,
  path,
  onClose,
  children,
}: {
  title: string;
  confirmLabel: string;
  path: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const remove = useSaveClients(path, "DELETE", onClose);
  return (
    <ConfirmDialog
      title={title}
      confirmLabel={confirmLabel}
      onConfirm={() => remove.mutate(undefined)}
      onClose={onClose}
      busy={remove.isPending}
      error={remove.error}
    >
      {children}
    </ConfirmDialog>
  );
}
