import {
  hashPassword,
  Prisma,
  type PrismaClient,
  type TicketPriority,
  type TicketStatus,
} from "../src";
import { simulateCheck, sites } from "./simulated-sites";

/**
 * Dados da demonstração: clientes, sites, medições, contas e chamados, tudo inventado.
 * Fica em clientes com isDemo, separado dos clientes de verdade.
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

export { simulateCheck, sites } from "./simulated-sites";

/** A conta pública de cliente entra como este. */
const [mainSite] = sites;
const HISTORY_DAYS = 30;
const DAY = 86_400_000;

/** Site que o visitante não pode alterar, para o próximo visitante ter o que ver. */
export const isExampleSite = (slug: string): boolean => sites.some((site) => site.slug === slug);

type Db = Prisma.TransactionClient;

/** Pode rodar mais de uma vez: com a demonstração já montada, não faz nada. */
export async function seedDemo(db: Db, now = new Date()): Promise<void> {
  if (await db.client.findFirst({ where: { isDemo: true } })) return;

  const saved = new Map<string, SavedSite>();
  for (const site of sites) saved.set(site.slug, await seedSite(db, site, now));

  const team = [];
  for (const { password, ...account } of accounts) {
    const data = {
      ...account,
      passwordHash: await hashPassword(password),
      clientId: account.role === "CLIENT" ? saved.get(mainSite.slug)!.clientId : null,
      isDemo: true,
      createdAt: now,
    };
    const where = { email: account.email };
    team.push(await db.user.upsert({ where, create: data, update: data }));
  }
  await seedTickets(db, saved, team[0]!, team[1]!, now);
}

/**
 * Apaga a demonstração inteira, com o que os visitantes deixaram, e monta outra igual.
 *
 * Todo filtro daqui passa por isDemo. O mesmo banco pode guardar clientes de verdade.
 */
export async function resetDemo(prisma: PrismaClient, now = new Date()): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      const client = { isDemo: true };
      await tx.auditLog.deleteMany({ where: { actor: { OR: [{ isDemo: true }, { client }] } } });
      // Quem escreveu pode já ter perdido o acesso. O chamado ainda diz de que lado ele era.
      await tx.$executeRaw`
        DELETE audit_logs FROM audit_logs
        JOIN tickets ON tickets.id = audit_logs.entity_id AND audit_logs.entity = 'ticket'
        JOIN clients ON clients.id = tickets.client_id
        WHERE clients.is_demo = true`;
      await tx.ticket.deleteMany({ where: { client } });
      await tx.site.deleteMany({ where: { client } });
      // Os acessos vão junto com o cliente.
      await tx.client.deleteMany({ where: client });
      await seedDemo(tx, now);
    },
    { timeout: 60_000 },
  );
}

type SavedSite = { id: number; clientId: number };

/** Cadastra o cliente e o site e escreve o histórico, com os incidentes que ele implica. */
async function seedSite(db: Db, site: (typeof sites)[number], now: Date): Promise<SavedSite> {
  const interval = site.intervalMinutes * 60_000;
  const times = [];
  for (let at = now.getTime() - HISTORY_DAYS * DAY; at < now.getTime(); at += interval) {
    times.push(new Date(at));
  }
  const checks = times.map((checkedAt) => ({ checkedAt, ...simulateCheck(site.url, checkedAt)! }));
  const last = checks.at(-1)!;
  const incidents = findIncidents(checks);
  const isDown = incidents.at(-1)?.endedAt === null;
  const failures = checks.length - 1 - checks.findLastIndex((check) => check.ok);

  const saved = await db.site.create({
    data: {
      name: site.name,
      url: site.url,
      slug: site.slug,
      intervalMinutes: site.intervalMinutes,
      client: { create: { name: site.client, isDemo: true } },
      status: isDown ? "DOWN" : "UP",
      consecutiveFailures: failures,
      firstFailureAt: failures > 0 ? checks.at(-failures)!.checkedAt : null,
      lastCheckedAt: last.checkedAt,
      lastStatusCode: last.statusCode,
      lastResponseMs: last.responseMs,
      lastError: last.error,
      sslExpiresAt: checks.findLast((check) => check.sslExpiresAt)!.sslExpiresAt,
      nextCheckAt: new Date(last.checkedAt.getTime() + interval),
      incidents: { create: incidents },
    },
  });
  // São mais de 20 mil linhas. Assim leva menos de um quarto do tempo do createMany.
  for (let start = 0; start < checks.length; start += 1000) {
    const rows = checks
      .slice(start, start + 1000)
      .map(
        ({ checkedAt, ok, statusCode, responseMs, error }) =>
          Prisma.sql`(${saved.id}, ${checkedAt}, ${ok}, ${statusCode}, ${responseMs}, ${error})`,
      );
    await db.$executeRaw`
      INSERT INTO checks (site_id, checked_at, ok, status_code, response_ms, error)
      VALUES ${Prisma.join(rows)}`;
  }
  return saved;
}

