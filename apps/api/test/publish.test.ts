import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { accounts, simulateCheck, sites } from "@vigiasite/core/demo";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { pendingMigrations, refreshDemo } from "../src/startup";
import { setupApi } from "./helpers";

const webDir = mkdtempSync(path.join(tmpdir(), "vigiasite-"));
mkdirSync(path.join(webDir, "assets"));
writeFileSync(path.join(webDir, "index.html"), "<title>VigiaSite</title>");
writeFileSync(path.join(webDir, "assets/app-123.js"), "1;");
afterAll(() => rmSync(webDir, { recursive: true }));

// Banco só deste arquivo: aqui os testes apagam tudo.
const url = inject("demoDatabaseUrl");
let busy: Promise<void> | undefined;
const { app, prisma, createUser, createClient, createSite, signIn } = setupApi(url, {
  webDir,
  busy: () => busy,
});

beforeEach(async () => {
  busy = undefined;
  await prisma.auditLog.deleteMany();
  await prisma.ticket.deleteMany();
  await prisma.site.deleteMany();
  await prisma.user.deleteMany();
  await prisma.client.deleteMany();
});

describe("painel e API no mesmo endereço", () => {
  it("entrega o index.html em qualquer rota da tela, sem guardar em cache", async () => {
    // /relatorios começa com /r, que é o prefixo do link rastreável.
    for (const route of ["/", "/entrar", "/sites/3", "/relatorios"]) {
      const response = await request(app).get(route).expect(200);
      expect(response.text).toContain("VigiaSite");
      expect(response.headers["cache-control"]).toBe("no-cache");
    }
  });

  it("guarda os assets por um ano, e o que não existe é 404 em vez de HTML", async () => {
    const asset = await request(app).get("/assets/app-123.js").expect(200);
    expect(asset.headers["cache-control"]).toContain("immutable");
    const missing = await request(app).get("/assets/antigo.js").expect(404);
    expect(missing.text).not.toContain("<title>");
  });

  it("não engole a API nem o link rastreável", async () => {
    const api = await request(app).get("/api/sites").expect(401);
    expect(api.body.error.code).toBeTruthy();
    const link = await request(app).get("/r/nao-existe").expect(404);
    expect(link.text).toBe("Link não encontrado.");
  });

  it("a API espera o banco ficar pronto, mas o aviso de vida responde na hora", async () => {
    let finish = () => {};
    busy = new Promise((resolve) => (finish = resolve));
    let answered = false;
    const waiting = request(app)
      .get("/api/sites")
      .then(({ status }) => {
        answered = true;
        return status;
      });
    await request(app).get("/api/health").expect(200, { ok: true });
    expect(answered).toBe(false);
    finish();
    expect(await waiting).toBe(401);
  });
});

