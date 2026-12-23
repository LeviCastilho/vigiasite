import {
  addTotals,
  availabilityPercent,
  averageResponseMs,
  emptyTotals,
  localMonth,
  monthPeriod,
  overlapSeconds,
  type PrismaClient,
} from "@vigiasite/core";
import { Router } from "express";
import { z } from "zod";
import type { MonthlyReport } from "../contracts";
import { ApiError, notFound } from "../errors";
import { toIncidentItem } from "../incidents";
import { totalsBySite } from "../stats";
import { parse } from "../validation";

const paramsSchema = z.object({
  clientId: z.coerce.number().int().positive(),
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Use o mês no formato AAAA-MM."),
});

export function reportRoutes(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/:clientId/:month", async (req, res) => {
    const { user } = res.locals;
    const { clientId, month } = parse(paramsSchema, req.params);
    const now = new Date();
    if (month > localMonth(now)) {
      throw new ApiError(422, "FUTURE_MONTH", "Este mês ainda não começou.");
    }

    const allowed = user.role === "ADMIN" || user.clientId === clientId;
    const client = allowed
      ? await prisma.client.findUnique({
          where: { id: clientId },
          select: { id: true, name: true, sites: { orderBy: { name: "asc" } } },
        })
      : null;
    if (!client) throw notFound("Relatório");

    const period = monthPeriod(month);
    const siteIds = client.sites.map((site) => site.id);
    const [totals, incidents, clicks, adjustments] = await Promise.all([
      totalsBySite(prisma, siteIds, period),
      prisma.incident.findMany({
        where: {
          siteId: { in: siteIds },
          startedAt: { lt: period.end },
          OR: [{ endedAt: null }, { endedAt: { gt: period.start } }],
        },
        orderBy: { startedAt: "asc" },
      }),
      prisma.clickEvent.groupBy({
        by: ["siteId"],
        where: { siteId: { in: siteIds }, clickedAt: { gte: period.start, lt: period.end } },
        _count: true,
      }),
      prisma.ticket.findMany({
        where: { clientId, status: "DONE", closedAt: { gte: period.start, lt: period.end } },
        include: { site: { select: { name: true } } },
        orderBy: { closedAt: "asc" },
      }),
    ]);

    const sites = client.sites.map((site) => {
      const own = incidents.filter((incident) => incident.siteId === site.id);
      const counted = clicks.find((click) => click.siteId === site.id)?._count;
      return {
        id: site.id,
        name: site.name,
        url: site.url,
        availability: availabilityPercent(totals.get(site.id)!),
        averageResponseMs: averageResponseMs(totals.get(site.id)!),
        incidents: own.length,
        // Só o tempo que caiu dentro do mês.
        downtimeSeconds: own.reduce((sum, item) => sum + overlapSeconds(item, period, now), 0),
        whatsappClicks: counted ?? (site.whatsappNumber ? 0 : null),
        incidentList: own.map(toIncidentItem),
      };
    });
    const overall = siteIds.reduce((sum, id) => addTotals(sum, totals.get(id)!), emptyTotals);
    const trackedClicks = sites.flatMap((site) => site.whatsappClicks ?? []);

    res.json({
      client: { id: client.id, name: client.name },
      month,
      partial: period.end > now,
      generatedAt: now.toISOString(),
      totals: {
        availability: availabilityPercent(overall),
        averageResponseMs: averageResponseMs(overall),
        incidents: incidents.length,
        downtimeSeconds: sites.reduce((sum, site) => sum + site.downtimeSeconds, 0),
        whatsappClicks:
          trackedClicks.length > 0 ? trackedClicks.reduce((sum, value) => sum + value, 0) : null,
      },
      sites,
      adjustments: adjustments.map((ticket) => ({
        id: ticket.id,
        title: ticket.title,
        resolution: ticket.resolution,
        siteName: ticket.site?.name ?? null,
        closedAt: ticket.closedAt!.toISOString(),
      })),
    } satisfies MonthlyReport);
  });

  return router;
}
