import { hashPassword, verifyPassword, type PrismaClient } from "@vigiasite/core";
import { accounts } from "@vigiasite/core/demo";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { audit } from "../audit";
import type { ApiErrorBody, DemoAccount, SessionUser } from "../contracts";
import { ApiError, forbidden } from "../errors";
import type { Session } from "../session";
import { email, newPassword, parse, text } from "../validation";

const loginSchema = z.object({
  email,
  password: z.string("Preencha a senha.").min(1, "Preencha a senha.").max(128),
});

const accountSchema = z.object({
  email,
  currentPassword: text("a senha atual", 1, 128),
  newPassword: newPassword.optional(),
});

/** Hash de uma senha que ninguém usa. Ver o comentário em POST /login. */
const decoyHash = hashPassword(crypto.randomUUID());

export function authRoutes(prisma: PrismaClient, session: Session): Router {
  const router = Router();

  const loginLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    // Só tentativa errada conta: quem acerta a senha nunca é bloqueado.
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: {
        code: "TOO_MANY_ATTEMPTS",
        message: "Muitas tentativas. Espere 15 minutos e tente de novo.",
      },
    } satisfies ApiErrorBody,
  });

  router.post("/auth/login", loginLimit, async (req, res) => {
    const input = parse(loginSchema, req.body);
    const user = await prisma.user.findUnique({ where: { email: input.email } });

    // Confere uma senha mesmo quando o e-mail não existe. Sem isso, a diferença no
    // tempo de resposta mostraria quais e-mails têm conta.
    const valid = await verifyPassword(user?.passwordHash ?? (await decoyHash), input.password);
    if (!user || !valid) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
    }

    await session.start(res, user);
    res.json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      clientId: user.clientId,
      isDemo: user.isDemo,
    } satisfies SessionUser);
  });

  /**
   * Contas que a tela de login oferece em um clique. Só responde alguma coisa quando há
   * uma demonstração montada no banco: em instalação só de uso real a lista é vazia.
   */
  router.get("/auth/demo-accounts", async (_req, res) => {
    const inUse = (await prisma.client.findFirst({ where: { isDemo: true } }))
      ? await prisma.user.findMany({ where: { isDemo: true }, select: { email: true } })
      : [];
    const emails = new Set(inUse.map((user) => user.email));
    res.json(
      accounts.flatMap(({ role, email, password }) =>
        emails.has(email) ? [{ role, email, password }] : [],
      ) satisfies DemoAccount[],
    );
  });

  router.post("/auth/logout", (_req, res) => {
    session.end(res);
    res.status(204).end();
  });

  router.get("/auth/me", session.require, (_req, res) => {
    res.json(res.locals.user);
  });

  router.put("/account", session.require, async (req, res) => {
    const { user } = res.locals;
    if (user.isDemo) throw forbidden("Conta de demonstração não pode trocar e-mail nem senha.");

    const input = parse(accountSchema, req.body);
    const current = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await verifyPassword(current.passwordHash, input.currentPassword))) {
      throw new ApiError(422, "INVALID_DATA", "Confira os campos destacados.", {
        currentPassword: "Senha atual incorreta.",
      });
    }
    const taken = await prisma.user.findFirst({
      where: { email: input.email, id: { not: user.id } },
    });
    if (taken) {
      throw new ApiError(409, "EMAIL_TAKEN", "Este e-mail já está em uso.", {
        email: "Este e-mail já está em uso.",
      });
    }

    const passwordHash = input.newPassword && (await hashPassword(input.newPassword));
    const updated = await prisma.$transaction(async (tx) => {
      await audit(tx, user, {
        action: "user.account_changed",
        entity: "user",
        entityId: user.id,
        details: { email: input.email !== user.email, password: Boolean(passwordHash) },
      });
      return tx.user.update({
        where: { id: user.id },
        data: {
          email: input.email,
          // Senha nova derruba as outras sessões abertas.
          ...(passwordHash && { passwordHash, sessionVersion: { increment: 1 } }),
        },
      });
    });

    await session.start(res, updated);
    res.json({ ...user, email: updated.email } satisfies SessionUser);
  });

  return router;
}
