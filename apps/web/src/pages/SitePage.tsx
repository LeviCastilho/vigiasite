import type { IncidentItem, PeriodKey, SiteDetail } from "@vigiasite/api/contracts";
import { formatDuration } from "@vigiasite/core/format";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ConfirmDialog } from "../components/Dialog";
import { PeriodPicker } from "../components/PeriodPicker";
import { ResponseChart } from "../components/ResponseChart";
import { RoundStrip } from "../components/RoundStrip";
import { SiteForm } from "../components/SiteForm";
import { SiteStatusBadge } from "../components/SiteStatus";
import { Button, EmptyState, ErrorState, Loading, Panel } from "../components/ui";
import { api } from "../lib/api";
import {
  daysUntil,
  formatAgo,
  formatDate,
  formatDateTime,
  formatMs,
  formatNumber,
  formatPercent,
  hostname,
} from "../lib/format";
import { PERIODS } from "../lib/labels";
import { useUser } from "../lib/session";
import { useNow } from "../lib/use-now";

export function SitePage() {
  const { id } = useParams();
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const requested = params.get("periodo") as PeriodKey;
  const period = requested in PERIODS ? requested : "24h";
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);

  const site = useQuery({
    queryKey: ["sites", "detail", id, period],
    queryFn: () => api<SiteDetail>(`/sites/${id}?period=${period}`),
    refetchInterval: 15_000,
    placeholderData: keepPreviousData,
  });

  if (site.isPending) return <Loading blocks={3} className="h-48" />;
  if (!site.data) return <ErrorState error={site.error!} onRetry={() => void site.refetch()} />;

  const data = site.data;
  const hasChecks = data.series.some((point) => point.total > 0);
  return (
    <>
      <title>{`${data.name} | VigiaSite`}</title>
      <nav aria-label="Você está em" className="mb-4 text-soft">
        <Link to="/" className="rounded underline-offset-4 hover:text-ink hover:underline">
          Painel
        </Link>{" "}
        / <span aria-current="page">{data.name}</span>
      </nav>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
        <div>
          <SiteStatusBadge site={data} className="text-lg" />
          <h1 className="mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">{data.name}</h1>
          <p className="mt-2 text-soft">
            {data.simulated ? (
              <>
                <span className="font-mono break-all text-ink">{hostname(data.url)}</span>, site
                fictício com medições simuladas a cada{" "}
              </>
            ) : (
              <>
                <a
                  href={data.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded font-mono break-all text-signal underline-offset-4 hover:underline"
                >
                  {hostname(data.url)}
                  <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                  <span className="sr-only">(abre em outra aba)</span>
                </a>
                , checado a cada{" "}
              </>
            )}
            {data.intervalMinutes === 1 ? "minuto" : `${data.intervalMinutes} minutos`}
          </p>
        </div>
        {user.role === "ADMIN" && !data.editable && (
          <p className="max-w-xs text-sm text-soft">
            Site de exemplo: ele não muda. Para testar, cadastre outro no painel com um endereço que
            exista, e a checagem dele será de verdade.
          </p>
        )}
        {data.editable && (
          <div className="flex gap-3">
            <Button look="secondary" onClick={() => setDialog("edit")}>
              <Pencil className="size-4" aria-hidden="true" />
              Editar
            </Button>
            <Button look="secondary" onClick={() => setDialog("delete")}>
              <Trash2 className="size-4" aria-hidden="true" />
              Excluir
            </Button>
          </div>
        )}
      </header>

      {site.error && (
        <div className="mb-6">
          <ErrorState error={site.error} onRetry={() => void site.refetch()} />
        </div>
      )}

      <div className="mb-5">
        <PeriodPicker
          value={period}
          onChange={(value) => setParams({ periodo: value }, { replace: true })}
        />
      </div>

      <div
        className={`grid gap-5 transition-opacity ${site.isPlaceholderData ? "opacity-60" : ""}`}
      >
        <Numbers site={data} period={period} />
        <Panel title="Tempo de resposta">
          {hasChecks ? (
            <ResponseChart series={data.series} period={period} />
          ) : (
            <EmptyState title="Nenhuma checagem neste período">
              Os números aparecem assim que a primeira checagem terminar.
            </EmptyState>
          )}
        </Panel>
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Incidents incidents={data.incidents} />
          <TrackedLink site={data} />
        </div>
      </div>

      {dialog === "edit" && <SiteForm site={data} onClose={() => setDialog(null)} />}
      {dialog === "delete" && <DeleteSite site={data} onClose={() => setDialog(null)} />}
    </>
  );
}

