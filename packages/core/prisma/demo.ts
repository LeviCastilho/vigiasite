import {
  hashPassword,
  type Prisma,
  type PrismaClient,
  type TicketPriority,
  type TicketStatus,
} from "../src";

/**
 * Dados da demonstração. Os três sites são reais e o histórico deles nasce das
 * checagens do worker, nunca daqui. Contas e chamados são inventados.
 */

/** Senhas públicas, só para demonstração. Estão no README de propósito. */
export const accounts = [
  {
    name: "Admin de demonstração",
    email: "admin@demo.example",
    password: "demo-admin-vigia",
    role: "ADMIN",
  },
  {
    name: "Cliente de demonstração",
    email: "cliente@demo.example",
    password: "demo-cliente-vigia",
    role: "CLIENT",
  },
] as const;

const DEMO_CLIENT = "Cliente de demonstração";
const OWN_PROJECTS = "Projetos próprios";

export const sites = [
  {
    client: DEMO_CLIENT,
    name: "CastilloExp",
    url: "https://castilloexp.com/",
    slug: "castilloexp",
    intervalMinutes: 1,
  },
  {
    client: OWN_PROJECTS,
    name: "Prova Pronta",
    url: "https://provaprontaciencias.com.br/",
    slug: "prova-pronta",
    intervalMinutes: 5,
  },
  {
    client: OWN_PROJECTS,
    name: "VagaScout",
    url: "https://vagascout.com.br/",
    slug: "vagascout",
    intervalMinutes: 5,
  },
];

const exampleSlugs = sites.map(({ slug }) => slug);

/** O histórico destes sites é medido de verdade: apagado, não dá para recriar. */
export const isExampleSite = (slug: string): boolean => exampleSlugs.includes(slug);

type Db = Prisma.TransactionClient;

/** Quem tem administrador próprio é uma instalação de verdade, não uma demonstração. */
export const hasRealAdmin = async (db: Db): Promise<boolean> =>
  (await db.user.count({ where: { role: "ADMIN", isDemo: false } })) > 0;

/** Pode rodar mais de uma vez: só cria o que ainda não existe. */
export async function seedDemo(db: Db, now = new Date()): Promise<void> {
  for (const { client, ...site } of sites) {
    // O nome do cliente pode ter mudado. O site continua dizendo quem ele é.
    if (await db.site.findUnique({ where: { slug: site.slug } })) continue;
    const { id } = await db.client.upsert({
      where: { name: client },
      create: { name: client },
      update: {},
    });
    await db.site.create({ data: { ...site, clientId: id } });
  }

  const { clientId } = await db.site.findUniqueOrThrow({ where: { slug: "castilloexp" } });
  const team = [];
  for (const { password, ...account } of accounts) {
    const saved = await db.user.findUnique({ where: { email: account.email } });
    team.push(
      saved ??
        (await db.user.create({
          data: {
            ...account,
            passwordHash: await hashPassword(password),
            clientId: account.role === "CLIENT" ? clientId : null,
            isDemo: true,
            createdAt: now,
          },
        })),
    );
  }

  if ((await db.ticket.count({ where: { clientId } })) === 0) {
    await seedTickets(db, clientId, team[0]!, team[1]!, now);
  }
}

/**
 * Apaga o que os visitantes deixaram e recria os chamados. As checagens dos sites de
 * exemplo ficam: são medições reais, e são o que a demonstração tem para mostrar.
 */
export async function resetDemo(prisma: PrismaClient, now = new Date()): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      await tx.ticket.deleteMany();
      await tx.auditLog.deleteMany();
      await tx.user.deleteMany({ where: { isDemo: false } });
      await tx.site.deleteMany({ where: { slug: { notIn: exampleSlugs } } });
      await tx.client.deleteMany({ where: { sites: { none: {} }, users: { none: {} } } });

      const kept = await tx.client.findMany({
        where: { sites: { some: {} } },
        select: { id: true, sites: { select: { slug: true } } },
      });
      // Em duas voltas, porque o nome é único e um visitante pode ter trocado um pelo outro.
      for (const { id } of kept) {
        await tx.client.update({ where: { id }, data: { name: `#${id}` } });
      }
      for (const { id, sites: owned } of kept) {
        const example = sites.find(({ slug }) => slug === owned[0]!.slug)!;
        await tx.client.update({ where: { id }, data: { name: example.client } });
      }

      // A data destas contas marca o dia da última limpeza.
      await tx.user.updateMany({ data: { createdAt: now } });
      await seedDemo(tx, now);
    },
    { timeout: 60_000 },
  );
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

async function seedTickets(db: Db, clientId: number, admin: Author, client: Author, now: Date) {
  const site = await db.site.findUniqueOrThrow({ where: { slug: "castilloexp" } });
  const daysAgo = (days: number, hour = 14) => {
    const date = new Date(now);
    date.setUTCDate(date.getUTCDate() - days);
    date.setUTCHours(hour, 0, 0, 0);
    return date;
  };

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
    const ticket = await db.ticket.create({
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
    await db.auditLog.createMany({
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
