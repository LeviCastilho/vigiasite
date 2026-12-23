import type { Segment, SiteSummary } from "@vigiasite/api/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RoundStrip } from "../src/components/RoundStrip";
import { SiteStatusBadge } from "../src/components/SiteStatus";
import { TicketStatusBadge } from "../src/components/TicketBits";

afterEach(cleanup);

describe("status sempre em palavras, nunca só em cor", () => {
  it.each<[SiteSummary["status"], boolean, string]>([
    ["UP", false, "No ar"],
    ["UP", true, "Confirmando falha"],
    ["DOWN", false, "Fora do ar"],
    ["PENDING", false, "Aguardando checagem"],
  ])("site %s", (status, confirmingFailure, label) => {
    render(<SiteStatusBadge site={{ status, confirmingFailure }} />);
    expect(screen.getByText(label)).toBeTruthy();
  });

  it("chamado", () => {
    render(<TicketStatusBadge status="WAITING_CLIENT" />);
    expect(screen.getByText("Aguardando cliente")).toBeTruthy();
  });
});

describe("faixa de checagens", () => {
  const segment = (total: number, ok: number, hour: number): Segment => ({
    start: new Date(Date.UTC(2026, 11, 23, hour)).toISOString(),
    total,
    ok,
  });

  it("resume em texto o que as barras mostram", () => {
    render(
      <RoundStrip
        period="24h"
        segments={[segment(0, 0, 1), segment(60, 60, 2), segment(60, 59, 3)]}
      />,
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
      "Uma barra por hora: 1 sem falha, 1 com falha",
    );
  });

  it("uma única falha em muitas checagens continua visível", () => {
    const { container } = render(<RoundStrip period="24h" segments={[segment(60, 59, 1)]} />);
    const failed = container.querySelector<HTMLElement>(".bg-down-fill");
    expect(parseFloat(failed!.style.height)).toBeGreaterThanOrEqual(20);
  });

  it("sem checagem, avisa em vez de mostrar tudo certo", () => {
    render(<RoundStrip period="7d" segments={[segment(0, 0, 1)]} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("sem checagens");
  });
});
