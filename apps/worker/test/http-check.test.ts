import http from "node:http";
import type { AddressInfo } from "node:net";
import { isPublicAddress, strictPolicy, type UrlPolicy } from "@vigiasite/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkSite, type CheckLimits } from "../src/http-check";

/**
 * O servidor de teste roda em 127.0.0.1, que a regra real sempre bloqueia. A política
 * abaixo libera só esse IP e só pelo nome "site.teste". Todo o resto segue a regra real.
 */
let policy: UrlPolicy;
let origin: string;
let lastUserAgent: string | undefined;
let bytesSent = 0;

const routes: Record<string, http.RequestListener> = {
  "/ok": (req, res) => {
    lastUserAgent = req.headers["user-agent"];
    res.end("<h1>oi</h1><script>throw new Error('nunca executa')</script>");
  },
  "/erro": (_req, res) => void res.writeHead(503).end(),
  "/redireciona": (_req, res) => void res.writeHead(302, { location: "/ok" }).end(),
  "/circular": (_req, res) => void res.writeHead(302, { location: "/circular" }).end(),
  "/lento": () => {},
  "/infinito": (_req, res) => {
    const block = Buffer.alloc(64 * 1024, "a");
    const send = () => {
      while (!res.destroyed && res.write(block)) bytesSent += block.length;
    };
    res.on("drain", send);
    send();
  },
  "/para": (req, res) => {
    const location = new URL(req.url!, origin).searchParams.get("url")!;
    res.writeHead(302, { location }).end();
  },
};

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url!, "http://site.teste");
  routes[pathname]!(req, res);
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  origin = `http://site.teste:${port}`;
  policy = {
    ...strictPolicy,
    extraPorts: [String(port)],
    isPublicAddress: (address) => address === "127.0.0.1" || isPublicAddress(address),
    resolve: async (hostname) => {
      const address = hostname === "site.teste" ? "127.0.0.1" : "192.168.0.10";
      return [{ address, family: 4 }];
    },
  };
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const check = (path: string, limits?: Partial<CheckLimits>) =>
  checkSite(`${origin}${path}`, policy, {
    timeoutMs: 5_000,
    maxRedirects: 5,
    maxBodyBytes: 512 * 1024,
    ...limits,
  });

describe("resultado da checagem", () => {
  it("site no ar", async () => {
    const result = await check("/ok");
    expect(result).toMatchObject({ ok: true, statusCode: 200, sslExpiresAt: null, error: null });
    expect(result.responseMs).toBeGreaterThanOrEqual(0);
    expect(lastUserAgent).toContain("VigiaSite");
  });

  it("segue redirecionamento público", async () => {
    expect(await check("/redireciona")).toMatchObject({ ok: true, statusCode: 200 });
  });

  it("erro do servidor é falha", async () => {
    expect(await check("/erro")).toMatchObject({
      ok: false,
      statusCode: 503,
      error: "O servidor respondeu com erro 503",
    });
  });
});

describe("limites", () => {
  it("desiste quando o site não responde no prazo", async () => {
    const result = await check("/lento", { timeoutMs: 300 });
    expect(result).toMatchObject({ ok: false, error: "Sem resposta em 0.3 segundos" });
  });

  it("para de seguir depois do limite de redirecionamentos", async () => {
    expect(await check("/circular")).toMatchObject({
      ok: false,
      error: "Redirecionamentos demais",
    });
  });

  it("corta resposta grande demais", async () => {
    const result = await check("/infinito", { maxBodyBytes: 256 * 1024 });
    expect(result).toMatchObject({ ok: true, statusCode: 200 });
    // Sobra só o que já estava nos buffers de rede quando a conexão foi cortada.
    expect(bytesSent).toBeLessThan(20 * 1024 * 1024);
  });
});

describe("redirecionamento para endereço interno", () => {
  it.each([
    ["IP privado", "http://10.0.0.5/"],
    ["metadados de nuvem", "http://169.254.169.254/latest/meta-data/"],
    ["localhost", "http://localhost/admin"],
    ["domínio que resolve para IP privado", "http://disfarcado.com.br/"],
  ])("%s é recusado", async (_name, target) => {
    const result = await check(`/para?url=${encodeURIComponent(target)}`);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("rede interna");
  });

  it("outro esquema é recusado", async () => {
    const result = await check(`/para?url=${encodeURIComponent("file:///etc/passwd")}`);
    expect(result.error).toContain("http ou https");
  });
});

it("a regra real nunca conecta em 127.0.0.1", async () => {
  const { port } = server.address() as AddressInfo;
  const result = await checkSite(`http://127.0.0.1:${port}/ok`, {
    ...strictPolicy,
    extraPorts: [String(port)],
  });
  expect(result.error).toContain("rede interna");
});
