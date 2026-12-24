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
import { webRoutes } from "./web";

export type AppOptions = {
  prisma: PrismaClient;
  jwtSecret: string;
  webOrigin: string;
  secureCookie: boolean;
  /** Quantos proxies existem na frente da API, para o limite por IP enxergar o visitante. */
  trustProxy: number;
  /** Pasta do painel gerado. Sem ela, a aplicação responde só a API. */
  webDir?: string;
  /** Enquanto o banco é preparado, a API espera em vez de responder pela metade. */
  busy?: () => Promise<unknown> | undefined;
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

  // Serve para uma tarefa agendada acordar a aplicação sem entrar na conta de ninguém.
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use(["/api", "/r"], async (_req, _res, next) => {
    await options.busy?.();
    next();
  });
  app.use("/r", clickRoutes(prisma));

  if (options.webDir) {
    const web = webRoutes(options.webDir);
    app.use((req, res, next) => (/^\/api(\/|$)/.test(req.path) ? next() : web(req, res, next)));
  }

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
