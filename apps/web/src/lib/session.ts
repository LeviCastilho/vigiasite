import type { SessionUser } from "@vigiasite/api/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { api, RequestError } from "./api";

/** Quem está logado. Nulo significa visitante. */
export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: () =>
    api<SessionUser>("/auth/me").catch((error: unknown) => {
      if (error instanceof RequestError && error.status === 401) return null;
      throw error;
    }),
  staleTime: Infinity,
});

/** Só use dentro das páginas protegidas, onde a sessão já foi conferida. */
export function useUser(): SessionUser {
  const { data } = useQuery(sessionQuery);
  if (!data) throw new Error("useUser fora de uma página protegida");
  return data;
}
