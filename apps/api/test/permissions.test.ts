import { beforeAll, describe, expect, it } from "vitest";
import { setupApi } from "./helpers";

const { prisma, createClient, createSite, createUser, signIn } = setupApi();
type Agent = Awaited<ReturnType<typeof signIn>>;

/** Dois clientes, cada um com site, chamado e login próprios, e um administrador. */
let mine: { clientId: number; siteId: number; ticketId: number };
let theirs: typeof mine;
let client: Agent;
let admin: Agent;

async function createCustomer(isDemo = false) {
  const { id: clientId } = await createClient(isDemo);
  const { id: siteId } = await createSite(clientId);
  const ticket = await prisma.ticket.create({
    data: { clientId, siteId, title: "Trocar foto", description: "Trocar a foto da capa" },
  });
  return { clientId, siteId, ticketId: ticket.id };
}

beforeAll(async () => {
  mine = await createCustomer();
  theirs = await createCustomer();
  const user = await createUser("CLIENT", mine.clientId);
  const boss = await createUser("ADMIN");
  client = await signIn(user.email);
  admin = await signIn(boss.email);
});

describe("cliente", () => {
  it("lista só os próprios sites e chamados", async () => {
    const sites = await client.get("/api/sites").expect(200);
    expect(sites.body.map((site: { id: number }) => site.id)).toEqual([mine.siteId]);

    const tickets = await client.get("/api/tickets").expect(200);
    expect(tickets.body.map((ticket: { id: number }) => ticket.id)).toEqual([mine.ticketId]);
  });

  it("abre o próprio site, chamado e relatório", async () => {
    await client.get(`/api/sites/${mine.siteId}`).expect(200);
    await client.get(`/api/tickets/${mine.ticketId}`).expect(200);
    await client.get(`/api/reports/${mine.clientId}/2026-11`).expect(200);
  });

  it("para dado de outro cliente, a resposta é a mesma de um registro que não existe", async () => {
    const pairs = [
      [`/api/sites/${theirs.siteId}`, "/api/sites/999999999"],
      [`/api/tickets/${theirs.ticketId}`, "/api/tickets/999999999"],
      [`/api/reports/${theirs.clientId}/2026-11`, "/api/reports/999999999/2026-11"],
    ] as const;
    for (const [foreign, missing] of pairs) {
      const [a, b] = await Promise.all([client.get(foreign), client.get(missing)]);
      expect(a.status).toBe(404);
      expect(a.body).toEqual(b.body);
    }
  });

  it("não comenta em chamado alheio nem abre chamado para site alheio", async () => {
    await client
      .post(`/api/tickets/${theirs.ticketId}/comments`)
      .send({ body: "Oi, tudo bem?" })
      .expect(404);
    await client
      .post("/api/tickets")
      .send({
        siteId: theirs.siteId,
        // Mesmo mandando o clientId, quem decide é o dono do site.
        clientId: mine.clientId,
        title: "Chamado indevido",
        description: "Não deveria ser criado",
        priority: "LOW",
      })
      .expect(422);
    expect(await prisma.ticket.count({ where: { clientId: theirs.clientId } })).toBe(1);
    expect(await prisma.ticketComment.count({ where: { ticketId: theirs.ticketId } })).toBe(0);
  });

  it("não usa rota de administrador, nem no próprio site", async () => {
    const site = {
      name: "Loja",
      clientId: mine.clientId,
      url: "https://loja.example/",
      slug: "loja-nova",
      intervalMinutes: 5,
    };
    const attempts = [
      client.get("/api/clients"),
      client.post("/api/clients").send({ name: "Novo" }),
      client.post(`/api/clients/${mine.clientId}/users`).send({}),
      client.post("/api/sites").send(site),
      client.put(`/api/sites/${mine.siteId}`).send(site),
      client.delete(`/api/sites/${mine.siteId}`),
      client.put(`/api/tickets/${mine.ticketId}/status`).send({ status: "DONE" }),
    ];
    for (const attempt of attempts) expect((await attempt).status).toBe(403);
  });
});

describe("administrador", () => {
  it("enxerga os dois clientes", async () => {
    await admin.get(`/api/sites/${mine.siteId}`).expect(200);
    await admin.get(`/api/sites/${theirs.siteId}`).expect(200);
    await admin.get(`/api/reports/${theirs.clientId}/2026-11`).expect(200);
    const clients = await admin.get("/api/clients").expect(200);
    const ids = clients.body.map((item: { id: number }) => item.id);
    expect(ids).toEqual(expect.arrayContaining([mine.clientId, theirs.clientId]));
  });

  it("não remove conta de demonstração", async () => {
    const { id } = await createClient();
    const demo = await createUser("CLIENT", id, true);
    await admin.delete(`/api/clients/${id}/users/${demo.id}`).expect(403);
    await admin.delete(`/api/clients/${id}`).expect(403);
  });

  it("acesso removido perde a sessão na hora", async () => {
    const { id } = await createClient();
    const created = await admin
      .post(`/api/clients/${id}/users`)
      .send({ name: "Bia", email: `bia-${id}@teste.example`, password: "senha-da-bia-123" })
      .expect(201);
    const bia = await signIn(created.body.email, "senha-da-bia-123");
    await bia.get("/api/sites").expect(200);

    await admin.delete(`/api/clients/${id}/users/${created.body.id}`).expect(204);
    await bia.get("/api/sites").expect(401);
  });
});

