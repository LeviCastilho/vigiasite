import { beforeAll, describe, expect, it } from "vitest";
import { setupApi } from "./helpers";

const { prisma, createClient, createSite, createUser, signIn } = setupApi();
type Agent = Awaited<ReturnType<typeof signIn>>;
let admin: Agent;
let client: Agent;
let clientId: number;
let siteId: number;

beforeAll(async () => {
  clientId = (await createClient()).id;
  siteId = (await createSite(clientId, { whatsappNumber: "5511912345678" })).id;
  admin = await signIn((await createUser("ADMIN")).email);
  client = await signIn((await createUser("CLIENT", clientId)).email);
});

async function openTicket() {
  const response = await client
    .post("/api/tickets")
    .send({
      siteId,
      title: "Trocar o telefone",
      description: "O número do rodapé mudou",
      priority: "HIGH",
    })
    .expect(201);
  return response.body.id as number;
}

describe("chamado", () => {
  it("abre, conversa, muda de status e guarda quem mudou", async () => {
    const id = await openTicket();
    await client.post(`/api/tickets/${id}/comments`).send({ body: "É o 1234" }).expect(201);
    await admin.post(`/api/tickets/${id}/comments`).send({ body: "Já troco" }).expect(201);
    await admin.put(`/api/tickets/${id}/status`).send({ status: "IN_PROGRESS" }).expect(204);
    await admin
      .put(`/api/tickets/${id}/status`)
      .send({ status: "DONE", resolution: "Telefone trocado no rodapé." })
      .expect(204);

    const { body } = await client.get(`/api/tickets/${id}`).expect(200);
    expect(body).toMatchObject({
      status: "DONE",
      openedBy: "Caio Cliente",
      resolution: "Telefone trocado no rodapé.",
    });
    expect(body.closedAt).toBeTruthy();
    expect(body.thread.map((item: { author: string }) => item.author)).toEqual([
      "Caio Cliente",
      "Ana Admin",
    ]);
    expect(body.history).toMatchObject([
      { actor: "Ana Admin", from: "OPEN", to: "IN_PROGRESS" },
      { actor: "Ana Admin", from: "IN_PROGRESS", to: "DONE" },
    ]);
  });

  it("reabrir tira o chamado da lista de concluídos", async () => {
    const id = await openTicket();
    await admin.put(`/api/tickets/${id}/status`).send({ status: "DONE" }).expect(204);
    await admin.put(`/api/tickets/${id}/status`).send({ status: "OPEN" }).expect(204);
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    expect(ticket).toMatchObject({ status: "OPEN", closedAt: null, resolution: null });
  });

  it("status repetido não cria histórico", async () => {
    const id = await openTicket();
    await admin.put(`/api/tickets/${id}/status`).send({ status: "OPEN" }).expect(409);
    const { body } = await admin.get(`/api/tickets/${id}`);
    expect(body.history).toEqual([]);
  });
});

describe("relatório mensal", () => {
  it("soma dado bruto e resumo, corta incidentes no mês e lista os ajustes", async () => {
    const { id } = await createClient();
    const site = await createSite(id, { whatsappNumber: "5511912345678" });
    await prisma.dailySummary.create({
      data: {
        siteId: site.id,
        day: new Date("2026-10-05"),
        totalChecks: 90,
        okChecks: 89,
        responseMsSum: 8900,
        responseCount: 89,
      },
    });
    await prisma.check.createMany({
      data: Array.from({ length: 10 }, (_, minute) => ({
        siteId: site.id,
        checkedAt: new Date(Date.UTC(2026, 9, 20, 12, minute)),
        ok: true,
        responseMs: 200,
      })),
    });
    // Checagem de 31/10 às 23h em São Paulo, que em UTC já é novembro.
    await prisma.check.create({
      data: { siteId: site.id, checkedAt: new Date("2026-11-01T02:00:00Z"), ok: false },
    });
    // Começou em setembro e entrou 10 minutos em outubro.
    await prisma.incident.create({
      data: {
        siteId: site.id,
        startedAt: new Date("2026-10-01T02:00:00Z"),
        endedAt: new Date("2026-10-01T03:10:00Z"),
        durationSeconds: 4200,
        error: "Certificado SSL vencido",
        openSlot: null,
      },
    });
    await prisma.clickEvent.createMany({
      data: [
        { siteId: site.id, clickedAt: new Date("2026-10-10T12:00:00Z") },
        { siteId: site.id, clickedAt: new Date("2026-10-11T12:00:00Z") },
        { siteId: site.id, clickedAt: new Date("2026-11-10T12:00:00Z") },
      ],
    });
    const ticket = { clientId: id, siteId: site.id, description: "Descrição do ajuste" };
    await prisma.ticket.createMany({
      data: [
        {
          ...ticket,
          title: "Trocar o telefone",
          status: "DONE",
          resolution: "Trocado",
          closedAt: new Date("2026-10-15T12:00:00Z"),
        },
        {
          ...ticket,
          title: "Outro mês",
          status: "DONE",
          closedAt: new Date("2026-11-15T12:00:00Z"),
        },
        { ...ticket, title: "Ainda aberto" },
      ],
    });

    const { body } = await admin.get(`/api/reports/${id}/2026-10`).expect(200);
    expect(body).toMatchObject({
      month: "2026-10",
      partial: false,
      totals: {
        // 99 boas em 101.
        availability: 98.01,
        // (8900 + 2000) / 99
        averageResponseMs: 110,
        incidents: 1,
        downtimeSeconds: 600,
        whatsappClicks: 2,
      },
      adjustments: [{ title: "Trocar o telefone", resolution: "Trocado", siteName: "Loja" }],
    });
    expect(body.adjustments).toHaveLength(1);
  });

  it("recusa mês que ainda não começou e formato inválido", async () => {
    await admin.get(`/api/reports/${clientId}/2099-01`).expect(422);
    await admin.get(`/api/reports/${clientId}/2026-13`).expect(422);
  });
});
