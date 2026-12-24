import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "./generated/prisma/client";

export function createPrisma(databaseUrl: string, connectionLimit = 10): PrismaClient {
  const url = new URL(databaseUrl);
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit,
    // Datas são sempre gravadas e lidas em UTC, qualquer que seja o fuso do servidor.
    timezone: "Z",
    // Há hospedagem que ignora a collation pedida ao conectar. Sem isto, comparar um texto
    // enviado como parâmetro falha com "Illegal mix of collations".
    initSql: "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci",
    // O MySQL 8 usa caching_sha2_password, que sem TLS precisa buscar a chave pública.
    allowPublicKeyRetrieval: true,
  });
  return new PrismaClient({ adapter });
}

export { Prisma } from "./generated/prisma/client";
export type { PrismaClient } from "./generated/prisma/client";
export type * from "./generated/prisma/models";
export { Role, SiteStatus, TicketPriority, TicketStatus } from "./generated/prisma/enums";
