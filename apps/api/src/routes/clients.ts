import { hashPassword, type PrismaClient } from "@vigiasite/core";
import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit";
import type { ClientItem } from "../contracts";
import { ApiError, forbidden, notFound } from "../errors";
import { visibleClients } from "../session";
import { email, newPassword, parse, readId, text } from "../validation";

const clientSchema = z.object({ name: text("o nome", 2, 120) });
const userSchema = z.object({ name: text("o nome", 2, 120), email, password: newPassword });

/** Clientes e os acessos deles. Todas as rotas são só do administrador. */
export function clientRoutes(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const clients = await prisma.client.findMany({
      where: visibleClients(res.locals.user),
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        sites: { select: { id: true, name: true }, orderBy: { name: "asc" } },
        users: {
          select: { id: true, name: true, email: true, isDemo: true },
          orderBy: { name: "asc" },
        },
        _count: { select: { tickets: { where: { status: { not: "DONE" } } } } },
      },
    });
    res.json(
      clients.map(({ _count, ...client }) => ({
        ...client,
        openTickets: _count.tickets,
      })) satisfies ClientItem[],
    );
  });

  router.post("/", async (req, res) => {
    const { name } = parse(clientSchema, req.body);
    const { isDemo } = res.locals.user;
    await assertNameIsFree(prisma, { name, isDemo });
    const client = await prisma.$transaction(async (tx) => {
      const created = await tx.client.create({ data: { name, isDemo } });
      await audit(tx, res.locals.user, {
        action: "client.created",
        entity: "client",
        entityId: created.id,
        details: { name },
      });
      return created;
    });
    res.status(201).json({ id: client.id, name: client.name });
  });

  router.put("/:id", async (req, res) => {
    const id = readId(req, "Cliente");
    const { name } = parse(clientSchema, req.body);
    const client = await prisma.client.findFirst({
      where: { AND: [{ id }, visibleClients(res.locals.user)] },
    });
    if (!client) throw notFound("Cliente");
    await assertNameIsFree(prisma, { name, isDemo: client.isDemo }, id);

    await prisma.$transaction(async (tx) => {
      await tx.client.update({ where: { id }, data: { name } });
      await audit(tx, res.locals.user, {
        action: "client.renamed",
        entity: "client",
        entityId: id,
        details: { from: client.name, to: name },
      });
    });
    res.json({ id, name });
  });

  router.delete("/:id", async (req, res) => {
    const id = readId(req, "Cliente");
    const client = await prisma.client.findFirst({
      where: { AND: [{ id }, visibleClients(res.locals.user)] },
      include: {
        _count: { select: { sites: true, tickets: true, users: { where: { isDemo: true } } } },
      },
    });
    if (!client) throw notFound("Cliente");
    if (client._count.users > 0) throw demoAccountError();
    if (client._count.sites > 0 || client._count.tickets > 0) {
      throw new ApiError(
        409,
        "CLIENT_IN_USE",
        "Este cliente tem sites ou chamados. Apagar o cliente apagaria o histórico deles.",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.client.delete({ where: { id } });
      await audit(tx, res.locals.user, {
        action: "client.deleted",
        entity: "client",
        entityId: id,
        details: { name: client.name },
      });
    });
    res.status(204).end();
  });

  router.post("/:id/users", async (req, res) => {
    const clientId = readId(req, "Cliente");
    const input = parse(userSchema, req.body);
    const client = await prisma.client.findFirst({
      where: { AND: [{ id: clientId }, visibleClients(res.locals.user)] },
    });
    if (!client) throw notFound("Cliente");
    if (await prisma.user.findUnique({ where: { email: input.email } })) {
      throw new ApiError(409, "EMAIL_TAKEN", "Este e-mail já está em uso.", {
        email: "Este e-mail já está em uso.",
      });
    }

    const passwordHash = await hashPassword(input.password);
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { name: input.name, email: input.email, passwordHash, role: "CLIENT", clientId },
      });
      await audit(tx, res.locals.user, {
        action: "user.created",
        entity: "user",
        entityId: created.id,
        details: { clientId },
      });
      return created;
    });
    res.status(201).json({ id: user.id, name: user.name, email: user.email, isDemo: false });
  });

  router.delete("/:id/users/:userId", async (req, res) => {
    const clientId = readId(req, "Cliente");
    const user = await prisma.user.findFirst({
      where: {
        id: Number(req.params.userId) || 0,
        clientId,
        client: visibleClients(res.locals.user),
      },
    });
    if (!user) throw notFound("Acesso");
    if (user.isDemo) throw demoAccountError();

    await prisma.$transaction(async (tx) => {
      await tx.user.delete({ where: { id: user.id } });
      await audit(tx, res.locals.user, {
        action: "user.deleted",
        entity: "user",
        entityId: user.id,
        details: { clientId },
      });
    });
    res.status(204).end();
  });

  return router;
}

async function assertNameIsFree(
  prisma: PrismaClient,
  client: { name: string; isDemo: boolean },
  exceptId = 0,
) {
  const taken = await prisma.client.findFirst({ where: { ...client, id: { not: exceptId } } });
  if (taken) {
    throw new ApiError(409, "NAME_TAKEN", "Já existe um cliente com este nome.", {
      name: "Já existe um cliente com este nome.",
    });
  }
}

function demoAccountError(): ApiError {
  return forbidden("As contas de demonstração não podem ser removidas.");
}
