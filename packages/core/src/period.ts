import { DateTime } from "luxon";

/** O banco guarda UTC. Dia e mês de relatório seguem o fuso do cliente. */
export const TIME_ZONE = "America/Sao_Paulo";

/** Início incluído, fim excluído. */
export type Period = { start: Date; end: Date };

/** Mês no formato AAAA-MM. */
export function monthPeriod(month: string): Period {
  const start = DateTime.fromFormat(month, "yyyy-MM", { zone: TIME_ZONE });
  return { start: start.toJSDate(), end: start.plus({ months: 1 }).toJSDate() };
}

/** Dia no formato AAAA-MM-DD. */
export function dayPeriod(day: string): Period {
  const start = DateTime.fromISO(day, { zone: TIME_ZONE }).startOf("day");
  return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
}

/** Dia local, em AAAA-MM-DD, de um instante. */
export function localDay(date: Date): string {
  return DateTime.fromJSDate(date, { zone: TIME_ZONE }).toFormat("yyyy-MM-dd");
}

/** Mês local, em AAAA-MM, de um instante. */
export function localMonth(date: Date): string {
  return localDay(date).slice(0, 7);
}
