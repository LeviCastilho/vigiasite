import type { SiteSummary, TicketStatus, TicketSummary } from "@vigiasite/api/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Dialog } from "../components/Dialog";
import { PriorityLabel, TicketStatusBadge } from "../components/TicketBits";
import {
  Button,
  EmptyState,
  ErrorState,
  FormError,
  Loading,
  PageHeader,
  SelectField,
  TextArea,
  TextField,
} from "../components/ui";
import { api, fieldErrors } from "../lib/api";
import { formatAgo } from "../lib/format";
import { TICKET_PRIORITY, TICKET_STATUS } from "../lib/labels";
import { useUser } from "../lib/session";
import { useNow } from "../lib/use-now";
import { onSubmit } from "../lib/submit";

export function TicketsPage() {
  const user = useUser();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const status = params.get("status") as TicketStatus | null;
  const filter = status && status in TICKET_STATUS ? status : null;

  const tickets = useQuery({
    queryKey: ["tickets", "list", filter],
    queryFn: () => api<TicketSummary[]>(`/tickets${filter ? `?status=${filter}` : ""}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Chamados"
        action={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-5" aria-hidden="true" />
            Abrir chamado
          </Button>
        }
      >
        Pedidos de ajuste nos sites, do começo ao fim da conversa.
      </PageHeader>

      <div className="mb-5 max-w-60">
        <SelectField
          label="Mostrar"
          value={filter ?? ""}
          onChange={(event) =>
            setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })
          }
        >
          <option value="">Todos os status</option>
          {Object.entries(TICKET_STATUS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>

      {tickets.error && <ErrorState error={tickets.error} onRetry={() => void tickets.refetch()} />}
      {tickets.isPending && <Loading blocks={4} className="h-20" />}
      {tickets.data?.length === 0 && (
        <EmptyState title={filter ? "Nenhum chamado com este status" : "Nenhum chamado ainda"}>
          {filter
            ? "Escolha outro status para ver o restante."
            : "Precisa trocar um texto, uma foto ou corrigir algo? Abra um chamado e acompanhe por aqui."}
        </EmptyState>
      )}
      {tickets.data && tickets.data.length > 0 && (
        <ul
          className={`divide-y divide-line rounded-lg border border-line bg-panel transition-opacity ${tickets.isPlaceholderData ? "opacity-60" : ""}`}
        >
          {tickets.data.map((ticket) => (
            <li
              key={ticket.id}
              className="relative grid gap-x-6 gap-y-1.5 px-5 py-4 transition-colors hover:bg-raised md:grid-cols-[minmax(0,1fr)_12rem_9rem] md:items-center"
            >
              <div>
                <h2 className="text-lg font-semibold">
                  <Link to={`/chamados/${ticket.id}`} className="after:absolute after:inset-0">
                    {ticket.title}
                  </Link>
                </h2>
                <p className="flex flex-wrap gap-x-4 text-soft">
                  <span>{ticket.siteName ?? "Site removido"}</span>
                  {user.role === "ADMIN" && <span>{ticket.client.name}</span>}
                  <PriorityLabel priority={ticket.priority} />
                </p>
              </div>
              <TicketStatusBadge status={ticket.status} />
              <p className="flex items-center gap-4 text-soft md:justify-end">
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquare className="size-4" aria-hidden="true" />
                  {ticket.comments}
                  <span className="sr-only">comentários</span>
                </span>
                {formatAgo(ticket.updatedAt, now)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {creating && <NewTicket onClose={() => setCreating(false)} />}
    </>
  );
}

function NewTicket({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const sites = useQuery({
    queryKey: ["sites", "24h"],
    queryFn: () => api<SiteSummary[]>("/sites?period=24h"),
  });
  const create = useMutation({
    mutationFn: (form: FormData) =>
      api<{ id: number }>("/tickets", {
        method: "POST",
        body: { ...Object.fromEntries(form), siteId: Number(form.get("siteId")) },
      }),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ["tickets"] });
      await navigate(`/chamados/${id}`);
    },
  });
  const errors = fieldErrors(create.error);

  return (
    <Dialog title="Abrir chamado" onClose={onClose}>
      {sites.isPending && <Loading blocks={2} className="h-16" />}
      {sites.error && <ErrorState error={sites.error} onRetry={() => void sites.refetch()} />}
      {sites.data?.length === 0 && <p>Ainda não há site cadastrado para abrir chamado.</p>}
      {sites.data && sites.data.length > 0 && (
        <form onSubmit={onSubmit(create.mutate)} className="grid gap-5" noValidate>
          <div className="grid gap-5 sm:grid-cols-2">
            <SelectField label="Site" name="siteId" error={errors.siteId}>
              {sites.data.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Prioridade"
              name="priority"
              defaultValue="NORMAL"
              error={errors.priority}
            >
              {Object.entries(TICKET_PRIORITY).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>
          <TextField
            label="O que precisa mudar"
            name="title"
            placeholder="Trocar o telefone do rodapé"
            maxLength={140}
            error={errors.title}
          />
          <TextArea
            label="Detalhes"
            name="description"
            placeholder="Conte onde fica e como deve ficar."
            error={errors.description}
          />
          <FormError error={create.error} />
          <div className="flex justify-end gap-3">
            <Button look="secondary" onClick={onClose}>
              Voltar
            </Button>
            <Button type="submit" busy={create.isPending}>
              Abrir chamado
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
