import { describe, expect, it } from "vitest";
import { simulateCheck, sites } from "../prisma/simulated-sites";

const at = new Date("2026-12-23T18:00:00Z");

describe("medição simulada", () => {
  it("só existe para os sites fictícios, que nunca são endereços de verdade", () => {
    expect(simulateCheck("https://castilloexp.com/", at)).toBeUndefined();
    for (const { url } of sites) {
      expect(new URL(url).hostname).toMatch(/\.example$/);
      expect(simulateCheck(url, at)).toBeDefined();
    }
  });

  it("no mesmo instante dá sempre o mesmo resultado", () => {
    for (const { url } of sites) expect(simulateCheck(url, at)).toEqual(simulateCheck(url, at));
  });

  it("cai só no horário combinado, de tantos em tantos dias", () => {
    for (const { url, outage } of sites) {
      const downMinutes = Array.from({ length: 60 * 24 * 60 }, (_, minute) => {
        const moment = new Date(at.getTime() + minute * 60_000);
        return simulateCheck(url, moment)!.ok ? 0 : 1;
      }).reduce<number>((sum, value) => sum + value, 0);
      const times = outage ? downMinutes / outage.minutes : 0;
      expect(times).toBeGreaterThanOrEqual(outage ? Math.floor(60 / outage.everyDays) : 0);
      expect(times).toBeLessThanOrEqual(outage ? Math.ceil(60 / outage.everyDays) : 0);
    }
  });
});
