const TIME_ZONE = "America/Sao_Paulo";

const percent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const integer = new Intl.NumberFormat("pt-BR");

export const formatPercent = (value: number | null) =>
  value === null ? "Sem dados" : `${percent.format(value)}%`;

export const formatMs = (value: number | null) =>
  value === null ? "Sem dados" : `${integer.format(value)} ms`;

export const formatNumber = (value: number) => integer.format(value);

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: TIME_ZONE });
}

/** "2026-12" vira "dezembro de 2026". */
export function formatMonth(month: string): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString("pt-BR", {
    timeZone: TIME_ZONE,
    month: "long",
    year: "numeric",
  });
}

/** Mês atual em São Paulo, no formato do campo <input type="month">. */
export function currentMonth(now = new Date()): string {
  return now.toLocaleDateString("sv-SE", { timeZone: TIME_ZONE }).slice(0, 7);
}

/** "há 32 s", "há 5 min", "há 3 h", "há 2 dias", sempre na mesma linha. */
export function formatAgo(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return `há\u00a0${seconds}\u00a0s`;
  if (seconds < 3600) return `há\u00a0${Math.floor(seconds / 60)}\u00a0min`;
  if (seconds < 86_400) return `há\u00a0${Math.floor(seconds / 3600)}\u00a0h`;
  const days = Math.floor(seconds / 86_400);
  return `há\u00a0${days}\u00a0${days === 1 ? "dia" : "dias"}`;
}

export function daysUntil(iso: string, now = Date.now()): number {
  return Math.floor((Date.parse(iso) - now) / 86_400_000);
}

export const hostname = (url: string) => new URL(url).hostname.replace(/^www\./, "");
