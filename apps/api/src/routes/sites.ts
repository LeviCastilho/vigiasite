import {
  assertPublicUrl,
  availabilityPercent,
  averageResponseMs,
  localMonth,
  monthPeriod,
  UnsafeUrlError,
  type PrismaClient,
  type SiteModel,
  type UrlPolicy,
} from "@vigiasite/core";
import { isExampleSite } from "@vigiasite/core/demo";
import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit";
import type {
  ClientRef,
  IntervalMinutes,
  SessionUser,
  SiteDetail,
  SiteSummary,
} from "../contracts";
import { ApiError, forbidden, notFound } from "../errors";
import { toIncidentItem } from "../incidents";
import { ownedBy, requireAdmin, visibleClients } from "../session";
import { RESOLUTION, slicesBySite, sumSlices, type Slice } from "../stats";
import { parse, readId, text } from "../validation";

/** Com a senha pública, qualquer visitante pode mandar o servidor checar endereços. */
const DEMO_SITE_LIMIT = 10;

const periodSchema = z.object({ period: z.enum(["24h", "7d", "30d"]).default("24h") });

const siteSchema = z.object({
  name: text("o nome", 2, 120),
  clientId: z.number("Escolha o cliente.").int().positive("Escolha o cliente."),
  url: text("o endereço", 1, 500),
  slug: text("o apelido", 2, 60).regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    "Use só letras minúsculas, números e hífen.",
  ),
  intervalMinutes: z.literal([1, 5, 15], "Escolha 1, 5 ou 15 minutos."),
  whatsappNumber: z
    .string()
    .nullish()
    .transform((value, ctx) => {
      const digits = value?.replace(/\D/g, "") ?? "";
      if (!digits) return null;
      const national = digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
      if (/^[1-9]\d(9\d{8}|[2-5]\d{7})$/.test(national)) return `55${national}`;
      ctx.addIssue("Informe o número com DDD, como (11) 91234-5678.");
      return z.NEVER;
    }),
  whatsappMessage: z
    .string()
    .trim()
    .max(300, "Use no máximo 300 caracteres.")
    .nullish()
    .transform((value) => value || null),
});

type SiteWithRelations = SiteModel & {
  client: ClientRef;
  incidents: { startedAt: Date }[];
};

const relations = {
  client: { select: { id: true, name: true } },
  incidents: { where: { endedAt: null }, select: { startedAt: true } },
} as const;

