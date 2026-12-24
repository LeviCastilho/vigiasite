import { randomUUID } from "node:crypto";
import { createPrisma, type PrismaClient } from "@vigiasite/core";
import { simulateCheck, sites } from "@vigiasite/core/demo";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { sendPendingAlerts, type AlertChannel } from "../src/alerts";
import type { CheckResult } from "../src/http-check";
import { runWorker } from "../src/loop";
import { claimDueSites, recordCheck } from "../src/monitor";
import { summarizeOldChecks } from "../src/retention";

let prisma: PrismaClient;
let clientId: number;

const up: CheckResult = {
  ok: true,
  statusCode: 200,
  responseMs: 120,
  sslExpiresAt: null,
  error: null,
};
const down: CheckResult = {
  ok: false,
  statusCode: null,
  responseMs: null,
  sslExpiresAt: null,
  error: "O servidor recusou a conexão",
};

beforeAll(async () => {
  prisma = createPrisma(inject("databaseUrl"));
  await prisma.site.deleteMany();
  const client = await prisma.client.create({ data: { name: `Cliente ${randomUUID()}` } });
  clientId = client.id;
});

beforeEach(() => prisma.site.deleteMany());
afterAll(() => prisma.$disconnect());

function createSite(nextCheckAt = new Date(0)) {
  return prisma.site.create({
    data: {
      clientId,
      name: "Loja",
      url: "https://loja.example/",
      slug: randomUUID(),
      intervalMinutes: 1,
      nextCheckAt,
    },
  });
}

/** Reserva o site, grava o resultado e dispara os avisos, como o worker faz. */
async function round(siteId: number, result: CheckResult, at: Date, channels: AlertChannel[] = []) {
  await prisma.site.update({ where: { id: siteId }, data: { nextCheckAt: at } });
  const [claimed] = await claimDueSites(prisma, 1, at);
  await recordCheck(prisma, claimed!, result, at);
  await sendPendingAlerts(prisma, siteId, channels);
}

const minute = (value: number) => new Date(Date.UTC(2026, 11, 23, 12, value));

describe("reserva da checagem", () => {
  it("dois workers ao mesmo tempo nunca pegam o mesmo site", async () => {
    await Promise.all(Array.from({ length: 6 }, () => createSite()));
    const other = createPrisma(inject("databaseUrl"));

    const batches = await Promise.all([
      claimDueSites(prisma, 10),
      claimDueSites(other, 10),
      claimDueSites(prisma, 10),
      claimDueSites(other, 10),
    ]);
    await other.$disconnect();

    const ids = batches.flat().map((site) => site.id);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
  });

  it("se o worker cair no meio, o site só volta depois que a reserva vence", async () => {
    await createSite();
    const start = new Date();
    const later = (seconds: number) => new Date(start.getTime() + seconds * 1000);

    expect(await claimDueSites(prisma, 1, start)).toHaveLength(1);
    expect(await claimDueSites(prisma, 1, later(30))).toHaveLength(0);
    expect(await claimDueSites(prisma, 1, later(61))).toHaveLength(1);
  });

  it("descarta o resultado de quem perdeu a reserva", async () => {
    const site = await createSite();
    const [late] = await claimDueSites(prisma, 1, minute(0));
    const [current] = await claimDueSites(prisma, 1, minute(2));

    expect(await recordCheck(prisma, late!, down, minute(2))).toBe(false);
    expect(await recordCheck(prisma, current!, up, minute(2))).toBe(true);
    expect(await prisma.check.count({ where: { siteId: site.id } })).toBe(1);
  });

  it("marca a próxima checagem de acordo com o intervalo", async () => {
    const site = await createSite();
    await round(site.id, up, minute(0));
    const saved = await prisma.site.findUniqueOrThrow({ where: { id: site.id } });
    expect(saved).toMatchObject({ status: "UP", nextCheckAt: minute(1), lockToken: null });
    expect(await claimDueSites(prisma, 1, new Date(minute(1).getTime() - 1000))).toHaveLength(0);
    expect(await claimDueSites(prisma, 1, minute(1))).toHaveLength(1);
  });
});

