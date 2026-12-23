import {
  addTotals,
  dayPeriod,
  emptyTotals,
  localDay,
  Prisma,
  type CheckTotals,
  type Period,
  type PrismaClient,
} from "@vigiasite/core";
import type { PeriodKey } from "./contracts";

const HOUR = 3600;

/** Cada período vira poucas fatias no cartão e uma linha mais detalhada no gráfico. */
export const RESOLUTION: Record<PeriodKey, { segment: Slicing; chart: Slicing }> = {
  "24h": { segment: { count: 24, seconds: HOUR }, chart: { count: 96, seconds: HOUR / 4 } },
  "7d": { segment: { count: 28, seconds: 6 * HOUR }, chart: { count: 84, seconds: 2 * HOUR } },
  "30d": { segment: { count: 30, seconds: 24 * HOUR }, chart: { count: 120, seconds: 6 * HOUR } },
};

export type Slicing = { count: number; seconds: number };
export type Slice = CheckTotals & { start: Date };

type TotalsRow = {
  siteId: number;
  total: bigint;
  ok: Prisma.Decimal;
  responseMsSum: Prisma.Decimal | null;
  responseCount: Prisma.Decimal;
};

const TOTALS = Prisma.sql`
  COUNT(*) AS total,
  SUM(ok) AS ok,
  SUM(IF(ok, response_ms, 0)) AS responseMsSum,
  SUM(ok AND response_ms IS NOT NULL) AS responseCount`;

function toTotals(row: TotalsRow): CheckTotals {
  return {
    total: Number(row.total),
    ok: Number(row.ok),
    responseMsSum: Number(row.responseMsSum ?? 0),
    responseCount: Number(row.responseCount),
  };
}

/**
 * Agrupa as checagens de cada site em fatias de tamanho igual, da mais antiga para a
 * mais nova. Fatia sem checagem vem zerada, para o gráfico mostrar o buraco.
 */
export async function slicesBySite(
  prisma: PrismaClient,
  siteIds: number[],
  { count, seconds }: Slicing,
  now = new Date(),
): Promise<Map<number, Slice[]>> {
  const end = endOfSlice(now, seconds);
  const start = new Date(end.getTime() - count * seconds * 1000);

  const rows =
    siteIds.length === 0
      ? []
      : await prisma.$queryRaw<(TotalsRow & { slice: bigint })[]>`
          SELECT
            site_id AS siteId,
            FLOOR(TIMESTAMPDIFF(SECOND, ${start}, checked_at) / ${seconds}) AS slice,
            ${TOTALS}
          FROM checks
          WHERE site_id IN (${Prisma.join(siteIds)})
            AND checked_at >= ${start} AND checked_at < ${end}
          GROUP BY site_id, slice`;

  return new Map(
    siteIds.map((siteId) => {
      const slices: Slice[] = Array.from({ length: count }, (_, index) => ({
        ...emptyTotals,
        start: new Date(start.getTime() + index * seconds * 1000),
      }));
      for (const row of rows) {
        if (row.siteId === siteId) Object.assign(slices[Number(row.slice)]!, toTotals(row));
      }
      return [siteId, slices];
    }),
  );
}

/** Fim da fatia atual. As fatias contam a partir da meia-noite de São Paulo. */
function endOfSlice(now: Date, seconds: number): Date {
  const midnight = dayPeriod(localDay(now)).start.getTime();
  const size = seconds * 1000;
  return new Date(midnight + (Math.floor((now.getTime() - midnight) / size) + 1) * size);
}

export function sumSlices(slices: Slice[]): CheckTotals {
  return slices.reduce<CheckTotals>(addTotals, emptyTotals);
}

/** Totais de um período de dias inteiros, somando o dado bruto e o que já virou resumo. */
export async function totalsBySite(
  prisma: PrismaClient,
  siteIds: number[],
  period: Period,
): Promise<Map<number, CheckTotals>> {
  const totals = new Map(siteIds.map((siteId) => [siteId, emptyTotals]));
  if (siteIds.length === 0) return totals;
  const add = (row: TotalsRow) =>
    totals.set(row.siteId, addTotals(totals.get(row.siteId)!, toTotals(row)));

  const raw = await prisma.$queryRaw<TotalsRow[]>`
    SELECT site_id AS siteId, ${TOTALS}
    FROM checks
    WHERE site_id IN (${Prisma.join(siteIds)})
      AND checked_at >= ${period.start} AND checked_at < ${period.end}
    GROUP BY site_id`;
  raw.forEach(add);

  const summarized = await prisma.$queryRaw<TotalsRow[]>`
    SELECT
      site_id AS siteId,
      SUM(total_checks) AS total,
      SUM(ok_checks) AS ok,
      SUM(response_ms_sum) AS responseMsSum,
      SUM(response_count) AS responseCount
    FROM daily_summaries
    WHERE site_id IN (${Prisma.join(siteIds)})
      AND day >= ${localDay(period.start)} AND day < ${localDay(period.end)}
    GROUP BY site_id`;
  summarized.forEach(add);

  return totals;
}
