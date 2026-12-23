import { strictPolicy, type PrismaClient, type UrlPolicy } from "@vigiasite/core";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler, unknownRoute } from "./errors";
import { authRoutes } from "./routes/auth";
import { clickRoutes } from "./routes/clicks";
import { clientRoutes } from "./routes/clients";
import { reportRoutes } from "./routes/reports";
import { siteRoutes } from "./routes/sites";
import { ticketRoutes } from "./routes/tickets";
import { createSession, requireAdmin } from "./session";

export type AppOptions = {
  prisma: PrismaClient;
  jwtSecret: string;
  webOrigin: string;
  secureCookie: boolean;
  /** Quantos proxies existem na frente da API, para o limite por IP enxergar o visitante. */
  trustProxy: number;
  /** Só os testes trocam, para não depender de DNS. */
  urlPolicy?: UrlPolicy;
};

export function createApp(options: AppOptions): express.Express {
  const { prisma, urlPolicy = strictPolicy } = options;
  const session = createSession(prisma, {
    secret: options.jwtSecret,
    secureCookie: options.secureCookie,
  });

  const app = express();
  app.set("trust proxy", options.trustProxy);
  app.use(helmet());
  app.use("/r", clickRoutes(prisma));

  app.use(cors({ origin: options.webOrigin, credentials: true }));
  app.use(express.json({ limit: "50kb" }));
  app.use(cookieParser());

  app.use("/api", authRoutes(prisma, session));
  // Daqui para baixo, só com sessão.
  app.use("/api", session.require);
  app.use("/api/sites", siteRoutes(prisma, urlPolicy));
  app.use("/api/tickets", ticketRoutes(prisma));
  app.use("/api/reports", reportRoutes(prisma));
  app.use("/api/clients", requireAdmin, clientRoutes(prisma));

  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}
