import { setTimeout as sleep } from "node:timers/promises";
import { logger, type PrismaClient } from "@vigiasite/core";
import { simulateCheck } from "@vigiasite/core/demo";
import { createChannels, sendPendingAlerts, type AlertChannel } from "./alerts";
import type { WorkerEnv } from "./env";
import { checkSite } from "./http-check";
import { claimDueSites, recordCheck, type ClaimedSite } from "./monitor";

/** De quanto em quanto tempo o worker olha a fila. */
const TICK_MS = 5_000;
/** Checagens simultâneas por rodada. */
const BATCH_SIZE = 10;

/** Checa os sites que estão na hora, até o sinal de parada. */
export async function runWorker(
  prisma: PrismaClient,
  env: WorkerEnv,
  signal: AbortSignal,
): Promise<void> {
  const channels = createChannels(env);
  logger.info("Worker no ar", {
    alertas: channels.length > 0 ? channels.map((channel) => channel.name) : "só no log",
  });

  while (!signal.aborted) {
    try {
      const sites = await claimDueSites(prisma, BATCH_SIZE);
      await Promise.all(sites.map((site) => runCheck(prisma, site, channels).catch(logFailure)));
    } catch (error) {
      logFailure(error);
    }
    await sleep(TICK_MS, undefined, { signal }).catch(() => {});
  }
  logger.info("Worker encerrado");
}

async function runCheck(db: PrismaClient, site: ClaimedSite, alertChannels: AlertChannel[]) {
  const checkedAt = new Date();
  const result = simulateCheck(site.url, checkedAt) ?? (await checkSite(site.url));
  const recorded = await recordCheck(db, site, result, checkedAt);
  if (!recorded) {
    logger.warn(`Resultado descartado: a reserva de ${site.name} venceu`);
    return;
  }

  logger.info(`${site.name}: ${result.ok ? "no ar" : result.error}`, {
    status: result.statusCode,
    ms: result.responseMs,
  });
  await sendPendingAlerts(db, site.id, alertChannels);
}

/** Banco fora do ar, por exemplo. O worker continua vivo e tenta na próxima rodada. */
function logFailure(error: unknown): void {
  logger.error("Falha na rodada", { motivo: (error as Error).message });
}
