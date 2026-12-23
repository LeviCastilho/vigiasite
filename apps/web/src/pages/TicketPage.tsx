import type { TicketDetail, TicketStatus } from "@vigiasite/api/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { PriorityLabel, TicketStatusBadge } from "../components/TicketBits";
import {
  Button,
  ErrorState,
  FormError,
  Loading,
  Panel,
  SelectField,
  TextArea,
} from "../components/ui";
import { api, fieldErrors } from "../lib/api";
import { formatDateTime } from "../lib/format";
import { TICKET_STATUS } from "../lib/labels";
import { useUser } from "../lib/session";

export function TicketPage() {
  const { id } = useParams();
  const user = useUser();
  const ticket = useQuery({
    queryKey: ["tickets", "detail", id],
    queryFn: () => api<TicketDetail>(`/tickets/${id}`),
    refetchInterval: 30_000,
  });

  if (ticket.isPending) return <Loading blocks={2} className="h-48" />;
  if (!ticket.data) {
    return <ErrorState error={ticket.error!} onRetry={() => void ticket.refetch()} />;
  }

  const data = ticket.data;
  return (
    <>
      <title>{`${data.title} | VigiaSite`}</title>
      <nav aria-label="Você está em" className="mb-4 text-soft">
        <Link to="/chamados" className="rounded underline-offset-4 hover:text-ink hover:underline">
          Chamados
        </Link>{" "}
        / <span aria-current="page">nº {data.id}</span>
      </nav>
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{data.title}</h1>
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-soft">
          <TicketStatusBadge status={data.status} />
          <PriorityLabel priority={data.priority} />
          <span>{data.siteName ?? "Site removido"}</span>
          {user.role === "ADMIN" && <span>{data.client.name}</span>}
        </p>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="grid gap-5">
          <Panel title="Pedido">
            <p className="whitespace-pre-line">{data.description}</p>
            <p className="mt-4 text-sm text-soft">
              Aberto por {data.openedBy ?? "acesso removido"} em {formatDateTime(data.createdAt)}
            </p>
          </Panel>
          <Thread ticket={data} />
        </div>
        <div className="grid gap-5">
          {data.resolution && (
            <Panel title="O que foi ajustado">
              <p>{data.resolution}</p>
            </Panel>
          )}
          {user.role === "ADMIN" && <ChangeStatus key={data.status} ticket={data} />}
          <History ticket={data} />
        </div>
      </div>
    </>
  );
}

function Thread({ ticket }: { ticket: TicketDetail }) {
  const queryClient = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const comment = useMutation({
    mutationFn: (body: FormDataEntryValue | null) =>
      api(`/tickets/${ticket.id}/comments`, { method: "POST", body: { body } }),
    onSuccess: async () => {
      form.current?.reset();
      await queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
  });

  return (
    <Panel title="Conversa">
      {ticket.thread.length === 0 ? (
        <p className="text-soft">Nenhum comentário ainda.</p>
      ) : (
        <ul className="grid gap-4">
          {ticket.thread.map((item) => (
            <li
              key={item.id}
              className={`max-w-prose rounded-lg px-4 py-3 ${item.role === "ADMIN" ? "bg-raised" : "border border-line"}`}
            >
              <p className="text-sm text-soft">
                <strong className="text-ink">{item.author}</strong>
                {item.role === "ADMIN" && " (manutenção)"}, {formatDateTime(item.createdAt)}
              </p>
              <p className="mt-1 whitespace-pre-line">{item.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form
        ref={form}
        onSubmit={(event) => {
          event.preventDefault();
          comment.mutate(new FormData(event.currentTarget).get("body"));
        }}
        className="mt-6 grid gap-3 border-t border-line pt-6"
        noValidate
      >
        <TextArea
          label="Novo comentário"
          name="body"
          rows={3}
          error={fieldErrors(comment.error).body}
        />
        {!fieldErrors(comment.error).body && <FormError error={comment.error} />}
        <Button type="submit" busy={comment.isPending} className="justify-self-start">
          Comentar
        </Button>
      </form>
    </Panel>
  );
}

function ChangeStatus({ ticket }: { ticket: TicketDetail }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<TicketStatus>(ticket.status);
  const change = useMutation({
    mutationFn: (form: FormData) =>
      api(`/tickets/${ticket.id}/status`, { method: "PUT", body: Object.fromEntries(form) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tickets"] }),
  });

  return (
    <Panel title="Mudar status">
      <form action={(form) => change.mutate(form)} className="grid gap-4" noValidate>
        <SelectField
          label="Status"
          name="status"
          value={status}
          onChange={(event) => setStatus(event.target.value as TicketStatus)}
        >
          {Object.entries(TICKET_STATUS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {status === "DONE" && ticket.status !== "DONE" && (
          <TextArea
            label="O que foi ajustado"
            name="resolution"
            rows={3}
            maxLength={500}
            hint="O cliente lê isto aqui e no relatório do mês."
            error={fieldErrors(change.error).resolution}
          />
        )}
        <FormError error={change.error} />
        <Button type="submit" busy={change.isPending} disabled={status === ticket.status}>
          Salvar status
        </Button>
      </form>
    </Panel>
  );
}

function History({ ticket }: { ticket: TicketDetail }) {
  return (
    <Panel title="Histórico">
      <ol className="grid gap-4">
        <li>
          <p className="font-semibold">Chamado aberto</p>
          <p className="text-sm text-soft">
            {ticket.openedBy ?? "Acesso removido"}, {formatDateTime(ticket.createdAt)}
          </p>
        </li>
        {ticket.history.map((entry) => (
          <li key={entry.id}>
            <p className="font-semibold">
              {TICKET_STATUS[entry.from]} para {TICKET_STATUS[entry.to].toLowerCase()}
            </p>
            <p className="text-sm text-soft">
              {entry.actor}, {formatDateTime(entry.at)}
            </p>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
