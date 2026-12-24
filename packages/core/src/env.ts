import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Carrega o .env da raiz do monorepo. Variáveis já definidas no ambiente têm
 * prioridade, então em produção o arquivo nem precisa existir.
 */
export function loadEnvFile(): void {
  let dir = process.cwd();
  for (let level = 0; level < 3; level++) {
    const file = path.join(dir, ".env");
    if (existsSync(file)) {
      process.loadEnvFile(file);
      return;
    }
    dir = path.dirname(dir);
  }
}

/** Lê e valida variáveis de ambiente, com uma mensagem que diz o que corrigir. */
export function parseEnv<T extends z.ZodType>(schema: T): z.infer<T> {
  // Variável vazia no .env vale como não preenchida.
  const values = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value));
  const result = schema.safeParse(values);
  if (result.success) return result.data;

  const problems = result.error.issues.map(
    (issue) => `- ${issue.path.join(".")}: ${issue.message}`,
  );
  throw new Error(`Variáveis de ambiente inválidas (veja o .env.example):\n${problems.join("\n")}`);
}

/** Só "true" liga. Assim "false" e "0" não ligam por engano. */
export const flagSchema = z
  .string()
  .optional()
  .transform((value) => value === "true");

export const databaseUrlSchema = z
  .string("defina a conexão com o MySQL")
  .startsWith("mysql://", "use o formato mysql://usuario:senha@host:porta/banco");
