import { createPrisma } from "@vigiasite/core";
import { readEnv } from "./env";
import { runWorker } from "./loop";

const env = readEnv();
const prisma = createPrisma(env.DATABASE_URL);
const shutdown = new AbortController();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => shutdown.abort());
}

await runWorker(prisma, env, shutdown.signal);
await prisma.$disconnect();
