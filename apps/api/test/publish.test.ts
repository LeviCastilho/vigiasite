import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { accounts, sites } from "@vigiasite/core/demo";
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
const { app, prisma, createUser, createClient, signIn } = setupApi(url, {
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

  it("não encosta em banco de uso real", async () => {
    const client = await createClient();
    expect(await refreshDemo(url, night)).toBe("skipped");
    await createUser("ADMIN");
    await createUser("CLIENT", client.id, true);
    expect(await refreshDemo(url, nextDay)).toBe("skipped");
    expect(await prisma.site.count()).toBe(0);
    expect(await prisma.client.count()).toBe(1);
  });

  it("dois processos ligando juntos montam uma vez só", async () => {
    const results = await Promise.all([refreshDemo(url, night), refreshDemo(url, night)]);
    expect(results.sort()).toEqual(["filled", "skipped"]);
    expect(await prisma.site.count()).toBe(sites.length);
    expect(await prisma.user.count()).toBe(accounts.length);
  });

  it("apaga o que o visitante deixou e mantém as medições reais", async () => {
    await refreshDemo(url, night);
    const original = { names: await names(), tickets: await prisma.ticket.count() };
    const example = await prisma.site.findUniqueOrThrow({ where: { slug: "castilloexp" } });
    await prisma.check.create({ data: { siteId: example.id, checkedAt: night, ok: true } });

    // O visitante troca os nomes dos dois clientes entre si e cadastra outras coisas.
    const [first, second] = await prisma.client.findMany({ orderBy: { name: "asc" } });
    await prisma.client.update({ where: { id: first!.id }, data: { name: "x" } });
    await prisma.client.update({ where: { id: second!.id }, data: { name: first!.name } });
    await prisma.client.update({ where: { id: first!.id }, data: { name: second!.name } });
    const visitor = await createClient();
    await createUser("CLIENT", visitor.id);
    await createUser("CLIENT", first!.id);
    await prisma.site.create({
      data: {
        clientId: visitor.id,
        name: "Do visitante",
        url: "https://visitante.example/",
        slug: "visitante",
        intervalMinutes: 1,
      },
    });
    await prisma.ticket.create({
      data: { clientId: visitor.id, title: "Do visitante", description: "Oi" },
    });

    // No mesmo dia nada some, e cliente com nome trocado não ganha uma cópia.
    expect(await refreshDemo(url, night)).toBe("filled");
    expect(await prisma.client.count()).toBe(3);
    expect(await prisma.site.count()).toBe(sites.length + 1);

    expect(await refreshDemo(url, nextDay)).toBe("reset");
    expect(await names()).toEqual(original.names);
    expect(await prisma.site.count()).toBe(sites.length);
    expect(await prisma.user.count()).toBe(accounts.length);
    expect(await prisma.ticket.count()).toBe(original.tickets);
    expect(await prisma.ticket.count({ where: { title: "Do visitante" } })).toBe(0);
    expect(await prisma.check.count({ where: { siteId: example.id } })).toBe(1);
    const { client } = await prisma.site.findUniqueOrThrow({
      where: { slug: "castilloexp" },
      include: { client: true },
    });
    expect(client).toMatchObject({ id: example.clientId, name: "Cliente de demonstração" });

    expect(await refreshDemo(url, nextDay)).toBe("filled");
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
    clientId: (await prisma.client.findFirstOrThrow()).id,
    url: "https://padaria.example",
    slug: "padaria",
    intervalMinutes: 5,
    ...data,
  });

  it("a tela de login só oferece as contas em uma demonstração", async () => {
    expect(await offered()).toEqual([]);
    await refreshDemo(url);
    expect((await offered()).map(({ email }) => email)).toEqual(accounts.map((a) => a.email));
    await createUser("ADMIN");
    expect(await offered()).toEqual([]);
  });

  it("não altera nem exclui os sites de exemplo, mas mexe nos que cadastrou", async () => {
    const agent = await signInAsDemo();
    const example = await prisma.site.findUniqueOrThrow({ where: { slug: "castilloexp" } });
    await agent
      .put(`/api/sites/${example.id}`)
      .send(await form())
      .expect(403);
    await agent.delete(`/api/sites/${example.id}`).expect(403);
    expect((await agent.get(`/api/sites/${example.id}`)).body.editable).toBe(false);

    const { id } = (
      await agent
        .post("/api/sites")
        .send(await form())
        .expect(201)
    ).body;
    expect((await agent.get(`/api/sites/${id}`)).body.editable).toBe(true);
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
