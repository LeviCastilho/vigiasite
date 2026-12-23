import { randomUUID } from "node:crypto";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { setupApi } from "./helpers";

const { app, prisma, createClient, createSite, createUser, signIn } = setupApi();
let admin: Awaited<ReturnType<typeof signIn>>;
let clientId: number;

beforeAll(async () => {
  const user = await createUser("ADMIN");
  admin = await signIn(user.email);
  clientId = (await createClient()).id;
});

const form = (data: object = {}) => ({
  name: "Padaria",
  clientId,
  url: "https://padaria.example",
  slug: randomUUID(),
  intervalMinutes: 5,
  ...data,
});

describe("cadastro de site", () => {
  it("salva, normaliza o WhatsApp e entra na fila de checagem", async () => {
    const response = await admin
      .post("/api/sites")
      .send(form({ whatsappNumber: "(11) 91234-5678" }))
      .expect(201);
    const site = await prisma.site.findUniqueOrThrow({ where: { id: response.body.id } });
    expect(site).toMatchObject({
      url: "https://padaria.example/",
      status: "PENDING",
      whatsappNumber: "5511912345678",
    });
    expect(site.nextCheckAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it.each([
    ["localhost", "http://localhost:3000"],
    ["IP privado", "http://192.168.0.1/"],
    ["metadados de nuvem", "http://169.254.169.254/latest/meta-data/"],
    ["domínio que resolve para IP privado", "https://disfarcado.example/"],
    ["esquema inválido", "file:///etc/passwd"],
    ["domínio que não existe", "https://nao-existe.example/"],
  ])("recusa %s", async (_name, url) => {
    const slug = randomUUID();
    const response = await admin.post("/api/sites").send(form({ url, slug })).expect(422);
    expect(response.body.error.fields.url).toBeTruthy();
    expect(await prisma.site.count({ where: { slug } })).toBe(0);
  });

  it("a mesma validação vale para editar", async () => {
    const site = await createSite(clientId);
    await admin
      .put(`/api/sites/${site.id}`)
      .send(form({ url: "http://127.0.0.1/" }))
      .expect(422);
    const saved = await prisma.site.findUniqueOrThrow({ where: { id: site.id } });
    expect(saved.url).toBe(site.url);
  });

  it("aceita só intervalo de 1, 5 ou 15 minutos", async () => {
    const response = await admin
      .post("/api/sites")
      .send(form({ intervalMinutes: 2 }))
      .expect(422);
    expect(response.body.error.fields).toEqual({ intervalMinutes: "Escolha 1, 5 ou 15 minutos." });
  });
});

describe("números do painel", () => {
  it("disponibilidade, média e fatias vêm das checagens do período", async () => {
    const site = await createSite(clientId);
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    await prisma.check.createMany({
      data: [
        { siteId: site.id, checkedAt: minutesAgo(1), ok: true, responseMs: 100 },
        { siteId: site.id, checkedAt: minutesAgo(200), ok: true, responseMs: 300 },
        { siteId: site.id, checkedAt: minutesAgo(400), ok: false },
        // Fora das últimas 24 horas, dentro dos 7 dias.
        { siteId: site.id, checkedAt: minutesAgo(3 * 24 * 60), ok: false },
      ],
    });

    const day = await admin.get(`/api/sites/${site.id}?period=24h`).expect(200);
    expect(day.body).toMatchObject({ availability: 66.66, averageResponseMs: 200 });
    expect(day.body.segments).toHaveLength(24);
    expect(day.body.segments.at(-1).total).toBeGreaterThanOrEqual(1);
    expect(day.body.series).toHaveLength(96);

    const week = await admin.get(`/api/sites/${site.id}?period=7d`).expect(200);
    expect(week.body.availability).toBe(50);
  });

  it("sem checagem, diz que não há dado em vez de inventar 0% ou 100%", async () => {
    const site = await createSite(clientId);
    const response = await admin.get(`/api/sites/${site.id}`).expect(200);
    expect(response.body).toMatchObject({
      status: "PENDING",
      availability: null,
      averageResponseMs: null,
      incidents: [],
    });
  });
});

describe("link rastreável do WhatsApp", () => {
  it("conta o clique, redireciona e não guarda nada do visitante", async () => {
    const site = await createSite(clientId, { whatsappNumber: "5511912345678" });
    const response = await request(app)
      .get(`/r/${site.slug}?url=https://malicioso.example`)
      .set("User-Agent", "Navegador do visitante")
      .expect(302);

    expect(response.headers.location).toBe("https://wa.me/5511912345678");
    const clicks = await prisma.clickEvent.findMany({ where: { siteId: site.id } });
    expect(clicks).toHaveLength(1);
    expect(Object.keys(clicks[0]!).sort()).toEqual(["clickedAt", "id", "siteId"]);
  });

  it("acima do limite deixa de contar, mas não perde o visitante", async () => {
    const site = await createSite(clientId, { whatsappNumber: "5511912345678" });
    for (let click = 0; click < 25; click++) {
      await request(app).get(`/r/${site.slug}`).expect(302);
    }
    const counted = await prisma.clickEvent.count({ where: { siteId: site.id } });
    expect(counted).toBeGreaterThan(0);
    expect(counted).toBeLessThanOrEqual(20);
  });

  it("apelido desconhecido ou site sem WhatsApp não redireciona", async () => {
    const site = await createSite(clientId);
    await request(app).get(`/r/${site.slug}`).expect(404);
    await request(app).get("/r/nao-existe").expect(404);
  });
});