/** Mesma regra do worker: duas falhas seguidas abrem, a primeira checagem boa fecha. */
function findIncidents(checks: { checkedAt: Date; ok: boolean; error: string | null }[]) {
  const incidents = [];
  for (let index = 0; index < checks.length; index++) {
    if (checks[index]!.ok) continue;
    const { checkedAt: startedAt, error } = checks[index]!;
    const first = index;
    while (index < checks.length && !checks[index]!.ok) index++;
    if (index - first < 2) continue;

    const endedAt = checks[index]?.checkedAt ?? null;
    incidents.push({
      startedAt,
      endedAt,
      error: error!,
      durationSeconds: endedAt && Math.round((endedAt.getTime() - startedAt.getTime()) / 1000),
      openSlot: endedAt ? null : 1,
      // Já nascem avisados, para o worker não tratar o passado como novidade.
      downAlertedAt: startedAt,
      recoveryAlertedAt: endedAt,
    });
  }
  return incidents;
}

type Author = { id: number; name: string };
type TicketSeed = {
  /** Sem apelido, é do site da conta pública de cliente. */
  slug?: string;
  title: string;
  description: string;
  priority: TicketPriority;
  openedAt: Date;
  steps: { status: TicketStatus; at: Date }[];
  comments: { author: Author; body: string; at: Date }[];
  resolution?: string;
};

async function seedTickets(
  db: Db,
  sites: Map<string, SavedSite>,
  admin: Author,
  client: Author,
  now: Date,
) {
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
      title: "Publicar a página de encomendas",
      description: "Queremos uma página igual às outras para as encomendas de fim de ano.",
      priority: "NORMAL",
      openedAt: daysAgo(4),
      steps: [{ status: "WAITING_CLIENT", at: daysAgo(3) }],
      comments: [
        {
          author: admin,
          body: "A página está montada. Falta o texto e duas fotos dos bolos para publicar.",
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
      description: "Em tela pequena o botão fica por cima do preço dos bolos.",
      priority: "HIGH",
      openedAt: daysAgo(1, 19),
      steps: [],
      comments: [],
    },
    {
      slug: "demo-focinho-feliz",
      title: "Renovar o certificado SSL",
      description: "Vence em poucos dias. Renovar antes que o navegador mostre o aviso de risco.",
      priority: "HIGH",
      openedAt: daysAgo(1, 13),
      steps: [{ status: "IN_PROGRESS", at: daysAgo(1, 16) }],
      comments: [],
    },
    {
      slug: "demo-clinica-vila-serena",
      title: "Atualizar a lista de convênios",
      description: "Entraram dois convênios novos e um saiu. A lista nova está no e-mail.",
      priority: "LOW",
      openedAt: daysAgo(7),
      steps: [{ status: "DONE", at: daysAgo(6) }],
      comments: [],
      resolution: "Lista de convênios atualizada na página de atendimento.",
    },
  ];

  for (const { slug, steps, comments, openedAt, ...data } of tickets) {
    const site = sites.get(slug ?? mainSite.slug)!;
    const last = steps.at(-1);
    const moments = [openedAt, ...steps.map((step) => step.at), ...comments.map(({ at }) => at)];
    const ticket = await db.ticket.create({
      data: {
        ...data,
        clientId: site.clientId,
        siteId: site.id,
        openedById: slug ? admin.id : client.id,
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