describe("limpeza diária da demonstração", () => {
  // 23h50 e 0h10 em São Paulo: vinte minutos, mas outro dia.
  const night = new Date("2026-03-11T02:50:00Z");
  const nextDay = new Date("2026-03-11T03:10:00Z");

  const names = async () =>
    (await prisma.client.findMany({ orderBy: { name: "asc" } })).map(({ name }) => name);

  it("não vê migration pendente em um banco em dia", async () => {
    expect(await pendingMigrations(prisma)).toEqual([]);
  });

  it("não encosta no que é de uso real, nem com o mesmo nome", async () => {
    const own = await prisma.client.create({ data: { name: sites[0].client } });
    const site = await createSite(own.id);
    const admin = await createUser("ADMIN");
    const customer = await createUser("CLIENT", own.id);
    const ticket = await prisma.ticket.create({
      data: { clientId: own.id, siteId: site.id, title: "De verdade", description: "Oi" },
    });
    const entry = { actorName: "Alguém", entity: "ticket", entityId: ticket.id };
    await prisma.auditLog.create({ data: { ...entry, action: "a", actorId: admin.id } });
    await prisma.auditLog.create({ data: { ...entry, action: "b", actorId: customer.id } });
    await prisma.auditLog.create({ data: { ...entry, action: "c" } });
    const snapshot = async () => ({
      client: await prisma.client.findUnique({ where: { id: own.id } }),
      site: await prisma.site.findUnique({ where: { id: site.id } }),
      users: await prisma.user.findMany({ where: { isDemo: false } }),
      tickets: await prisma.ticket.findMany({ where: { clientId: own.id } }),
      log: await prisma.auditLog.findMany({ where: { entityId: ticket.id, entity: "ticket" } }),
    });
    const before = await snapshot();

    expect(await refreshDemo(url, night)).toBe("filled");
    expect(await refreshDemo(url, nextDay)).toBe("reset");
    expect(await snapshot()).toEqual(before);
    expect(await prisma.site.count()).toBe(sites.length + 1);
  });

  it("devolve a conta pública ao cliente de demonstração", async () => {
    const own = await createClient();
    const { password: _password, ...account } = accounts[1];
    await prisma.user.create({
      data: { ...account, clientId: own.id, isDemo: true, passwordHash: "x", createdAt: night },
    });
    await refreshDemo(url, night);
    const { client } = await prisma.user.findUniqueOrThrow({
      where: { email: account.email },
      include: { client: true },
    });
    expect(client!.isDemo).toBe(true);
  });

  it("dois processos ligando juntos montam uma vez só", async () => {
    const results = await Promise.all([refreshDemo(url, night), refreshDemo(url, night)]);
    expect(results.sort()).toEqual(["filled", "skipped"]);
    expect(await prisma.site.count()).toBe(sites.length);
    expect(await prisma.user.count()).toBe(accounts.length);
  });

  it("no dia seguinte, apaga tudo o que o visitante deixou e monta outra igual", async () => {
    await refreshDemo(url, night);
    const picture = async () => ({
      clients: await names(),
      sites: (await prisma.site.findMany({ orderBy: { slug: "asc" } })).map(({ slug }) => slug),
      tickets: await prisma.ticket.count(),
      users: await prisma.user.count(),
      log: await prisma.auditLog.count(),
    });
    const original = await picture();

    // O visitante muda o nome de um cliente e cadastra outras coisas.
    const first = await prisma.client.findFirstOrThrow();
    await prisma.client.update({ where: { id: first.id }, data: { name: "Outro nome" } });
    const visitor = await createClient(true);
    await createUser("CLIENT", visitor.id);
    const author = await createUser("CLIENT", first.id);
    await createSite(visitor.id);
    const { id: entityId } = await prisma.ticket.create({
      data: { clientId: visitor.id, title: "Do visitante", description: "Oi" },
    });
    const entry = { actorName: "Visitante", entity: "ticket", entityId };
    await prisma.auditLog.create({ data: { ...entry, action: "a", actorId: author.id } });
    await prisma.auditLog.create({ data: { ...entry, action: "b" } });

    // No mesmo dia nada some, e o cliente com nome trocado não ganha uma cópia.
    const changed = await picture();
    expect(await refreshDemo(url, night)).toBe("filled");
    expect(await picture()).toEqual(changed);

    expect(await refreshDemo(url, nextDay)).toBe("reset");
    expect(await picture()).toEqual(original);
    expect(await prisma.auditLog.count({ where: { actorName: "Visitante" } })).toBe(0);
    expect(await refreshDemo(url, nextDay)).toBe("filled");
  });

  it("escreve 30 dias de histórico com os incidentes que as checagens mostram", async () => {
    await refreshDemo(url, nextDay);
    const saved = await prisma.site.findMany({
      include: { checks: { orderBy: { checkedAt: "asc" } }, incidents: true },
    });
    for (const site of saved) {
      expect(site.checks).toHaveLength((30 * 24 * 60) / site.intervalMinutes);
      const expected = [];
      for (const [index, check] of site.checks.entries()) {
        if (check.ok || site.checks[index - 1]?.ok === false) continue;
        const end = site.checks.slice(index).find(({ ok }) => ok);
        expected.push([check.checkedAt, end?.checkedAt ?? null, check.error]);
      }
      const found = site.incidents.map((item) => [item.startedAt, item.endedAt, item.error]);
      expect(found).toEqual(expected);
    }
    // Um site sem queda e pelo menos um com queda na última semana.
    const weekAgo = nextDay.getTime() - 7 * 86_400_000;
    expect(saved.some((site) => site.incidents.length === 0)).toBe(true);
    expect(saved.flatMap((s) => s.incidents).some((i) => i.startedAt.getTime() > weekAgo)).toBe(
      true,
    );
  });

  it("montada no meio de uma queda, mostra o site fora do ar", async () => {
    const example = sites.find((site) => site.outage)!;
    const minute = 60_000;
    let now = nextDay.getTime();
    while (simulateCheck(example.url, new Date(now))!.ok) now += minute;
    now += 3 * example.intervalMinutes * minute;

    await refreshDemo(url, new Date(now));
    const site = await prisma.site.findUniqueOrThrow({
      where: { slug: example.slug },
      include: { incidents: { where: { endedAt: null } } },
    });
    expect(site).toMatchObject({ status: "DOWN", consecutiveFailures: 3 });
    expect(site.incidents).toHaveLength(1);
    expect(site.incidents[0]!.startedAt).toEqual(site.firstFailureAt);
  });
});

