import { logger, type PrismaClient } from "@vigiasite/core";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";

/**
 * Link rastreável do botão de WhatsApp: conta o clique e manda o visitante para a
 * conversa. Guarda só o site e o horário. O IP fica na memória por um minuto, para o
 * limite de uso, e nunca é gravado.
 */
export function clickRoutes(prisma: PrismaClient): Router {
  const router = Router();

  const limit = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: false,
    legacyHeaders: false,
    // Passou do limite: o clique deixa de contar, mas o visitante segue para a
    // conversa. Atrás do IP de uma operadora pode haver muitos clientes de verdade.
    handler: (_req, res, next) => {
      res.locals.countClick = false;
      next();
    },
  });

  router.get("/:slug", limit, async (req, res) => {
    const site = await prisma.site.findUnique({
      where: { slug: String(req.params.slug) },
      select: { id: true, whatsappNumber: true, whatsappMessage: true },
    });
    if (!site?.whatsappNumber) {
      res.status(404).type("text/plain").send("Link não encontrado.");
      return;
    }

    // O navegador pode buscar a página antes do clique. Isso não é uma visita.
    const isPrefetch = req.get("sec-purpose")?.includes("prefetch") ?? false;
    if (res.locals.countClick !== false && req.method === "GET" && !isPrefetch) {
      await prisma.clickEvent.create({ data: { siteId: site.id } }).catch((error: Error) => {
        // Falha ao contar não pode custar o contato do cliente.
        logger.error("Clique não registrado", { motivo: error.message });
      });
    }

    // O destino é montado aqui, então o link não serve para redirecionar a outro lugar.
    const target = new URL(`https://wa.me/${site.whatsappNumber}`);
    if (site.whatsappMessage) target.searchParams.set("text", site.whatsappMessage);
    res.set("cache-control", "no-store").redirect(302, target.href);
  });

  return router;
}
