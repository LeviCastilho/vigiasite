import { z } from "zod";
import {
  createPrisma,
  databaseUrlSchema,
  hashPassword,
  loadEnvFile,
  logger,
  parseEnv,
  type PrismaClient,
  type TicketPriority,
  type TicketStatus,
} from "../src";

/**
 * Dados iniciais. Pode rodar mais de uma vez: só cria o que ainda não existe.
 *
 * Os três sites são reais e o histórico deles nasce das checagens do worker, nunca
 * daqui. Contas e chamados são de demonstração.
 */

/** Senhas públicas, só para demonstração. Estão no README de propósito. */
const DEMO_ACCOUNTS = {
  admin: { email: "admin@demo.example", password: "demo-admin-vigia" },
  client: { email: "cliente@demo.example", password: "demo-cliente-vigia" },
};

const daysAgo = (days: number, hour = 14) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
};

async function seed(prisma: PrismaClient) {
  const own = await prisma.client.upsert({
    where: { name: "Projetos próprios" },
    create: { name: "Projetos próprios" },
    update: {},
  });
  const demo = await prisma.client.upsert({
    where: { name: "Cliente de demonstração" },
    create: { name: "Cliente de demonstração" },
    update: {},
  });

  const sites = [
    {
      clientId: demo.id,
      name: "CastilloExp",
      url: "https://castilloexp.com/",
      slug: "castilloexp",
      intervalMinutes: 1,
    },
    {
      clientId: own.id,
      name: "Prova Pronta",
      url: "https://provaprontaciencias.com.br/",
      slug: "prova-pronta",
      intervalMinutes: 5,
    },
    {
      clientId: own.id,
      name: "VagaScout",
      url: "https://vagascout.com.br/",
      slug: "vagascout",
      intervalMinutes: 5,
    },
  ];
  for (const site of sites) {
    await prisma.site.upsert({ where: { slug: site.slug }, create: site, update: {} });
  }

  const admin = await prisma.user.upsert({
    where: { email: DEMO_ACCOUNTS.admin.email },
    create: {
      name: "Admin de demonstração",
      email: DEMO_ACCOUNTS.admin.email,
      passwordHash: await hashPassword(DEMO_ACCOUNTS.admin.password),
      role: "ADMIN",
      isDemo: true,
    },
    update: {},
  });
  const client = await prisma.user.upsert({
    where: { email: DEMO_ACCOUNTS.client.email },
    create: {
      name: "Cliente de demonstração",
      email: DEMO_ACCOUNTS.client.email,
      passwordHash: await hashPassword(DEMO_ACCOUNTS.client.password),
      role: "CLIENT",
      clientId: demo.id,
      isDemo: true,
    },
    update: {},
  });

  if ((await prisma.ticket.count({ where: { clientId: demo.id } })) === 0) {
    await seedTickets(prisma, demo.id, admin, client);
  }
}

type Author = { id: number; name: string };
type TicketSeed = {
  title: string;
  description: string;
  priority: TicketPriority;
  openedAt: Date;
  steps: { status: TicketStatus; at: Date }[];
  comments: { author: Author; body: string; at: Date }[];
  resolution?: string;
};

async function seedTickets(prisma: PrismaClient, clientId: number, admin: Author, client: Author) {
  const site = await prisma.site.findUniqueOrThrow({ where: { slug: "castilloexp" } });

  const tickets: TicketSeed[] = [
    {
      title: "Trocar o telefone do rodapé",
      description: "Mudamos de número. O novo já está no nosso cartão, pode copiar de lá.",
      priority: "NORMAL",
      openedAt: daysAgo(9),
      steps: [
        { status: "IN_PROGRESS", at: daysAgo(9, 17) },
        { status: "DONE", at: daysAgo(8) },
      ],
      comments: [{ author: admin, body: "Trocado no rodapé e no contato.", at: daysAgo(8) }],
      resolution: "Telefone atualizado no rodapé e na página de contato.",
    },
    {
      title: "Foto da capa demora para abrir no celular",
      description: "No 4G a foto principal aparece bem depois do texto.",
      priority: "HIGH",
      openedAt: daysAgo(5),
      steps: [
        { status: "IN_PROGRESS", at: daysAgo(5, 18) },
        { status: "DONE", at: daysAgo(3) },
      ],
      comments: [],
      resolution: "Foto da capa comprimida e em tamanho próprio para celular.",
    },
    {
      title: "Publicar a página do novo serviço",
      description: "Queremos uma página igual às outras para o serviço que lançamos este mês.",
      priority: "NORMAL",
      openedAt: daysAgo(4),
      steps: [{ status: "WAITING_CLIENT", at: daysAgo(3) }],
      comments: [
        {
          author: admin,
          body: "A página está montada. Falta o texto e duas fotos do serviço para publicar.",
          at: daysAgo(3),
        },
      ],
    },
    {
      title: "Avisar o horário de atendimento no feriado",
      description: "Colocar no topo do site que no feriado atendemos só até o meio-dia.",
      priority: "NORMAL",
      openedAt: daysAgo(2),
      steps: [{ status: "IN_PROGRESS", at: daysAgo(1) }],
      comments: [
        { author: client, body: "O aviso pode sair do ar no dia seguinte.", at: daysAgo(1, 15) },
      ],
    },
    {
      title: "Botão do WhatsApp cobre o preço no celular",
      description: "Em tela pequena o botão fica por cima do preço do segundo plano.",
      priority: "HIGH",
      openedAt: daysAgo(1, 19),
      steps: [],
      comments: [],
    },
  ];

  for (const { steps, comments, openedAt, ...data } of tickets) {
    const last = steps.at(-1);
    const moments = [openedAt, ...steps.map((step) => step.at), ...comments.map(({ at }) => at)];
    const ticket = await prisma.ticket.create({
      data: {
        ...data,
        clientId,
        siteId: site.id,
        openedById: client.id,
        status: last?.status ?? "OPEN",
        closedAt: last?.status === "DONE" ? last.at : null,
        createdAt: openedAt,
        updatedAt: new Date(Math.max(...moments.map(Number))),
        comments: {
          create: comments.map(({ author, body, at }) => ({
            authorId: author.id,
            body,
            createdAt: at,
          })),
        },
      },
    });
    await prisma.auditLog.createMany({
      data: steps.map((step, index) => ({
        actorId: admin.id,
        actorName: admin.name,
        action: "ticket.status_changed",
        entity: "ticket",
        entityId: ticket.id,
        details: { from: steps[index - 1]?.status ?? "OPEN", to: step.status },
        createdAt: step.at,
      })),
    });
  }
}

loadEnvFile();
const env = parseEnv(z.object({ DATABASE_URL: databaseUrlSchema }));
const prisma = createPrisma(env.DATABASE_URL);
try {
  await seed(prisma);
  logger.info("Seed concluído. As contas de demonstração estão no README.");
} finally {
  await prisma.$disconnect();
}
