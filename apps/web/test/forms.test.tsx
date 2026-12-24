import type { DemoAccount, SessionUser } from "@vigiasite/api/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { sessionQuery } from "../src/lib/session";
import { AccountPage } from "../src/pages/AccountPage";
import { LoginPage } from "../src/pages/LoginPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const user: SessionUser = {
  id: 1,
  name: "Caio",
  email: "caio@teste.example",
  role: "ADMIN",
  clientId: null,
  isDemo: false,
};

function open(
  page: ReactElement,
  session: SessionUser | null,
  response: () => Response,
  demoAccounts: DemoAccount[] = [],
) {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === "/api/auth/demo-accounts" ? Response.json(demoAccounts) : response(),
  );
  vi.stubGlobal("fetch", fetch);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(sessionQuery.queryKey, session);
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) =>
  fireEvent.change(input(label), { target: { value } });

it("senha errada não apaga o e-mail digitado", async () => {
  const error = { code: "INVALID_CREDENTIALS", message: "E-mail ou senha incorretos." };
  open(<LoginPage />, null, () => Response.json({ error }, { status: 401 }));
  type("E-mail", "alguem@teste.example");
  type("Senha", "errada");
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

  expect(await screen.findByText("E-mail ou senha incorretos.")).toBeTruthy();
  expect(input("E-mail").value).toBe("alguem@teste.example");
  // Sem contas de demonstração no banco, nada na tela fala em demonstração.
  expect(screen.queryByText(/demonstração/i)).toBeNull();
});

it("na demonstração, um clique entra na conta do perfil escolhido", async () => {
  const account = { email: "cliente@demo.example", password: "publica" };
  const fetch = open(<LoginPage />, null, () => Response.json({ ...user, isDemo: true }), [
    { role: "ADMIN", email: "admin@demo.example", password: "outra" },
    { role: "CLIENT", ...account },
  ]);
  await screen.findByRole("button", { name: /^Entrar como administrador/ });
  fireEvent.click(screen.getByRole("button", { name: /^Entrar como cliente/ }));

  // A tela de login some quando a sessão começa.
  await waitFor(() => expect(screen.queryByLabelText("Senha")).toBeNull());
  const login = fetch.mock.calls.find(([url]) => url === "/api/auth/login");
  expect(JSON.parse(String(login?.[1]?.body))).toEqual(account);
});

it("campo recusado recebe a mensagem e o foco", async () => {
  const fields = { currentPassword: "Senha atual incorreta." };
  const error = { code: "VALIDATION", message: "Confira os campos marcados.", fields };
  open(<AccountPage />, user, () => Response.json({ error }, { status: 422 }));
  type("Senha atual", "errada");
  fireEvent.click(screen.getByRole("button", { name: "Salvar dados de acesso" }));

  expect(await screen.findByText("Senha atual incorreta.")).toBeTruthy();
  expect(document.activeElement).toBe(input("Senha atual"));
});

it("depois de salvar a conta, o e-mail novo fica e as senhas somem da tela", async () => {
  open(<AccountPage />, user, () => Response.json({ ...user, email: "novo@teste.example" }));
  type("E-mail", "novo@teste.example");
  type("Senha atual", "senha-atual-123");
  fireEvent.click(screen.getByRole("button", { name: "Salvar dados de acesso" }));

  expect(await screen.findByText("Dados de acesso atualizados.")).toBeTruthy();
  await waitFor(() => expect(input("E-mail").value).toBe("novo@teste.example"));
  expect(input("Senha atual").value).toBe("");
});
