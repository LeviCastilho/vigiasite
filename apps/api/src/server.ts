import { createPrisma, logger } from "@vigiasite/core";
import { readWorkerEnv, runWorker, summarizeOldChecks, type WorkerEnv } from "@vigiasite/worker";
import { createApp } from "./app";
import { readEnv } from "./env";
import { applyMigrations, builtWebDir, refreshDemo } from "./startup";

const HOUR = 3_600_000;

// Sem await no topo: há hospedagem que carrega este arquivo com require(), que não
// aceita isso.
function start(): void {
  const env = readEnv();
  const production = env.NODE_ENV === "production";
  const workerEnv = env.WORKER_IN_API ? readWorkerEnv() : undefined;
  const prisma = createPrisma(env.DATABASE_URL);

  let preparing: Promise<unknown> | undefined;
  /** Falha no preparo não derruba o painel: o motivo fica no log. */
  const prepare = (task: () => Promise<unknown>, failure: string) => {
    preparing = task()
      .catch((error: unknown) => logger.error(failure, { motivo: reason(error) }))
      .finally(() => (preparing = undefined));
    return preparing;
  };

  const app = createApp({
    prisma,
    jwtSecret: env.JWT_SECRET,
    webOrigin: env.WEB_ORIGIN,
    secureCookie: production,
    trustProxy: env.TRUST_PROXY,
    // Em desenvolvimento quem entrega o painel é o Vite.
    webDir: production ? builtWebDir() : undefined,
    busy: () => preparing,
  });
  const port = env.PORT ?? env.API_PORT;
  // Escuta antes de preparar o banco: há hospedagem que espera só alguns segundos por isto.
  const server = app.listen(port, (error) => {
    if (error) throw error;
    logger.info(`API no ar na porta ${port}`);
  });

  const refresh = () =>
    prepare(() => refreshDemo(env.DATABASE_URL), "Não foi possível atualizar a demonstração");
  if (env.DEMO) setInterval(refresh, HOUR).unref();
  const ready = prepare(async () => {
    if (env.MIGRATE_ON_START) await applyMigrations(prisma, env.DATABASE_URL);
    if (env.DEMO) await refreshDemo(env.DATABASE_URL);
  }, "Não foi possível preparar o banco");

  const shutdown = new AbortController();
  const startWorker = (settings: WorkerEnv) => {
    const summarize = () =>
      summarizeOldChecks(prisma, settings.RETENTION_DAYS).catch((error: unknown) =>
        logger.error("Não foi possível resumir as checagens antigas", { motivo: reason(error) }),
      );
    setInterval(summarize, HOUR).unref();
    void summarize();
    return runWorker(prisma, settings, shutdown.signal);
  };
  const worker = workerEnv && ready.then(() => startWorker(workerEnv));

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      shutdown.abort();
      server.close(() => void Promise.resolve(worker).then(() => prisma.$disconnect()));
      server.closeIdleConnections();
    });
  }
}

const reason = (error: unknown) => {
  const { stderr, message } = error as Error & { stderr?: string };
  return stderr?.trim() || message;
};

try {
  start();
} catch (error) {
  logger.error(reason(error));
  process.exit(1);
}