describe("incidente e alertas", () => {
  it("abre com duas falhas, avisa uma vez, fecha na recuperação e avisa uma vez", async () => {
    const site = await createSite();
    const send = vi.fn(async () => {});
    const channels = [{ name: "teste", send }];

    await round(site.id, down, minute(0), channels);
    expect(await prisma.incident.count({ where: { siteId: site.id } })).toBe(0);
    expect(send).not.toHaveBeenCalled();

    for (const value of [1, 2, 3]) await round(site.id, down, minute(value), channels);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({ subject: "Loja está fora do ar" }),
    );
    expect(await prisma.site.findUnique({ where: { id: site.id } })).toMatchObject({
      status: "DOWN",
    });

    for (const value of [4, 5]) await round(site.id, up, minute(value), channels);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith({
      subject: "Loja voltou ao ar",
      text: expect.stringContaining("4 min"),
    });

    const incidents = await prisma.incident.findMany({ where: { siteId: site.id } });
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({
      startedAt: minute(0),
      endedAt: minute(4),
      durationSeconds: 240,
      error: "O servidor recusou a conexão",
    });
  });

  it("dois processos avisando ao mesmo tempo enviam um aviso só", async () => {
    const site = await createSite();
    await prisma.incident.create({
      data: { siteId: site.id, startedAt: minute(0), error: "Certificado SSL vencido" },
    });
    const send = vi.fn(async () => {});
    const channels = [{ name: "teste", send }];

    await Promise.all(
      Array.from({ length: 5 }, () => sendPendingAlerts(prisma, site.id, channels)),
    );
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("se todos os canais falharem, tenta de novo na checagem seguinte", async () => {
    const site = await createSite();
    const send = vi.fn<AlertChannel["send"]>().mockRejectedValueOnce(new Error("SMTP fora"));
    const channels = [{ name: "teste", send }];

    for (const value of [0, 1, 2, 3]) await round(site.id, down, minute(value), channels);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("site da demonstração não manda aviso para ninguém", async () => {
    const client = await prisma.client.create({
      data: { name: `Cliente ${randomUUID()}`, isDemo: true },
    });
    const site = await createSite();
    await prisma.site.update({ where: { id: site.id }, data: { clientId: client.id } });
    const send = vi.fn(async () => {});

    for (const value of [0, 1, 2, 3]) {
      await round(site.id, down, minute(value), [{ name: "teste", send }]);
    }
    expect(await prisma.incident.count({ where: { siteId: site.id } })).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });

  it("o banco recusa um segundo incidente aberto no mesmo site", async () => {
    const site = await createSite();
    const incident = { siteId: site.id, startedAt: minute(0), error: "teste" };
    await prisma.incident.create({ data: incident });
    await expect(prisma.incident.create({ data: incident })).rejects.toThrow();
  });
});

describe("site fictício", () => {
  it("o worker grava a medição simulada em vez de procurar o domínio", async () => {
    const [example] = sites;
    const { id } = await createSite();
    await prisma.site.update({ where: { id }, data: { url: example.url } });

    const stop = new AbortController();
    const running = runWorker(
      prisma,
      { DATABASE_URL: "", SMTP_PORT: 587, RETENTION_DAYS: 30 },
      stop.signal,
    );
    const check = await vi.waitFor(() => prisma.check.findFirstOrThrow({ where: { siteId: id } }));
    stop.abort();
    await running;

    const { sslExpiresAt, ...measured } = simulateCheck(example.url, check.checkedAt)!;
    expect(check).toMatchObject(measured);
    const site = await prisma.site.findUniqueOrThrow({ where: { id } });
    if (measured.ok) expect(site.sslExpiresAt).toEqual(sslExpiresAt);
  });
});

describe("retenção", () => {
  it("troca dias antigos por resumo sem perder os totais", async () => {
    const site = await createSite();
    const old = (value: string, result: CheckResult) => ({
      siteId: site.id,
      checkedAt: new Date(value),
      ok: result.ok,
      responseMs: result.responseMs,
    });
    await prisma.check.createMany({
      data: [
        // 02:00 UTC ainda é 10/11 em São Paulo.
        old("2026-11-11T02:00:00Z", up),
        old("2026-11-10T15:00:00Z", down),
        old("2026-11-11T15:00:00Z", { ...up, responseMs: 300 }),
        old("2026-12-20T15:00:00Z", up),
      ],
    });

    const now = new Date("2026-12-23T12:00:00Z");
    expect(await summarizeOldChecks(prisma, 30, now)).toEqual({ days: 2, checks: 3 });
    expect(await summarizeOldChecks(prisma, 30, now)).toEqual({ days: 0, checks: 0 });

    expect(await prisma.check.count({ where: { siteId: site.id } })).toBe(1);
    const summaries = await prisma.dailySummary.findMany({
      where: { siteId: site.id },
      orderBy: { day: "asc" },
      omit: { siteId: true },
    });
    expect(summaries).toEqual([
      {
        day: new Date("2026-11-10"),
        totalChecks: 2,
        okChecks: 1,
        responseMsSum: 120,
        responseCount: 1,
      },
      {
        day: new Date("2026-11-11"),
        totalChecks: 1,
        okChecks: 1,
        responseMsSum: 300,
        responseCount: 1,
      },
    ]);
  });
});
