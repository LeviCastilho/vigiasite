import request from "supertest";
import { describe, expect, it } from "vitest";
import { PASSWORD, setupApi, WEB_ORIGIN } from "./helpers";

const { app, prisma, createClient, createUser, signIn } = setupApi();

describe("login", () => {
  it("entra e recebe um cookie que o JavaScript da página não lê", async () => {
    const user = await createUser("ADMIN");
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email.toUpperCase(), password: PASSWORD })
      .expect(200);

    expect(response.body).toMatchObject({ id: user.id, role: "ADMIN", isDemo: false });
    expect(JSON.stringify(response.body)).not.toContain("argon2");
    const cookie = response.headers["set-cookie"]![0];
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("responde igual para senha errada e e-mail que não existe", async () => {
    const user = await createUser("ADMIN");
    const attempts = await Promise.all([
      request(app).post("/api/auth/login").send({ email: user.email, password: "errada" }),
      request(app).post("/api/auth/login").send({ email: "x@teste.example", password: "errada" }),
    ]);
    for (const response of attempts) {
      expect(response.status).toBe(401);
      expect(response.body.error.message).toBe("E-mail ou senha incorretos.");
    }
  });

  it("sair encerra a sessão", async () => {
    const user = await createUser("ADMIN");
    const agent = await signIn(user.email);
    await agent.get("/api/auth/me").expect(200);
    await agent.post("/api/auth/logout").expect(204);
    await agent.get("/api/auth/me").expect(401);
  });

  it("sem sessão ou com token inventado, nada é entregue", async () => {
    for (const path of ["/api/sites", "/api/tickets", "/api/clients", "/api/reports/1/2026-12"]) {
      await request(app).get(path).expect(401);
    }
    await request(app).get("/api/sites").set("Cookie", "vigiasite_session=abc.def.ghi").expect(401);
  });

  it("só o endereço do painel é liberado no CORS", async () => {
    const response = await request(app).get("/api/auth/me").set("Origin", "https://outro.example");
    expect(response.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
  });
});

describe("minha conta", () => {
  it("conta de demonstração não troca e-mail nem senha", async () => {
    const client = await createClient();
    for (const user of [
      await createUser("ADMIN", null, true),
      await createUser("CLIENT", client.id, true),
    ]) {
      const agent = await signIn(user.email);
      const response = await agent.put("/api/account").send({
        email: "novo@teste.example",
        currentPassword: PASSWORD,
        newPassword: "outra-senha-longa",
      });
      expect(response.status).toBe(403);
      const saved = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(saved).toMatchObject({ email: user.email, passwordHash: user.passwordHash });
    }
  });

  it("trocar a senha derruba as outras sessões e mantém a atual", async () => {
    const user = await createUser("ADMIN");
    const [current, other] = await Promise.all([signIn(user.email), signIn(user.email)]);

    await current
      .put("/api/account")
      .send({ email: user.email, currentPassword: PASSWORD, newPassword: "outra-senha-longa" })
      .expect(200);

    await current.get("/api/auth/me").expect(200);
    await other.get("/api/auth/me").expect(401);
    await signIn(user.email, "outra-senha-longa");
  });

  it("exige a senha atual", async () => {
    const user = await createUser("ADMIN");
    const agent = await signIn(user.email);
    const response = await agent
      .put("/api/account")
      .send({ email: "novo@teste.example", currentPassword: "chute" })
      .expect(422);
    expect(response.body.error.fields).toEqual({ currentPassword: "Senha atual incorreta." });
  });
});

it("bloqueia o login depois de muitas tentativas erradas", async () => {
  const user = await createUser("ADMIN");
  const wrong = () =>
    request(app).post("/api/auth/login").send({ email: user.email, password: "chute" });

  const statuses: number[] = [];
  for (let attempt = 0; attempt < 12; attempt++) statuses.push((await wrong()).status);
  expect(statuses.at(-1)).toBe(429);

  const response = await wrong();
  expect(response.body.error.message).toContain("Espere 15 minutos");
});
