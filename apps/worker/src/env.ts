import { databaseUrlSchema, loadEnvFile, parseEnv } from "@vigiasite/core";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: databaseUrlSchema,
  RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  ALERT_EMAIL_FROM: z.string().optional(),
  ALERT_EMAIL_TO: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),
});

export type WorkerEnv = z.infer<typeof envSchema>;

export function readEnv(): WorkerEnv {
  loadEnvFile();
  return parseEnv(envSchema);
}
