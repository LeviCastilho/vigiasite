import { createPrisma, logger } from "@vigiasite/core";
import { readEnv } from "./env";
import { summarizeOldChecks } from "./retention";

const env = readEnv();
const prisma = createPrisma(env.DATABASE_URL);

try {
  const { days, checks } = await summarizeOldChecks(prisma, env.RETENTION_DAYS);
  logger.info(`Retenção concluída: ${checks} checagens de ${days} dia(s) viraram resumo.`, {
    prazoEmDias: env.RETENTION_DAYS,
  });
} finally {
  await prisma.$disconnect();
}
