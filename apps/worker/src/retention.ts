import { dayPeriod, localDay, type PrismaClient } from "@vigiasite/core";

/**
 * Troca checagens antigas por um resumo por dia e por site. Assim o banco não cresce
 * para sempre e o relatório de meses passados continua completo.
 *
 * Trabalha com dias inteiros, um por transação: se parar no meio, basta rodar de novo.
 */
export async function summarizeOldChecks(
  prisma: PrismaClient,
  retentionDays: number,
  now = new Date(),
): Promise<{ days: number; checks: number }> {
  const oldestKeptDay = localDay(new Date(now.getTime() - retentionDays * 86_400_000));
  const limit = dayPeriod(oldestKeptDay).start;
  const done = { days: 0, checks: 0 };

  for (;;) {
    const oldest = await prisma.check.findFirst({
      where: { checkedAt: { lt: limit } },
      orderBy: { checkedAt: "asc" },
      select: { checkedAt: true },
    });
    if (!oldest) return done;

    const day = localDay(oldest.checkedAt);
    const { start, end } = dayPeriod(day);

    done.checks += await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          INSERT INTO daily_summaries
            (site_id, day, total_checks, ok_checks, response_ms_sum, response_count)
          SELECT * FROM (
            SELECT
              site_id,
              ${day} AS day,
              COUNT(*) AS total,
              SUM(ok) AS ok_total,
              COALESCE(SUM(IF(ok, response_ms, 0)), 0) AS ms_sum,
              SUM(ok AND response_ms IS NOT NULL) AS ms_count
            FROM checks
            WHERE checked_at >= ${start} AND checked_at < ${end}
            GROUP BY site_id
          ) AS old
          ON DUPLICATE KEY UPDATE
            total_checks = total_checks + old.total,
            ok_checks = ok_checks + old.ok_total,
            response_ms_sum = response_ms_sum + old.ms_sum,
            response_count = response_count + old.ms_count`;
        return tx.$executeRaw`
          DELETE FROM checks WHERE checked_at >= ${start} AND checked_at < ${end}`;
      },
      { timeout: 60_000 },
    );
    done.days++;
  }
}
