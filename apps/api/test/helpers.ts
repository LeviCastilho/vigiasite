import { randomUUID } from "node:crypto";
import { createPrisma, hashPassword, strictPolicy, type Role } from "@vigiasite/core";
import request from "supertest";
import { afterAll, inject } from "vitest";
import { createApp, type AppOptions } from "../src/app";

export const PASSWORD = "senha-so-dos-testes";
export const WEB_ORIGIN = "http://painel.test";

/**
 * Cada arquivo de teste cria os próprios clientes, sites e usuários com nome único.
 * Assim os arquivos rodam em paralelo no mesmo banco sem um atrapalhar o outro.
 */
export function setupApi(databaseUrl = inject("databaseUrl"), options: Partial<AppOptions> = {}) {
  const prisma = createPrisma(databaseUrl);
  const app = createApp({
    prisma,
    jwtSecret: "segredo-usado-apenas-nos-testes-automaticos",
    webOrigin: WEB_ORIGIN,
    secureCookie: false,
    trustProxy: 0,
    urlPolicy: {
      ...strictPolicy,
      resolve: async (hostname) => {
        if (hostname === "nao-existe.example") throw new Error("ENOTFOUND");
        const address = hostname === "disfarcado.example" ? "10.0.0.8" : "93.184.215.14";
        return [{ address, family: 4 }];
      },
    },
    ...options,
  });
  afterAll(() => prisma.$disconnect());

  return {
    prisma,
    app,

    createClient: (isDemo = false) =>
      prisma.client.create({ data: { name: `Cliente ${randomUUID()}`, isDemo } }),

    createSite: (clientId: number, data: { whatsappNumber?: string; name?: string } = {}) =>
      prisma.site.create({
        data: {
          clientId,
          name: "Loja",
          url: "https://loja.example/",
          slug: randomUUID(),
          intervalMinutes: 5,
          ...data,
        },
      }),

    createUser: async (role: Role, clientId: number | null = null, isDemo = false) =>
      prisma.user.create({
        data: {
          name: role === "ADMIN" ? "Ana Admin" : "Caio Cliente",
          email: `${randomUUID()}@teste.example`,
          passwordHash: await hashPassword(PASSWORD),
          role,
          clientId,
          isDemo,
        },
      }),

    /** Entra de verdade, pela rota de login, e guarda o cookie. */
    signIn: async (email: string, password = PASSWORD) => {
      const agent = request.agent(app);
      await agent.post("/api/auth/login").send({ email, password }).expect(200);
      return agent;
    },
  };
}
