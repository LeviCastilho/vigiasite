import type { Request } from "express";
import { z } from "zod";
import { ApiError, notFound } from "./errors";

z.config(z.locales.pt());

/** Valida a entrada ou responde 422 com a mensagem de cada campo. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data ?? {});
  if (result.success) return result.data;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) fields[issue.path.join(".")] ??= issue.message;
  throw new ApiError(422, "INVALID_DATA", "Confira os campos destacados.", fields);
}

/** Lê o :id da rota. Valor que não é número nunca corresponde a um registro. */
export function readId(req: Request, what: string): number {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw notFound(what);
  return id;
}

export const text = (label: string, min: number, max: number) =>
  z
    .string(`Preencha ${label}.`)
    .trim()
    .min(min, min === 1 ? `Preencha ${label}.` : `Use pelo menos ${min} caracteres.`)
    .max(max, `Use no máximo ${max} caracteres.`);

export const email = z
  .string("Preencha o e-mail.")
  .trim()
  .toLowerCase()
  .max(190, "E-mail longo demais.")
  .pipe(z.email("Informe um e-mail válido."));

export const newPassword = z
  .string("Preencha a senha.")
  .min(10, "Use pelo menos 10 caracteres.")
  .max(128, "Use no máximo 128 caracteres.");
