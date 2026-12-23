import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { databaseUrlSchema, loadEnvFile, parseEnv } from "./env";

/**
 * Cria ou atualiza um banco separado para os testes e devolve a URL dele. O nome
 * é sempre trocado, então os testes nunca encostam no banco de desenvolvimento.
 */
export function prepareTestDatabase(suffix: string): string {
  loadEnvFile();
  const env = parseEnv(z.object({ DATABASE_URL: databaseUrlSchema }));
  const url = new URL(env.DATABASE_URL);
  url.pathname = `/vigiasite_test_${suffix}`;

  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  try {
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: { ...process.env, DATABASE_URL: url.href },
      stdio: "pipe",
    });
  } catch (error) {
    const output = String((error as { stderr?: Buffer }).stderr ?? error);
    throw new Error(`O banco de testes não ficou pronto. O MySQL está no ar?\n${output}`, {
      cause: error,
    });
  }
  return url.href;
}