export function siteRoutes(prisma: PrismaClient, urlPolicy: UrlPolicy): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const { period } = parse(periodSchema, req.query);
    const sites = await prisma.site.findMany({
      where: ownedBy(res.locals.user),
      include: relations,
      orderBy: { name: "asc" },
    });
    const slices = await slicesBySite(
      prisma,
      sites.map((site) => site.id),
      RESOLUTION[period].segment,
    );
    res.json(sites.map((site) => toSummary(site, slices.get(site.id)!)) satisfies SiteSummary[]);
  });

  router.get("/:id", async (req, res) => {
    const id = readId(req, "Site");
    const { period } = parse(periodSchema, req.query);
    const site = await prisma.site.findFirst({
      where: { id, ...ownedBy(res.locals.user) },
      include: relations,
    });
    if (!site) throw notFound("Site");

    const thisMonth = monthPeriod(localMonth(new Date()));
    const [segments, chart, incidents, whatsappClicksThisMonth] = await Promise.all([
      slicesBySite(prisma, [id], RESOLUTION[period].segment),
      slicesBySite(prisma, [id], RESOLUTION[period].chart),
      prisma.incident.findMany({
        where: { siteId: id },
        orderBy: { startedAt: "desc" },
        take: 50,
      }),
      prisma.clickEvent.count({
        where: { siteId: id, clickedAt: { gte: thisMonth.start, lt: thisMonth.end } },
      }),
    ]);

    res.json({
      ...toSummary(site, segments.get(id)!),
      slug: site.slug,
      editable: canEdit(res.locals.user, site),
      simulated: isExampleSite(site.slug),
      whatsappNumber: site.whatsappNumber,
      whatsappMessage: site.whatsappMessage,
      whatsappClicksThisMonth,
      lastStatusCode: site.lastStatusCode,
      lastResponseMs: site.lastResponseMs,
      series: chart.get(id)!.map((slice) => ({
        ...toSegment(slice),
        averageMs: averageResponseMs(slice),
      })),
      incidents: incidents.map(toIncidentItem),
    } satisfies SiteDetail);
  });

  router.post("/", requireAdmin, async (req, res) => {
    const { user } = res.locals;
    if (user.isDemo && (await prisma.site.count({ where: ownedBy(user) })) >= DEMO_SITE_LIMIT) {
      throw new ApiError(
        409,
        "DEMO_LIMIT",
        `A demonstração aceita até ${DEMO_SITE_LIMIT} sites. Exclua um que não seja de exemplo.`,
      );
    }
    const data = await readSite(req.body, user);
    const site = await prisma.$transaction(async (tx) => {
      const created = await tx.site.create({ data });
      await audit(tx, res.locals.user, {
        action: "site.created",
        entity: "site",
        entityId: created.id,
        details: { name: data.name, url: data.url },
      });
      return created;
    });
    res.status(201).json({ id: site.id });
  });

  router.put("/:id", requireAdmin, async (req, res) => {
    const id = readId(req, "Site");
    const current = await prisma.site.findFirst({ where: { id, ...ownedBy(res.locals.user) } });
    if (!current) throw notFound("Site");
    if (!canEdit(res.locals.user, current)) throw exampleSiteError();
    const data = await readSite(req.body, res.locals.user, id);

    await prisma.$transaction(async (tx) => {
      // Endereço ou intervalo novo vale já: o worker checa na próxima rodada.
      await tx.site.update({ where: { id }, data: { ...data, nextCheckAt: new Date() } });
      await audit(tx, res.locals.user, {
        action: "site.updated",
        entity: "site",
        entityId: id,
        details: { from: current.url, to: data.url },
      });
    });
    res.json({ id });
  });

  router.delete("/:id", requireAdmin, async (req, res) => {
    const id = readId(req, "Site");
    const site = await prisma.site.findFirst({ where: { id, ...ownedBy(res.locals.user) } });
    if (!site) throw notFound("Site");
    if (!canEdit(res.locals.user, site)) throw exampleSiteError();
    await prisma.$transaction(async (tx) => {
      await tx.site.delete({ where: { id } });
      await audit(tx, res.locals.user, {
        action: "site.deleted",
        entity: "site",
        entityId: id,
        details: { name: site.name, url: site.url },
      });
    });
    res.status(204).end();
  });

  /** Valida o formulário, o cliente, o apelido e, principalmente, o endereço. */
  async function readSite(body: unknown, user: SessionUser, id = 0) {
    const input = parse(siteSchema, body);
    if (user.isDemo && input.whatsappNumber) {
      const message = "Conta de demonstração não pode cadastrar WhatsApp.";
      throw new ApiError(422, "INVALID_DATA", message, { whatsappNumber: message });
    }

    const client = await prisma.client.findFirst({
      where: { AND: [{ id: input.clientId }, visibleClients(user)] },
    });
    if (!client) {
      throw new ApiError(422, "INVALID_DATA", "Confira os campos destacados.", {
        clientId: "Escolha o cliente.",
      });
    }
    if (await prisma.site.findFirst({ where: { slug: input.slug, id: { not: id } } })) {
      throw new ApiError(409, "SLUG_TAKEN", "Este apelido já está em uso.", {
        slug: "Este apelido já está em uso.",
      });
    }

    const url = await assertPublicUrl(input.url, urlPolicy).catch((error: unknown) => {
      if (error instanceof UnsafeUrlError) throw error;
      // Sobrou erro de DNS. Quase sempre é endereço digitado errado.
      throw new UnsafeUrlError("Não encontramos este domínio. Confira o endereço.");
    });
    return { ...input, url: url.href };
  }

  return router;
}

/** Na demonstração, um visitante não pode tirar os sites de exemplo de quem vem depois. */
const canEdit = (user: SessionUser, site: { slug: string }) =>
  user.role === "ADMIN" && !(user.isDemo && isExampleSite(site.slug));

const exampleSiteError = () =>
  forbidden("Os sites de exemplo não mudam na demonstração. Cadastre outro para testar.");

function toSummary(site: SiteWithRelations, slices: Slice[]): SiteSummary {
  const totals = sumSlices(slices);
  return {
    id: site.id,
    name: site.name,
    url: site.url,
    client: site.client,
    intervalMinutes: site.intervalMinutes as IntervalMinutes,
    status: site.status,
    confirmingFailure: site.status !== "DOWN" && site.consecutiveFailures > 0,
    downSince: site.incidents[0]?.startedAt.toISOString() ?? null,
    lastCheckedAt: site.lastCheckedAt?.toISOString() ?? null,
    lastError: site.lastError,
    sslExpiresAt: site.sslExpiresAt?.toISOString() ?? null,
    availability: availabilityPercent(totals),
    averageResponseMs: averageResponseMs(totals),
    segments: slices.map(toSegment),
  };
}

function toSegment({ start, total, ok }: Slice) {
  return { start: start.toISOString(), total, ok };
}
