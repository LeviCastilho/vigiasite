import { logger, UnsafeUrlError } from "@vigiasite/core";
import type { ErrorRequestHandler, RequestHandler } from "express";
import type { ApiErrorBody } from "./contracts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

/**
 * Também é a resposta para dado de outro cliente. Dizer "sem permissão" já
 * confirmaria que aquele registro existe.
 */
export function notFound(what: string): ApiError {
  return new ApiError(404, "NOT_FOUND", `${what} não encontrado.`);
}

export function forbidden(message = "Você não tem permissão para fazer isso."): ApiError {
  return new ApiError(403, "FORBIDDEN", message);
}

export const unknownRoute: RequestHandler = () => {
  throw new ApiError(404, "NOT_FOUND", "Endereço não encontrado.");
};

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const { status, code, message, fields } = toApiError(error);
  if (status >= 500) {
    logger.error(`${req.method} ${req.path} falhou`, { motivo: (error as Error).message });
  }
  res.status(status).json({ error: { code, message, fields } } satisfies ApiErrorBody);
};

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof UnsafeUrlError) {
    return new ApiError(422, "UNSAFE_URL", error.message, { url: error.message });
  }
  // Corpo que não é JSON ou passa do limite de tamanho, recusado pelo Express.
  const status = (error as { status?: number }).status;
  if (status === 400 || status === 413) {
    return new ApiError(status, "BAD_REQUEST", "Não foi possível ler os dados enviados.");
  }
  return new ApiError(
    500,
    "INTERNAL",
    "Algo deu errado do nosso lado. Tente de novo em instantes.",
  );
}
