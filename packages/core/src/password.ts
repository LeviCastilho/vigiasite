import { hash, verify } from "@node-rs/argon2";

// Argon2id (padrão da biblioteca) com os parâmetros mínimos recomendados pela OWASP.
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password);
}
