import { describe, expect, it } from "vitest";
import { availabilityPercent, averageResponseMs, overlapSeconds } from "../src/availability";
import { formatDuration } from "../src/format";
import { dayPeriod, localDay, monthPeriod } from "../src/period";

describe("disponibilidade do período", () => {
  it("é a parte das checagens que deu certo", () => {
    expect(availabilityPercent({ total: 200, ok: 199 })).toBe(99.5);
    expect(availabilityPercent({ total: 100, ok: 29 })).toBe(29);
    expect(availabilityPercent({ total: 10, ok: 0 })).toBe(0);
    expect(availabilityPercent({ total: 1440, ok: 1440 })).toBe(100);
  });

  it("nunca mostra 100% quando houve falha", () => {
    expect(availabilityPercent({ total: 43_200, ok: 43_199 })).toBe(99.99);
  });

  it("sem checagem não existe número", () => {
    expect(availabilityPercent({ total: 0, ok: 0 })).toBeNull();
  });

  it("a média de resposta considera só checagens com resposta", () => {
    const totals = { total: 4, ok: 3, responseMsSum: 900, responseCount: 3 };
    expect(averageResponseMs(totals)).toBe(300);
    expect(averageResponseMs({ ...totals, responseMsSum: 0, responseCount: 0 })).toBeNull();
  });
});

describe("tempo fora do ar dentro do período", () => {
  const december = monthPeriod("2026-12");
  const now = new Date("2026-12-23T12:00:00Z");

  it("corta o que ficou fora do mês", () => {
    const incident = {
      startedAt: new Date("2026-12-01T02:30:00Z"),
      endedAt: new Date("2026-12-01T03:10:00Z"),
    };
    // Dezembro começa às 03:00 UTC em São Paulo, então só dez minutos contam.
    expect(overlapSeconds(incident, december, now)).toBe(600);
  });

  it("incidente aberto conta até agora", () => {
    const incident = { startedAt: new Date("2026-12-23T11:00:00Z"), endedAt: null };
    expect(overlapSeconds(incident, december, now)).toBe(3600);
  });

  it("incidente de outro mês não conta", () => {
    const incident = {
      startedAt: new Date("2026-10-01T00:00:00Z"),
      endedAt: new Date("2026-10-02T00:00:00Z"),
    };
    expect(overlapSeconds(incident, december, now)).toBe(0);
  });
});

describe("dias e meses em America/Sao_Paulo", () => {
  it("o mês começa à meia-noite local", () => {
    expect(monthPeriod("2026-12")).toEqual({
      start: new Date("2026-12-01T03:00:00Z"),
      end: new Date("2027-01-01T03:00:00Z"),
    });
  });

  it("22h em São Paulo ainda é o mesmo dia, mesmo já sendo amanhã em UTC", () => {
    expect(localDay(new Date("2026-12-24T01:00:00Z"))).toBe("2026-12-23");
    expect(dayPeriod("2026-12-23").end).toEqual(new Date("2026-12-24T03:00:00Z"));
  });
});

it("duração em linguagem de gente", () => {
  expect([0, 45, 60, 725, 11_100, 187_200].map(formatDuration)).toEqual([
    "0 s",
    "45 s",
    "1 min",
    "12 min",
    "3 h 05 min",
    "2 d 4 h",
  ]);
});