describe("demonstração e uso real no mesmo banco", () => {
  type Customer = typeof mine;
  const site = (clientId: number) => ({
    name: "Loja",
    clientId,
    url: "https://loja.example/",
    slug: `loja-${clientId}`,
    intervalMinutes: 5,
  });

  /** Tudo o que um administrador poderia tentar com o cliente do outro lado. */
  async function expectNoAccess(agent: Agent, own: Customer, other: Customer) {
    const { id: userId } = await createUser("CLIENT", other.clientId);
    const attempts = {
      site: agent.get(`/api/sites/${other.siteId}`),
      "editar site": agent.put(`/api/sites/${other.siteId}`).send(site(own.clientId)),
      "excluir site": agent.delete(`/api/sites/${other.siteId}`),
      chamado: agent.get(`/api/tickets/${other.ticketId}`),
      comentar: agent.post(`/api/tickets/${other.ticketId}/comments`).send({ body: "Oi" }),
      "mudar status": agent
        .put(`/api/tickets/${other.ticketId}/status`)
        .send({ status: "DONE", resolution: "Feito" }),
      relatório: agent.get(`/api/reports/${other.clientId}/2026-11`),
      "renomear cliente": agent.put(`/api/clients/${other.clientId}`).send({ name: "Outro" }),
      "excluir cliente": agent.delete(`/api/clients/${other.clientId}`),
      "criar acesso": agent
        .post(`/api/clients/${other.clientId}/users`)
        .send({ name: "Bia", email: `bia-${userId}@teste.example`, password: "senha-da-bia-123" }),
      "remover acesso": agent.delete(`/api/clients/${other.clientId}/users/${userId}`),
    };
    for (const [name, attempt] of Object.entries(attempts)) {
      expect([name, (await attempt).status]).toEqual([name, 404]);
    }
    const ticket = {
      siteId: other.siteId,
      title: "Chamado indevido",
      description: "Não deveria ser criado",
      priority: "LOW",
    };
    await agent.post("/api/tickets").send(ticket).expect(422);
    await agent.post("/api/sites").send(site(other.clientId)).expect(422);
    // Nem passando um site seu para lá.
    await agent.put(`/api/sites/${own.siteId}`).send(site(other.clientId)).expect(422);

    const lists = [
      ["/api/sites", own.siteId, other.siteId],
      ["/api/tickets", own.ticketId, other.ticketId],
      ["/api/clients", own.clientId, other.clientId],
    ] as const;
    for (const [route, visible, hidden] of lists) {
      const ids = (await agent.get(route).expect(200)).body.map((item: { id: number }) => item.id);
      expect(ids).toContain(visible);
      expect(ids).not.toContain(hidden);
    }
    expect(await prisma.user.count({ where: { id: userId } })).toBe(1);
    expect(await prisma.site.count({ where: { clientId: other.clientId } })).toBe(1);
  }

  let demo: Customer;
  let demoAdmin: Agent;
  beforeAll(async () => {
    // O banco de testes fica entre uma execução e outra, e a demonstração aceita só 10 sites.
    await prisma.site.deleteMany({ where: { client: { isDemo: true } } });
    demo = await createCustomer(true);
    demoAdmin = await signIn((await createUser("ADMIN", null, true)).email);
  });

  it("a conta pública não alcança nada dos clientes de verdade", async () => {
    await expectNoAccess(demoAdmin, demo, theirs);
  });

  it("o administrador de verdade não esbarra na demonstração", async () => {
    await expectNoAccess(admin, theirs, demo);
  });

  it("o que a conta pública cadastra nasce do lado da demonstração", async () => {
    const { name } = await prisma.client.findUniqueOrThrow({ where: { id: theirs.clientId } });
    // O nome já existe do outro lado. Recusar contaria ao visitante quem é cliente.
    const { body } = await demoAdmin.post("/api/clients").send({ name }).expect(201);
    expect(await prisma.client.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({
      isDemo: true,
    });
    await demoAdmin.post("/api/clients").send({ name }).expect(409);
  });

  it("conta pública ligada por engano a um cliente de verdade não vê nada dele", async () => {
    const agent = await signIn((await createUser("CLIENT", mine.clientId, true)).email);
    expect((await agent.get("/api/sites").expect(200)).body).toEqual([]);
    expect((await agent.get("/api/tickets").expect(200)).body).toEqual([]);
    await agent.get(`/api/reports/${mine.clientId}/2026-11`).expect(404);
  });

  it("acesso criado por visitante vê só o cliente dele", async () => {
    const agent = await signIn((await createUser("CLIENT", demo.clientId)).email);
    const { body } = await agent.get("/api/sites").expect(200);
    expect(body.map((item: { id: number }) => item.id)).toEqual([demo.siteId]);
  });
});
