import type { PrismaClient } from "@vigiasite/core";
import type { CookieOptions, RequestHandler, Response } from "express";
import { jwtVerify, SignJWT } from "jose";
import type { SessionUser } from "./contracts";
import { ApiError, forbidden } from "./errors";

const COOKIE = "vigiasite_session";
const DURATION_HOURS = 8;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- é assim que o Express é estendido
  namespace Express {
    interface Locals {
      user: SessionUser;
    }
  }
}

export type SessionConfig = { secret: string; secureCookie: boolean };

export function createSession(prisma: PrismaClient, config: SessionConfig) {
  const key = new TextEncoder().encode(config.secret);
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    secure: config.secureCookie,
    path: "/",
  };

  return {
    async start(res: Response, user: { id: number; sessionVersion: number }): Promise<void> {
      const token = await new SignJWT({ version: user.sessionVersion })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(String(user.id))
        .setIssuedAt()
        .setExpirationTime(`${DURATION_HOURS}h`)
        .sign(key);
      res.cookie(COOKIE, token, { ...cookieOptions, maxAge: DURATION_HOURS * 3_600_000 });
    },

    end(res: Response): void {
      res.clearCookie(COOKIE, cookieOptions);
    },

    /**
     * Exige sessão válida. O usuário é relido do banco a cada requisição, então
     * remover um acesso ou trocar a senha vale na hora.
     */
    require: (async (req, res, next) => {
      const token = (req.cookies as Record<string, string | undefined>)[COOKIE];
      const payload = token
        ? await jwtVerify(token, key, { algorithms: ["HS256"] }).then(
            (verified) => verified.payload,
            () => null,
          )
        : null;

      const user = payload
        ? await prisma.user.findUnique({
            where: { id: Number(payload.sub) },
            omit: { passwordHash: true, createdAt: true, updatedAt: true },
          })
        : null;
      if (!user || user.sessionVersion !== payload?.version) {
        throw new ApiError(401, "UNAUTHENTICATED", "Entre na sua conta para continuar.");
      }

      const { sessionVersion: _version, ...sessionUser } = user;
      res.locals.user = sessionUser;
      next();
    }) satisfies RequestHandler,
  };
}

export type Session = ReturnType<typeof createSession>;

export const requireAdmin: RequestHandler = (_req, res, next) => {
  if (res.locals.user.role !== "ADMIN") throw forbidden();
  next();
};

/**
 * Filtro que toda consulta de dado de cliente precisa usar. Administrador vê tudo;
 * cliente só enxerga o próprio clientId.
 */
export function ownedBy(user: SessionUser): { clientId?: number } {
  if (user.role === "ADMIN") return {};
  // Cliente sem vínculo não existe pela regra, mas se existir não vê nada.
  return { clientId: user.clientId ?? -1 };
}
