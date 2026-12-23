import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "./generated/prisma/client";

export function createPrisma(databaseUrl: string): PrismaClient {
  const url = new URL(databaseUrl);
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit: 10,
    // Datas são sempre gravadas e lidas em UTC, qualquer que seja o fuso do servidor.
    timezone: "Z",
    // O MySQL 8 usa caching_sha2_password, que sem TLS precisa buscar a chave pública.
    allowPublicKeyRetrieval: true,
  });
  return new PrismaClient({ adapter });
}

export { Prisma } from "./generated/prisma/client";
export type { PrismaClient } from "./generated/prisma/client";
export type * from "./generated/prisma/models";
export { Role, SiteStatus, TicketPriority, TicketStatus } from "./generated/prisma/enums";
