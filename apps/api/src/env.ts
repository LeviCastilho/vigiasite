import { databaseUrlSchema, flagSchema, loadEnvFile, parseEnv } from "@vigiasite/core";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: databaseUrlSchema,
  /** Definida por algumas hospedagens. Vale mais do que API_PORT. */
  PORT: z.string().optional(),
  API_PORT: z.coerce.number().int().default(4001),
  WEB_ORIGIN: z.url("informe o endereço do painel, como http://localhost:5175"),
  JWT_SECRET: z
    .string("gere um valor aleatório")
    .min(32, "use pelo menos 32 caracteres aleatórios"),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  MIGRATE_ON_START: flagSchema,
  WORKER_IN_API: flagSchema,
  DEMO: flagSchema,
});

export type ApiEnv = z.infer<typeof envSchema>;

export function readEnv(): ApiEnv {
  loadEnvFile();
  return parseEnv(envSchema);
}
