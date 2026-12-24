import { z } from "zod";
import { createPrisma, databaseUrlSchema, loadEnvFile, logger, parseEnv } from "../src";
import { seedDemo } from "./demo";

loadEnvFile();
const env = parseEnv(z.object({ DATABASE_URL: databaseUrlSchema }));
const prisma = createPrisma(env.DATABASE_URL);
try {
  await seedDemo(prisma);
  logger.info("Seed concluído. As contas de demonstração estão no README.");
} finally {
  await prisma.$disconnect();
}
