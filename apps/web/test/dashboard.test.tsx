import type { SessionUser, SiteSummary } from "@vigiasite/api/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { sessionQuery } from "../src/lib/session";
import { DashboardPage } from "../src/pages/DashboardPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const client: SessionUser = {
  id: 1,
  name: "Caio",
  email: "caio@teste.example",
  role: "CLIENT",
  clientId: 1,
  isDemo: false,
};

const site: SiteSummary = {
  id: 7,
  name: "Padaria Central",
  url: "https://padaria.example/",
  client: { id: 1, name: "Padaria" },
  intervalMinutes: 5,
  status: "UP",
  confirmingFailure: false,
  downSince: null,
  lastCheckedAt: new Date().toISOString(),
  lastError: null,
  sslExpiresAt: null,
  availability: 99.5,
  averageResponseMs: 210,
  segments: [],
};

function open(responses: (() => Response)[], user = client) {
  const fetch = vi.fn(async () => (responses.length > 1 ? responses.shift()! : responses[0]!)());
  vi.stubGlobal("fetch", fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(sessionQuery.queryKey, user);
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("mostra carregando e depois o resumo em uma frase", async () => {
  open([() => Response.json([site])]);
  expect(screen.getByText("Carregando")).toBeTruthy();
  expect(await screen.findByRole("heading", { name: "Seu site está no ar" })).toBeTruthy();
  expect(screen.getByText("99,5%")).toBeTruthy();
});

it("diz qual site caiu, há quanto tempo e por quê", async () => {
  const downSince = new Date(Date.now() - 12 * 60_000).toISOString();
  open([
    () =>
      Response.json([
        { ...site, status: "DOWN", downSince, lastError: "O servidor respondeu com erro 500" },
      ]),
  ]);
  expect(
    await screen.findByRole("heading", { name: "Padaria Central está fora do ar" }),
  ).toBeTruthy();
  expect(screen.getByText(/Há 12 min. O servidor respondeu com erro 500/)).toBeTruthy();
});

it("sem sites, explica o que acontece em seguida", async () => {
  open([() => Response.json([])]);
  expect(await screen.findByRole("heading", { name: "Nenhum site por aqui" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cadastrar site" })).toBeNull();
});

it("com erro, mostra a mensagem da API e deixa tentar de novo", async () => {
  open([
    () => Response.json({ error: { code: "X", message: "Banco em manutenção." } }, { status: 503 }),
    () => Response.json([site]),
  ]);
  expect((await screen.findByRole("alert")).textContent).toContain("Banco em manutenção.");
  fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
  expect(await screen.findByText("Padaria Central")).toBeTruthy();
});
