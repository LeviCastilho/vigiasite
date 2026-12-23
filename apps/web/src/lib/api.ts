import type { ApiErrorBody } from "@vigiasite/api/contracts";

/** Vazio quando painel e API estão no mesmo endereço, que é o caso padrão. */
const BASE_URL: string = import.meta.env.VITE_API_URL ?? "";

/** Erro com mensagem pronta para a tela. Status 0 é falta de conexão. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type Options = { method?: "POST" | "PUT" | "DELETE"; body?: unknown };

export async function api<T = void>(path: string, options: Options = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      headers: options.body === undefined ? {} : { "content-type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new RequestError(0, "Sem conexão com o servidor. Confira sua internet e tente de novo.");
  }

  const body: unknown = await response.json().catch(() => undefined);
  if (response.ok) return body as T;

  const error = (body as ApiErrorBody | undefined)?.error;
  throw new RequestError(
    response.status,
    error?.message ?? "O servidor não respondeu como esperado. Tente de novo em instantes.",
    error?.fields,
  );
}

/** Erros por campo de um formulário, a partir do erro da mutação. */
export function fieldErrors(error: Error | null): Record<string, string> {
  return error instanceof RequestError ? error.fields : {};
}