function Numbers({ site, period }: { site: SiteDetail; period: PeriodKey }) {
  const now = useNow();
  return (
    <Panel>
      <dl className="grid gap-x-6 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="Disponibilidade"
          value={formatPercent(site.availability)}
          note={PERIODS[period].long}
        />
        <Metric
          label="Resposta média"
          value={formatMs(site.averageResponseMs)}
          note={`na última checagem, ${formatMs(site.lastResponseMs).toLowerCase()}`}
        />
        <Metric
          label="Última checagem"
          value={site.lastCheckedAt ? formatAgo(site.lastCheckedAt, now) : "A caminho"}
          note={site.lastError ?? (site.lastStatusCode ? `status HTTP ${site.lastStatusCode}` : "")}
        />
        <Ssl expiresAt={site.sslExpiresAt} isHttps={site.url.startsWith("https:")} />
      </dl>
      <div className="mt-7">
        <RoundStrip segments={site.segments} period={period} />
      </div>
    </Panel>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-soft">{label}</dt>
      <dd className="text-3xl leading-tight font-semibold">{value}</dd>
      <dd className="mt-1 text-sm text-soft">{note}</dd>
    </div>
  );
}

function Ssl({ expiresAt, isHttps }: { expiresAt: string | null; isHttps: boolean }) {
  const label = "Certificado SSL";
  if (!isHttps) return <Metric label={label} value="Não usa" note="o endereço é http" />;
  if (!expiresAt) return <Metric label={label} value="Sem dados" note="aguardando checagem" />;

  const days = daysUntil(expiresAt);
  const date = formatDate(expiresAt);
  return days < 0 ? (
    <Metric label={label} value="Vencido" note={`venceu em ${date}`} />
  ) : (
    <Metric label={label} value={`${days} dias`} note={`vence em ${date}`} />
  );
}

function Incidents({ incidents }: { incidents: IncidentItem[] }) {
  return (
    <Panel title="Histórico de incidentes">
      {incidents.length === 0 ? (
        <EmptyState title="Nenhum incidente registrado">
          Um incidente começa depois de duas falhas seguidas e termina na primeira checagem boa.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {incidents.map((incident) => (
            <li key={incident.id} className="grid gap-1 py-4 first:pt-0 last:pb-0">
              <p className="font-semibold">{incident.error}</p>
              <p className="text-soft">
                {formatDateTime(incident.startedAt)} até{" "}
                {incident.endedAt ? formatDateTime(incident.endedAt) : "agora"}
              </p>
              <p className={incident.endedAt ? "text-soft" : "text-down"}>
                {incident.endedAt ? "Durou" : "Em aberto há"}{" "}
                {formatDuration(incident.durationSeconds)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function TrackedLink({ site }: { site: SiteDetail }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/r/${site.slug}`;

  if (!site.whatsappNumber) {
    return (
      <Panel title="Cliques no WhatsApp">
        <p className="text-soft">
          Com o WhatsApp do site cadastrado, o painel gera um link que conta quantas pessoas
          clicaram no botão. Nenhum dado do visitante é guardado.
        </p>
      </Panel>
    );
  }
  return (
    <Panel title="Cliques no WhatsApp">
      <p className="text-3xl leading-tight font-semibold">
        {formatNumber(site.whatsappClicksThisMonth)}
      </p>
      <p className="text-soft">neste mês</p>
      <p className="mt-5 mb-2">Use este link no botão de WhatsApp do site:</p>
      <p className="rounded-md bg-night px-3 py-2 font-mono text-sm break-all">{link}</p>
      <Button
        look="secondary"
        className="mt-3"
        onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}
      >
        {copied ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
        <span role="status">{copied ? "Link copiado" : "Copiar link"}</span>
      </Button>
    </Panel>
  );
}

function DeleteSite({ site, onClose }: { site: SiteDetail; onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => api(`/sites/${site.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await navigate("/");
      queryClient.removeQueries({ queryKey: ["sites", "detail"] });
      await queryClient.invalidateQueries({ queryKey: ["sites"] });
    },
  });
  return (
    <ConfirmDialog
      title={`Excluir ${site.name}?`}
      confirmLabel="Excluir site"
      onConfirm={() => remove.mutate()}
      onClose={onClose}
      busy={remove.isPending}
      error={remove.error}
    >
      As checagens, os incidentes e os cliques deste site serão apagados. Os chamados continuam no
      histórico do cliente. Não dá para desfazer.
    </ConfirmDialog>
  );
}
