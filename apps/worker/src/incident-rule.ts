/** Uma falha isolada pode ser soluço de rede. Duas seguidas abrem incidente. */
export const FAILURES_TO_OPEN = 2;

export type SiteHealth = {
  consecutiveFailures: number;
  firstFailureAt: Date | null;
  hasOpenIncident: boolean;
};

export type HealthChange = {
  consecutiveFailures: number;
  firstFailureAt: Date | null;
  incident: "open" | "close" | "none";
};

/** Decide o que muda na saúde do site depois de uma checagem. */
export function applyCheck(
  health: SiteHealth,
  check: { ok: boolean; checkedAt: Date },
): HealthChange {
  if (check.ok) {
    return {
      consecutiveFailures: 0,
      firstFailureAt: null,
      incident: health.hasOpenIncident ? "close" : "none",
    };
  }

  const consecutiveFailures = health.consecutiveFailures + 1;
  const opens = !health.hasOpenIncident && consecutiveFailures >= FAILURES_TO_OPEN;
  return {
    consecutiveFailures,
    // A queda começou na primeira falha, não na que confirmou o problema.
    firstFailureAt: health.firstFailureAt ?? check.checkedAt,
    incident: opens ? "open" : "none",
  };
}
