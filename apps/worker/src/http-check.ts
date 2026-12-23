import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { TLSSocket } from "node:tls";
import { parsePublicUrl, resolvePublicHost, strictPolicy, type UrlPolicy } from "@vigiasite/core";

const USER_AGENT = "VigiaSite/1.0 (monitoramento de disponibilidade)";

export type CheckLimits = {
  /** Prazo total, somando DNS, conexão, redirecionamentos e leitura. */
  timeoutMs: number;
  maxRedirects: number;
  maxBodyBytes: number;
};

const DEFAULT_LIMITS: CheckLimits = {
  timeoutMs: 10_000,
  maxRedirects: 5,
  maxBodyBytes: 512 * 1024,
};

export type CheckResult = {
  ok: boolean;
  statusCode: number | null;
  /** Do início da checagem até o cabeçalho da resposta final. */
  responseMs: number | null;
  sslExpiresAt: Date | null;
  error: string | null;
};

/**
 * Faz uma requisição GET e diz se o site está no ar. É só HTTP: a página nunca é
 * renderizada e nenhum script dela é executado. Nunca lança erro: falha de rede
 * também é um resultado.
 */
export async function checkSite(
  rawUrl: string,
  policy: UrlPolicy = strictPolicy,
  limits: CheckLimits = DEFAULT_LIMITS,
): Promise<CheckResult> {
  const signal = AbortSignal.timeout(limits.timeoutMs);
  const startedAt = performance.now();

  try {
    // Cada destino passa pela validação completa antes de qualquer conexão.
    let url = parsePublicUrl(rawUrl, policy);
    let response = await request(url, policy, signal);

    for (let redirects = 0; isRedirect(response); redirects++) {
      response.destroy();
      if (redirects === limits.maxRedirects) throw new Error("Redirecionamentos demais");
      url = parsePublicUrl(new URL(response.headers.location!, url).href, policy);
      response = await request(url, policy, signal);
    }

    const responseMs = Math.round(performance.now() - startedAt);
    const sslExpiresAt = certificateExpiry(response);
    await readUpTo(response, limits.maxBodyBytes);

    const statusCode = response.statusCode!;
    const ok = statusCode >= 200 && statusCode < 300;
    const error = ok ? null : `O servidor respondeu com erro ${statusCode}`;
    return { ok, statusCode, responseMs, sslExpiresAt, error };
  } catch (error) {
    const message = signal.aborted
      ? `Sem resposta em ${limits.timeoutMs / 1000} segundos`
      : describeError(error);
    return { ok: false, statusCode: null, responseMs: null, sslExpiresAt: null, error: message };
  }
}

function request(url: URL, policy: UrlPolicy, signal: AbortSignal): Promise<http.IncomingMessage> {
  // A conexão usa exatamente os IPs validados aqui. Resolver o DNS de novo na hora
  // de conectar abriria espaço para o domínio trocar de IP no meio do caminho.
  const lookup: LookupFunction = (hostname, options, callback) => {
    resolvePublicHost(hostname, policy).then(
      (addresses) => {
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0]!.address, addresses[0]!.family);
      },
      (error) => callback(error, "", 0),
    );
  };

  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    client
      .get(url, {
        agent: false,
        lookup,
        signal,
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,*/*;q=0.8",
          // Sem compressão, o limite de tamanho vale para o conteúdo real.
          "accept-encoding": "identity",
        },
      })
      .on("response", resolve)
      .on("error", reject);
  });
}

function isRedirect(response: http.IncomingMessage): boolean {
  const { statusCode = 0, headers } = response;
  return statusCode >= 300 && statusCode < 400 && Boolean(headers.location);
}

function certificateExpiry(response: http.IncomingMessage): Date | null {
  if (!(response.socket instanceof TLSSocket)) return null;
  const { valid_to } = response.socket.getPeerCertificate();
  return valid_to ? new Date(valid_to) : null;
}

/** Lê o corpo até o limite e corta a conexão, para um site não prender o worker. */
async function readUpTo(response: http.IncomingMessage, maxBytes: number): Promise<void> {
  let received = 0;
  for await (const chunk of response) {
    received += (chunk as Buffer).length;
    if (received >= maxBytes) break;
  }
}

const NETWORK_ERRORS: Record<string, string> = {
  ENOTFOUND: "Domínio não encontrado",
  EAI_AGAIN: "Domínio não encontrado",
  ECONNREFUSED: "O servidor recusou a conexão",
  ECONNRESET: "O servidor interrompeu a conexão",
  ETIMEDOUT: "O servidor não respondeu",
  EHOSTUNREACH: "Servidor inacessível",
  ENETUNREACH: "Servidor inacessível",
  CERT_HAS_EXPIRED: "Certificado SSL vencido",
  ERR_TLS_CERT_ALTNAME_INVALID: "O certificado SSL é de outro domínio",
  DEPTH_ZERO_SELF_SIGNED_CERT: "Certificado SSL não confiável",
  SELF_SIGNED_CERT_IN_CHAIN: "Certificado SSL não confiável",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Certificado SSL não confiável",
};

function describeError(error: unknown): string {
  const { code, message } = error as NodeJS.ErrnoException;
  if (code) return NETWORK_ERRORS[code] ?? `Falha ao acessar o site (${code})`;
  return message || "Falha ao acessar o site";
}
