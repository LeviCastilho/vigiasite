import { describe, expect, it } from "vitest";
import { applyCheck, type SiteHealth } from "../src/incident-rule";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 12, minute));
const healthy: SiteHealth = {
  consecutiveFailures: 0,
  firstFailureAt: null,
  hasOpenIncident: false,
};

describe("regra de incidente", () => {
  it("uma falha isolada não abre incidente", () => {
    expect(applyCheck(healthy, { ok: false, checkedAt: at(0) })).toEqual({
      consecutiveFailures: 1,
      firstFailureAt: at(0),
      incident: "none",
    });
  });

  it("a segunda falha seguida abre, contando desde a primeira", () => {
    const health = { ...healthy, consecutiveFailures: 1, firstFailureAt: at(0) };
    expect(applyCheck(health, { ok: false, checkedAt: at(1) })).toEqual({
      consecutiveFailures: 2,
      firstFailureAt: at(0),
      incident: "open",
    });
  });

  it("com incidente aberto, novas falhas não abrem outro", () => {
    const health = { consecutiveFailures: 2, firstFailureAt: at(0), hasOpenIncident: true };
    expect(applyCheck(health, { ok: false, checkedAt: at(2) }).incident).toBe("none");
  });

  it("a primeira checagem boa fecha o incidente e zera a contagem", () => {
    const health = { consecutiveFailures: 5, firstFailureAt: at(0), hasOpenIncident: true };
    expect(applyCheck(health, { ok: true, checkedAt: at(5) })).toEqual({
      consecutiveFailures: 0,
      firstFailureAt: null,
      incident: "close",
    });
  });

  it("falhas intercaladas com sucesso nunca abrem incidente", () => {
    let health = healthy;
    for (const [minute, ok] of [false, true, false, true, false].entries()) {
      const change = applyCheck(health, { ok, checkedAt: at(minute) });
      expect(change.incident).toBe("none");
      health = { ...change, hasOpenIncident: false };
    }
  });
});
