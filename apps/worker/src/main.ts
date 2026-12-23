import { setTimeout as sleep } from "node:timers/promises";
import { createPrisma, logger, type PrismaClient } from "@vigiasite/core";
import { createChannels, sendPendingAlerts, type AlertChannel } from "./alerts";
import { readEnv } from "./env";
import { checkSite } from "./http-check";
import { claimDueSites, recordCheck, type ClaimedSite } from "./monitor";

/** De quanto em quanto tempo o worker olha a fila. */
const TICK_MS = 5_000;
/** Checagens simultâneas por rodada. */
const BATCH_SIZE = 10;

const env = readEnv();
const prisma = createPrisma(env.DATABASE_URL);
const channels = createChannels(env);
const shutdown = new AbortController();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => shutdown.abort());
}

logger.info("Worker no ar", {
  alertas: channels.length > 0 ? channels.map((channel) => channel.name) : "só no log",
});

while (!shutdown.signal.aborted) {
  try {
    const sites = await claimDueSites(prisma, BATCH_SIZE);
    await Promise.all(sites.map((site) => runCheck(prisma, site, channels).catch(logFailure)));
  } catch (error) {
    logFailure(error);
  }
  await sleep(TICK_MS, undefined, { signal: shutdown.signal }).catch(() => {});
}

await prisma.$disconnect();
logger.info("Worker encerrado");

async function runCheck(db: PrismaClient, site: ClaimedSite, alertChannels: AlertChannel[]) {
  const checkedAt = new Date();
  const result = await checkSite(site.url);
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
