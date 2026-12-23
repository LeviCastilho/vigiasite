import { createPrisma, logger } from "@vigiasite/core";
import { createApp } from "./app";
import { readEnv } from "./env";

const env = readEnv();
const prisma = createPrisma(env.DATABASE_URL);
const app = createApp({
  prisma,
  jwtSecret: env.JWT_SECRET,
  webOrigin: env.WEB_ORIGIN,
  secureCookie: env.NODE_ENV === "production",
  trustProxy: env.TRUST_PROXY,
});

const server = app.listen(env.API_PORT, () => {
  logger.info(`API no ar em http://localhost:${env.API_PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => void prisma.$disconnect());
    server.closeIdleConnections();
  });
}