describe("o que a conta pública pode fazer", () => {
  const offered = async () =>
    (await request(app).get("/api/auth/demo-accounts").expect(200)).body as {
      email: string;
      password: string;
    }[];
  const signInAsDemo = async () => {
    await refreshDemo(url);
    const [admin] = await offered();
    return signIn(admin!.email, admin!.password);
  };
  const form = async (data: object = {}) => ({
    name: "Padaria",
    clientId: (await prisma.client.findFirstOrThrow({ where: { isDemo: true } })).id,
    url: "https://padaria.example",
    slug: "padaria",
    intervalMinutes: 5,
    ...data,
  });

  it("a tela de login só oferece as contas quando há demonstração montada", async () => {
    await createUser("ADMIN");
    await createUser("CLIENT", (await createClient()).id, true);
    expect(await offered()).toEqual([]);
    await refreshDemo(url);
    expect((await offered()).map(({ email }) => email)).toEqual(accounts.map((a) => a.email));
  });

  it("os sites de verdade não contam no limite de 10", async () => {
    const own = await createClient();
    for (let count = 0; count < 10; count++) await createSite(own.id);
    const agent = await signInAsDemo();
    await agent
      .post("/api/sites")
      .send(await form())
      .expect(201);
  });

  it("não altera nem exclui os sites de exemplo, mas mexe nos que cadastrou", async () => {
    const agent = await signInAsDemo();
    const example = await prisma.site.findUniqueOrThrow({ where: { slug: sites[0].slug } });
    await agent
      .put(`/api/sites/${example.id}`)
      .send(await form())
      .expect(403);
    await agent.delete(`/api/sites/${example.id}`).expect(403);
    const view = { editable: false, simulated: true };
    expect((await agent.get(`/api/sites/${example.id}`)).body).toMatchObject(view);

    const { id } = (
      await agent
        .post("/api/sites")
        .send(await form())
        .expect(201)
    ).body;
    const own = { editable: true, simulated: false };
    expect((await agent.get(`/api/sites/${id}`)).body).toMatchObject(own);
    await agent
      .put(`/api/sites/${id}`)
      .send(await form({ name: "Outra" }))
      .expect(200);
    await agent.delete(`/api/sites/${id}`).expect(204);
  });

  it("não cadastra WhatsApp nem passa de 10 sites", async () => {
    const agent = await signInAsDemo();
    const whatsapp = await agent
      .post("/api/sites")
      .send(await form({ whatsappNumber: "(11) 91234-5678" }))
      .expect(422);
    expect(whatsapp.body.error.fields.whatsappNumber).toBeTruthy();

    for (let count = sites.length; count < 10; count++) {
      const site = await form({ slug: `padaria-${count}` });
      await agent.post("/api/sites").send(site).expect(201);
    }
    await agent
      .post("/api/sites")
      .send(await form())
      .expect(409);
  });
});
