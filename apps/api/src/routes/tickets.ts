import type { Prisma, PrismaClient } from "@vigiasite/core";
import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit";
import type { TicketDetail, TicketStatus, TicketSummary } from "../contracts";
import { ApiError, notFound } from "../errors";
import { ownedBy, requireAdmin } from "../session";
import { parse, readId, text } from "../validation";

const status = z.enum(["OPEN", "IN_PROGRESS", "WAITING_CLIENT", "DONE"], "Escolha o status.");

const listSchema = z.object({ status: status.optional() });

const createSchema = z.object({
  siteId: z.number("Escolha o site.").int().positive("Escolha o site."),
  title: text("o título", 5, 140),
  description: text("a descrição", 10, 4000),
  priority: z.enum(["LOW", "NORMAL", "HIGH"], "Escolha a prioridade."),
});

const commentSchema = z.object({ body: text("o comentário", 1, 4000) });

const statusSchema = z.object({
  status,
  resolution: z.string().trim().max(500, "Use no máximo 500 caracteres.").optional(),
});

const summaryInclude = {
  client: { select: { id: true, name: true } },
  site: { select: { name: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.TicketInclude;

type TicketRow = Prisma.TicketGetPayload<{ include: typeof summaryInclude }>;

export function ticketRoutes(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const filter = parse(listSchema, req.query);
    const tickets = await prisma.ticket.findMany({
      where: { ...filter, ...ownedBy(res.locals.user) },
      include: summaryInclude,
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    res.json(tickets.map(toSummary) satisfies TicketSummary[]);
  });

  router.post("/", async (req, res) => {
    const { user } = res.locals;
    const input = parse(createSchema, req.body);
    // O cliente do chamado vem do site, nunca do que a tela mandar.
    const site = await prisma.site.findFirst({ where: { id: input.siteId, ...ownedBy(user) } });
    if (!site) {
      throw new ApiError(422, "INVALID_DATA", "Confira os campos destacados.", {
        siteId: "Escolha o site.",
      });
    }

    const ticket = await prisma.$transaction(async (tx) => {
      const created = await tx.ticket.create({
        data: { ...input, clientId: site.clientId, openedById: user.id },
      });
      await audit(tx, user, {
        action: "ticket.created",
        entity: "ticket",
        entityId: created.id,
      });
      return created;
    });
    res.status(201).json({ id: ticket.id });
  });

  router.get("/:id", async (req, res) => {
    const id = readId(req, "Chamado");
    const ticket = await prisma.ticket.findFirst({
      where: { id, ...ownedBy(res.locals.user) },
      include: {
        ...summaryInclude,
        openedBy: { select: { name: true } },
        comments: {
          include: { author: { select: { name: true, role: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!ticket) throw notFound("Chamado");

    const history = await prisma.auditLog.findMany({
      where: { entity: "ticket", entityId: id, action: "ticket.status_changed" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    res.json({
      ...toSummary(ticket),
      description: ticket.description,
      openedBy: ticket.openedBy?.name ?? null,
      resolution: ticket.resolution,
      closedAt: ticket.closedAt?.toISOString() ?? null,
      thread: ticket.comments.map((comment) => ({
        id: comment.id,
        author: comment.author?.name ?? "Acesso removido",
        role: comment.author?.role ?? null,
        body: comment.body,
        createdAt: comment.createdAt.toISOString(),
      })),
      history: history.map((entry) => ({
        id: String(entry.id),
        actor: entry.actorName,
        ...(entry.details as { from: TicketStatus; to: TicketStatus }),
        at: entry.createdAt.toISOString(),
      })),
    } satisfies TicketDetail);
  });

  router.post("/:id/comments", async (req, res) => {
    const { user } = res.locals;
    const id = readId(req, "Chamado");
    const { body } = parse(commentSchema, req.body);
    const ticket = await prisma.ticket.findFirst({ where: { id, ...ownedBy(user) } });
    if (!ticket) throw notFound("Chamado");

    await prisma.$transaction([
      prisma.ticketComment.create({ data: { ticketId: id, authorId: user.id, body } }),
      // Comentário novo traz o chamado para o topo da lista.
      prisma.ticket.update({ where: { id }, data: { updatedAt: new Date() } }),
    ]);
    res.status(201).end();
  });

  router.put("/:id/status", requireAdmin, async (req, res) => {
    const id = readId(req, "Chamado");
    const input = parse(statusSchema, req.body);

    await prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id, ...ownedBy(res.locals.user) } });
      if (!ticket) throw notFound("Chamado");
      if (ticket.status === input.status) {
        throw new ApiError(409, "SAME_STATUS", "O chamado já está com este status.");
      }

      const done = input.status === "DONE";
      // O status atual entra no filtro: se alguém mudou antes, esta alteração não vale.
      const { count } = await tx.ticket.updateMany({
        where: { id, status: ticket.status },
        data: {
          status: input.status,
          closedAt: done ? new Date() : null,
          resolution: done ? input.resolution || null : null,
          updatedAt: new Date(),
        },
      });
      if (count === 0) {
        throw new ApiError(409, "CHANGED", "O chamado acabou de ser alterado. Atualize a página.");
      }
      await audit(tx, res.locals.user, {
        action: "ticket.status_changed",
        entity: "ticket",
        entityId: id,
        details: { from: ticket.status, to: input.status },
      });
    });
    res.status(204).end();
  });

  return router;
}

function toSummary(ticket: TicketRow): TicketSummary {
  return {
    id: ticket.id,
    title: ticket.title,
    status: ticket.status,
    priority: ticket.priority,
    client: ticket.client,
    siteName: ticket.site?.name ?? null,
    comments: ticket._count.comments,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
  };
}
