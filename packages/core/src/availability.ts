import type { Period } from "./period";

export type CheckTotals = {
  total: number;
  ok: number;
  responseMsSum: number;
  responseCount: number;
};

export function addTotals(a: CheckTotals, b: CheckTotals): CheckTotals {
  return {
    total: a.total + b.total,
    ok: a.ok + b.ok,
    responseMsSum: a.responseMsSum + b.responseMsSum,
    responseCount: a.responseCount + b.responseCount,
  };
}

export const emptyTotals: CheckTotals = { total: 0, ok: 0, responseMsSum: 0, responseCount: 0 };

/**
 * Disponibilidade é a parte das checagens que deu certo, em porcentagem com duas
 * casas. Arredonda para baixo: com uma falha sequer, nunca aparece 100%. Sem
 * checagem no período não existe número, então devolve null.
 */
export function availabilityPercent({ total, ok }: Pick<CheckTotals, "total" | "ok">) {
  if (total === 0) return null;
  return Math.floor((ok * 10_000) / total) / 100;
}

/** Média de resposta das checagens que deram certo. */
export function averageResponseMs({ responseMsSum, responseCount }: CheckTotals) {
  if (responseCount === 0) return null;
  return Math.round(responseMsSum / responseCount);
}

/** Quantos segundos do incidente caem dentro do período. */
export function overlapSeconds(
  incident: { startedAt: Date; endedAt: Date | null },
  period: Period,
  now: Date,
): number {
  const start = Math.max(incident.startedAt.getTime(), period.start.getTime());
  const end = Math.min((incident.endedAt ?? now).getTime(), period.end.getTime());
  return Math.max(0, Math.round((end - start) / 1000));
}
