import type { ClientItem, MonthlyReport } from "@vigiasite/api/contracts";
import { formatDuration } from "@vigiasite/core/format";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import {
  Button,
  EmptyState,
  ErrorState,
  Loading,
  PageHeader,
  SelectField,
  TextField,
} from "../components/ui";
import { api } from "../lib/api";
import {
  currentMonth,
  formatDate,
  formatDateTime,
  formatMonth,
  formatMs,
  formatNumber,
  formatPercent,
  hostname,
} from "../lib/format";
import { useUser } from "../lib/session";

export function ReportsPage() {
  const user = useUser();
  const isAdmin = user.role === "ADMIN";
  const [params, setParams] = useSearchParams();
  const month = params.get("mes") ?? currentMonth();

  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api<ClientItem[]>("/clients"),
    enabled: isAdmin,
  });
  const clientId = isAdmin ? Number(params.get("cliente") ?? clients.data?.[0]?.id) : user.clientId;

  const report = useQuery({
    queryKey: ["reports", clientId, month],
    queryFn: () => api<MonthlyReport>(`/reports/${clientId}/${month}`),
    enabled: Boolean(clientId),
    placeholderData: keepPreviousData,
  });
  const error = clients.error ?? report.error;

  const update = (name: string, value: string) =>
    setParams((current) => {
      current.set(name, value);
      return current;
    });

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Relatório mensal"
          action={
            <Button onClick={() => window.print()} disabled={!report.data}>
              <Printer className="size-5" aria-hidden="true" />
              Imprimir ou salvar em PDF
            </Button>
          }
        >
          O mês do site em uma folha: o que ficou no ar, o que caiu e o que foi ajustado.
        </PageHeader>
        <div className="mb-6 grid max-w-xl gap-5 sm:grid-cols-2">
          {isAdmin && clients.data && clients.data.length > 0 && (
            <SelectField
              label="Cliente"
              value={clientId ?? undefined}
              onChange={(event) => update("cliente", event.target.value)}
            >
              {clients.data.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </SelectField>
          )}
          <TextField
            label="Mês"
            type="month"
            max={currentMonth()}
            value={month}
            onChange={(event) => event.target.value && update("mes", event.target.value)}
          />
        </div>
        {error && (
          <div className="mb-6">
            <ErrorState error={error} onRetry={() => void report.refetch()} />
          </div>
        )}
        {clients.data?.length === 0 && (
          <EmptyState title="Nenhum cliente cadastrado">
            O relatório é feito por cliente. Cadastre um para começar.
          </EmptyState>
        )}
        {report.isLoading && <Loading blocks={1} className="h-96" />}
      </div>
      {report.data && !report.error && (
        <div className={`transition-opacity ${report.isPlaceholderData ? "opacity-60" : ""}`}>
          <Sheet report={report.data} />
        </div>
      )}
    </>
  );
}

/** Folha branca de verdade: o que aparece aqui é o que sai na impressão. */
function Sheet({ report }: { report: MonthlyReport }) {
  const { totals } = report;
  return (
    <article className="mx-auto max-w-[210mm] rounded-sm bg-paper p-6 text-paper-ink shadow-2xl sm:p-12 print:max-w-none print:p-0 print:shadow-none">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-paper-ink pb-5">
        <div>
          <p className="text-paper-soft">Relatório de manutenção</p>
          <h2 className="text-3xl font-semibold first-letter:uppercase">
            {formatMonth(report.month)}
          </h2>
        </div>
        <p className="text-lg font-semibold">{report.client.name}</p>
      </header>
      {report.partial && (
        <p className="mt-4 text-paper-soft">
          O mês ainda não terminou. Números até {formatDateTime(report.generatedAt)}.
        </p>
      )}

      <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3">
        <Total label="Disponibilidade" value={formatPercent(totals.availability)} />
        <Total label="Resposta média" value={formatMs(totals.averageResponseMs)} />
        <Total label="Incidentes" value={formatNumber(totals.incidents)} />
        <Total label="Tempo fora do ar" value={formatDuration(totals.downtimeSeconds)} />
        <Total label="Chamados concluídos" value={formatNumber(report.adjustments.length)} />
        {totals.whatsappClicks !== null && (
          <Total label="Cliques no WhatsApp" value={formatNumber(totals.whatsappClicks)} />
        )}
      </dl>

      <Section title="Sites">
        {report.sites.length === 0 && <p>Nenhum site neste mês.</p>}
        {report.sites.map((site) => (
          <div key={site.id} className="break-inside-avoid border-t border-paper-line py-4">
            <h4 className="text-lg font-semibold">{site.name}</h4>
            <p className="text-paper-soft">{hostname(site.url)}</p>
            <p className="mt-1">
              Disponibilidade {formatPercent(site.availability).toLowerCase()}, resposta média{" "}
              {formatMs(site.averageResponseMs).toLowerCase()}
              {site.whatsappClicks !== null &&
                `, ${formatNumber(site.whatsappClicks)} cliques no WhatsApp`}
              .
            </p>
            {site.incidentList.length === 0 ? (
              <p>Nenhum incidente.</p>
            ) : (
              <ul className="mt-2 list-disc pl-5">
                {site.incidentList.map((incident) => (
                  <li key={incident.id}>
                    {formatDateTime(incident.startedAt)}, {formatDuration(incident.durationSeconds)}
                    {incident.endedAt ? "" : " (em aberto)"}: {incident.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </Section>

      <Section title="O que foi ajustado">
        {report.adjustments.length === 0 && <p>Nenhum chamado concluído neste mês.</p>}
        {report.adjustments.map((item) => (
          <div key={item.id} className="break-inside-avoid border-t border-paper-line py-4">
            <h4 className="font-semibold">{item.title}</h4>
            {item.resolution && <p>{item.resolution}</p>}
            <p className="text-paper-soft">
              {item.siteName ? `${item.siteName}, concluído` : "Concluído"} em{" "}
              {formatDate(item.closedAt)}
            </p>
          </div>
        ))}
      </Section>

      <footer className="mt-10 border-t border-paper-line pt-4 text-sm text-paper-soft">
        Gerado pelo VigiaSite em {formatDateTime(report.generatedAt)}. Disponibilidade é a parte das
        checagens que o site respondeu sem erro.
      </footer>
    </article>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-paper-soft">{label}</dt>
      <dd className="text-2xl font-semibold">{value}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h3 className="mb-3 text-xl font-semibold">{title}</h3>
      {children}
    </section>
  );
}
