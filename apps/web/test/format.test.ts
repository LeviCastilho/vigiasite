import { describe, expect, it } from "vitest";
import { currentMonth, daysUntil, formatAgo, formatMonth, formatPercent } from "../src/lib/format";

describe("formatação", () => {
  it("porcentagem em português e sem inventar número", () => {
    expect(formatPercent(99.98)).toBe("99,98%");
    expect(formatPercent(100)).toBe("100%");
    expect(formatPercent(null)).toBe("Sem dados");
  });

  it("tempo passado em linguagem curta", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    const ago = (seconds: number) =>
      formatAgo(new Date(now - seconds * 1000).toISOString(), now).replaceAll("\u00a0", " ");
    expect([5, 300, 7200, 86_400, 200_000].map(ago)).toEqual([
      "há 5 s",
      "há 5 min",
      "há 2 h",
      "há 1 dia",
      "há 2 dias",
    ]);
  });

  it("o mês vira à meia-noite de São Paulo, não de UTC", () => {
    expect(currentMonth(new Date("2027-01-01T02:59:00Z"))).toBe("2026-12");
    expect(currentMonth(new Date("2027-01-01T03:00:00Z"))).toBe("2027-01");
    expect(formatMonth("2026-12")).toBe("dezembro de 2026");
  });

  it("certificado vencido fica negativo", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    expect(daysUntil("2026-12-25T12:00:00Z", now)).toBe(2);
    expect(daysUntil("2026-12-23T11:00:00Z", now)).toBe(-1);
  });
});
