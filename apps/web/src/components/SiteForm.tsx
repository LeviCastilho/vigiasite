import type { ClientItem, SiteDetail } from "@vigiasite/api/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api, fieldErrors } from "../lib/api";
import { useUser } from "../lib/session";
import { onSubmit } from "../lib/submit";
import { Dialog } from "./Dialog";
import { Button, ErrorState, FormError, Loading, SelectField, TextArea, TextField } from "./ui";

/** Cadastro e edição. Sem `site`, cria um novo. */
export function SiteForm({ site, onClose }: { site?: SiteDetail; onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { isDemo } = useUser();
  const [name, setName] = useState(site?.name ?? "");
  const [slug, setSlug] = useState(site?.slug);

  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api<ClientItem[]>("/clients"),
  });

  const save = useMutation({
    mutationFn: (form: FormData) =>
      api<{ id: number }>(site ? `/sites/${site.id}` : "/sites", {
        method: site ? "PUT" : "POST",
        body: {
          ...Object.fromEntries(form),
          clientId: Number(form.get("clientId")),
          intervalMinutes: Number(form.get("intervalMinutes")),
        },
      }),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ["sites"] });
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      onClose();
      if (!site) await navigate(`/sites/${id}`);
    },
  });
  const errors = fieldErrors(save.error);

  return (
    <Dialog title={site ? "Editar site" : "Cadastrar site"} onClose={onClose}>
      {clients.isPending && <Loading blocks={2} className="h-16" />}
      {clients.error && <ErrorState error={clients.error} onRetry={() => void clients.refetch()} />}
      {clients.data?.length === 0 && (
        <p>Todo site pertence a um cliente. Cadastre um cliente primeiro.</p>
      )}
      {clients.data && clients.data.length > 0 && (
        <form onSubmit={onSubmit(save.mutate)} className="grid gap-5" noValidate>
          <TextField
            label="Nome do site"
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={errors.name}
          />
          <TextField
            label="Endereço"
            name="url"
            type="url"
            inputMode="url"
            placeholder="https://www.seusite.com.br"
            defaultValue={site?.url}
            error={errors.url}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <SelectField
              label="Cliente"
              name="clientId"
              defaultValue={site?.client.id}
              error={errors.clientId}
            >
              {clients.data.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Checar a cada"
              name="intervalMinutes"
              defaultValue={site?.intervalMinutes ?? 5}
              error={errors.intervalMinutes}
            >
              <option value={1}>1 minuto</option>
              <option value={5}>5 minutos</option>
              <option value={15}>15 minutos</option>
            </SelectField>
          </div>
          <TextField
            label="Apelido do link rastreável"
            name="slug"
            value={slug ?? toSlug(name)}
            onChange={(event) => setSlug(event.target.value)}
            hint={`O link do WhatsApp fica ${window.location.origin}/r/${slug ?? (toSlug(name) || "apelido")}`}
            error={errors.slug}
          />
          <TextField
            label="WhatsApp do site (opcional)"
            name="whatsappNumber"
            type="tel"
            placeholder="(11) 91234-5678"
            defaultValue={site?.whatsappNumber?.slice(2)}
            disabled={isDemo}
            hint={
              isDemo
                ? "Desligado na demonstração, para o link não levar a um número de verdade."
                : "Com ele, dá para contar os cliques no botão de WhatsApp."
            }
            error={errors.whatsappNumber}
          />
          <TextArea
            label="Mensagem inicial (opcional)"
            name="whatsappMessage"
            rows={2}
            placeholder="Olá! Vim pelo site."
            defaultValue={site?.whatsappMessage ?? ""}
            error={errors.whatsappMessage}
          />
          <FormError error={save.error} />
          <div className="flex justify-end gap-3">
            <Button look="secondary" onClick={onClose}>
              Voltar
            </Button>
            <Button type="submit" busy={save.isPending}>
              {site ? "Salvar alterações" : "Cadastrar site"}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function toSlug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
