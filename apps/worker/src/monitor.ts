import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@vigiasite/core";
import type { CheckResult } from "./http-check";
import { applyCheck } from "./incident-rule";

/**
 * Prazo da reserva. Precisa ser bem maior que o tempo máximo de uma checagem: se o
 * worker cair no meio, o site volta para a fila sozinho quando o prazo vence.
 */
const LOCK_MS = 60_000;

export type ClaimedSite = {
  id: number;
  name: string;
  url: string;
  intervalMinutes: number;
  lockToken: string;
};

/**
 * Reserva os sites que estão na hora de checar. O SKIP LOCKED faz dois workers
 * pegarem sites diferentes em vez de disputarem o mesmo.
 */
export async function claimDueSites(
  prisma: PrismaClient,
  limit: number,
  now = new Date(),
): Promise<ClaimedSite[]> {
  return prisma.$transaction(async (tx) => {
    const due = await tx.$queryRaw<{ id: number }[]>`
      SELECT id
      FROM sites
      WHERE next_check_at <= ${now}
        AND (locked_until IS NULL OR locked_until <= ${now})
      ORDER BY next_check_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED`;
    if (due.length === 0) return [];

    const lockToken = randomUUID();
    const ids = due.map((site) => site.id);
    await tx.site.updateMany({
      where: { id: { in: ids } },
      data: { lockToken, lockedUntil: new Date(now.getTime() + LOCK_MS) },
    });
    const sites = await tx.site.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, url: true, intervalMinutes: true },
    });
    return sites.map((site) => ({ ...site, lockToken }));
  });
}

/**
 * Grava a checagem, atualiza o retrato do site, abre ou fecha incidente e libera a
 * reserva, tudo na mesma transação. Devolve false se a reserva já não era nossa:
 * nesse caso outro worker assumiu o site e este resultado é descartado.
 */
export async function recordCheck(
  prisma: PrismaClient,
  site: ClaimedSite,
  result: CheckResult,
  checkedAt: Date,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const owned = await tx.$queryRaw<unknown[]>`
      SELECT id FROM sites WHERE id = ${site.id} AND lock_token = ${site.lockToken} FOR UPDATE`;
    if (owned.length === 0) return false;

    const current = await tx.site.findUniqueOrThrow({
      where: { id: site.id },
      select: {
        status: true,
        consecutiveFailures: true,
        firstFailureAt: true,
        sslExpiresAt: true,
        incidents: { where: { endedAt: null }, select: { id: true, startedAt: true } },
      },
    });
    const openIncident = current.incidents[0];
    const change = applyCheck(
      {
        consecutiveFailures: current.consecutiveFailures,
        firstFailureAt: current.firstFailureAt,
        hasOpenIncident: Boolean(openIncident),
      },
      { ok: result.ok, checkedAt },
    );

    await tx.check.create({
      data: {
        siteId: site.id,
        checkedAt,
        ok: result.ok,
        statusCode: result.statusCode,
        responseMs: result.responseMs,
        error: result.error,
      },
    });

    if (change.incident === "open") {
      await tx.incident.create({
        data: { siteId: site.id, startedAt: change.firstFailureAt!, error: result.error! },
      });
    }
    if (change.incident === "close") {
      const durationMs = checkedAt.getTime() - openIncident!.startedAt.getTime();
      await tx.incident.update({
        where: { id: openIncident!.id },
        data: {
          endedAt: checkedAt,
          durationSeconds: Math.round(durationMs / 1000),
          openSlot: null,
        },
      });
    }

    const isDown = change.incident === "open" || (!result.ok && Boolean(openIncident));
    await tx.site.update({
      where: { id: site.id },
      data: {
        // Na primeira falha o status não muda: ainda falta confirmar.
        status: result.ok ? "UP" : isDown ? "DOWN" : current.status,
        consecutiveFailures: change.consecutiveFailures,
        firstFailureAt: change.firstFailureAt,
        lastCheckedAt: checkedAt,
        lastStatusCode: result.statusCode,
        lastResponseMs: result.responseMs,
        lastError: result.error,
        // Queda não apaga o vencimento que já conhecíamos.
        sslExpiresAt: result.statusCode ? result.sslExpiresAt : current.sslExpiresAt,
        nextCheckAt: new Date(checkedAt.getTime() + site.intervalMinutes * 60_000),
        lockToken: null,
        lockedUntil: null,
      },
    });
    return true;
  });
}
