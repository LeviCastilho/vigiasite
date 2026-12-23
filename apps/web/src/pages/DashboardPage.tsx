import type { PeriodKey, SiteSummary } from "@vigiasite/api/contracts";
import { formatDuration } from "@vigiasite/core/format";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { PeriodPicker } from "../components/PeriodPicker";
import { RoundStrip } from "../components/RoundStrip";
import { SiteForm } from "../components/SiteForm";
import { SiteStatusBadge } from "../components/SiteStatus";
import { Button, EmptyState, ErrorState, Loading } from "../components/ui";
import { api } from "../lib/api";
import { daysUntil, formatAgo, formatMs, formatPercent, hostname } from "../lib/format";
import { PERIODS } from "../lib/labels";
import { useUser } from "../lib/session";
import { siteLook } from "../lib/site-look";
import { useNow } from "../lib/use-now";

export function DashboardPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const requested = params.get("periodo") as PeriodKey;
  const period = requested in PERIODS ? requested : "24h";
  const [creating, setCreating] = useState(false);

  const sites = useQuery({
    queryKey: ["sites", period],
    queryFn: () => api<SiteSummary[]>(`/sites?period=${period}`),
    refetchInterval: 15_000,
    placeholderData: keepPreviousData,
  });
  const isAdmin = user.role === "ADMIN";

  return (
    <>
      <title>Painel | VigiaSite</title>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
        <Headline sites={sites.data} />
        <div className="flex flex-wrap gap-3">
          <PeriodPicker
            value={period}
            onChange={(value) => setParams({ periodo: value }, { replace: true })}
          />
          {isAdmin && (
            <Button look="secondary" onClick={() => setCreating(true)}>
              <Plus className="size-5" aria-hidden="true" />
              Cadastrar site
            </Button>
          )}
        </div>
      </header>

      {sites.error && (
        <div className="mb-6">
          <ErrorState error={sites.error} onRetry={() => void sites.refetch()} />
        </div>
      )}
      {sites.isPending && <Loading blocks={3} className="h-64" />}
      {sites.data?.length === 0 && (
        <EmptyState title="Nenhum site por aqui">
          {isAdmin
            ? "Cadastre o primeiro site e a checagem começa em segundos."
            : "Assim que o seu site for cadastrado, ele aparece aqui."}
        </EmptyState>
      )}
      {sites.data && sites.data.length > 0 && (
        <ul
          className={`grid gap-5 transition-opacity md:grid-cols-2 xl:grid-cols-3 ${sites.isPlaceholderData ? "opacity-60" : ""}`}
        >
          {sites.data.map((site) => (
            <li key={site.id}>
              <SiteCard site={site} period={period} showClient={isAdmin} />
            </li>
          ))}
        </ul>
      )}
      {creating && <SiteForm onClose={() => setCreating(false)} />}
    </>
  );
}

/** A resposta que o dono do site quer primeiro, em uma frase. */
function Headline({ sites }: { sites?: SiteSummary[] }) {
  const now = useNow();
  if (!sites?.length) {
    return <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Painel</h1>;
  }

  const down = sites.filter((site) => site.status === "DOWN");
  const checks = sites.flatMap((site) => site.lastCheckedAt ?? []).sort();
  const last = checks.at(-1);
  return (
    <div aria-live="polite">
      <h1
        className={`text-4xl font-semibold tracking-tight sm:text-5xl ${down.length > 0 ? "text-down" : ""}`}
      >
        {headline(sites, down)}
      </h1>
      <p className="mt-2 text-lg text-soft">
        {sites.length === 1 ? "1 site acompanhado" : `${sites.length} sites acompanhados`}
        {last && `, última checagem ${formatAgo(last, now)}`}
      </p>
    </div>
  );
}

function headline(sites: SiteSummary[], down: SiteSummary[]): string {
  if (down.length === 1) return `${down[0]!.name} está fora do ar`;
  if (down.length > 1) return `${down.length} sites fora do ar`;
  if (sites.some((site) => site.status === "PENDING")) return "Primeira checagem a caminho";
  return sites.length === 1 ? "Seu site está no ar" : "Tudo no ar";
}

function SiteCard({
  site,
  period,
  showClient,
}: {
  site: SiteSummary;
  period: PeriodKey;
  showClient: boolean;
}) {
  const now = useNow();
  const { ring } = siteLook(site);
  const sslDays = site.sslExpiresAt ? daysUntil(site.sslExpiresAt) : null;

  return (
    <article
      className={`relative flex h-full flex-col rounded-lg border bg-panel p-5 transition-colors hover:border-soft sm:p-6 ${ring}`}
    >
      <SiteStatusBadge site={site} />
      <h2 className="mt-3 text-2xl font-semibold">
        <Link to={`/sites/${site.id}?periodo=${period}`} className="after:absolute after:inset-0">
          {site.name}
        </Link>
      </h2>
      <p className="font-mono text-sm break-all text-soft">{hostname(site.url)}</p>
      {showClient && <p className="mt-1 text-sm text-soft">{site.client.name}</p>}

      {site.downSince && (
        <p className="mt-4 rounded-md bg-raised px-3 py-2 text-down">
          Há {formatDuration((now - Date.parse(site.downSince)) / 1000)}. {site.lastError}.
        </p>
      )}
      {site.confirmingFailure && (
        <p className="mt-4 rounded-md bg-raised px-3 py-2 text-warn">
          A última checagem falhou. A próxima confirma se caiu.
        </p>
      )}
      {sslDays !== null && sslDays <= 14 && (
        <p className="mt-4 rounded-md bg-raised px-3 py-2 text-warn">
          {sslDays < 0 ? "O certificado SSL venceu" : `O certificado SSL vence em ${sslDays} dias`}
        </p>
      )}

      <dl className="mt-auto grid grid-cols-[1.25fr_1fr_1fr] items-end gap-3 pt-6 pb-5">
        <Figure
          label="Disponibilidade"
          value={formatPercent(site.availability)}
          size={site.availability === null ? "text-xl" : "text-3xl"}
        />
        <Figure label="Resposta" value={formatMs(site.averageResponseMs)} size="text-xl" />
        <Figure
          label="Checagem"
          value={site.lastCheckedAt ? formatAgo(site.lastCheckedAt, now) : "A caminho"}
          size="text-xl"
        />
      </dl>
      <RoundStrip segments={site.segments} period={period} />
    </article>
  );
}

function Figure({ label, value, size }: { label: string; value: string; size: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-soft">{label}</dt>
      <dd className={`leading-tight font-semibold ${size}`}>{value}</dd>
    </div>
  );
}
