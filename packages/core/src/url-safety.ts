import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";

/**
 * Proteção contra SSRF.
 *
 * Quem cadastra um site escolhe para onde o nosso servidor faz requisições. Sem
 * controle, daria para usar o monitor como ponte até a rede interna ou até os
 * metadados da nuvem. As regras deste arquivo valem no cadastro e, de novo, em
 * cada conexão e em cada redirecionamento feito pelo worker.
 */

/** Endereço recusado. A mensagem pode ser mostrada para o usuário. */
export class UnsafeUrlError extends Error {
  override name = "UnsafeUrlError";
}

export type UrlPolicy = {
  /** Portas aceitas além da padrão de cada esquema (80 e 443). */
  extraPorts: readonly string[];
  isPublicAddress(address: string): boolean;
  resolve(hostname: string): Promise<LookupAddress[]>;
};

/** Serviço interno da Azure que atende em um IP de faixa pública. */
const CLOUD_INTERNAL_ADDRESSES = new Set(["168.63.129.16"]);

/** Toda a IPv6 pública em uso sai desta faixa. */
const IPV6_GLOBAL_UNICAST = ipaddr.parseCIDR("2000::/3") as [ipaddr.IPv6, number];

const INTERNAL_SUFFIXES = ["localhost", "local", "internal", "intranet", "lan", "home.arpa"];

/**
 * Só passa o que é comprovadamente público. Trabalhar com lista do que é
 * permitido evita esquecer alguma faixa reservada.
 */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;

  // process() desembrulha IPv4 disfarçado de IPv6, como ::ffff:127.0.0.1.
  const ip = ipaddr.process(address);
  if (CLOUD_INTERNAL_ADDRESSES.has(ip.toString())) return false;
  if (ip.range() !== "unicast") return false;
  return ip.kind() === "ipv4" || (ip as ipaddr.IPv6).match(IPV6_GLOBAL_UNICAST);
}

export const strictPolicy: UrlPolicy = {
  extraPorts: [],
  isPublicAddress,
  resolve: (hostname) => lookup(hostname, { all: true, verbatim: true }),
};

/** Confere tudo que dá para conferir sem consultar o DNS. */
export function parsePublicUrl(rawUrl: string, policy: UrlPolicy = strictPolicy): URL {
  if (!URL.canParse(rawUrl.trim())) {
    throw new UnsafeUrlError("Endereço inválido. Use o formato https://www.seusite.com.br");
  }
  // O parser já normaliza truques como http://0x7f.1 e http://2130706433.
  const url = new URL(rawUrl.trim());

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError("Só é possível monitorar endereços http ou https.");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("O endereço não pode conter usuário e senha.");
  }
  if (url.port && !policy.extraPorts.includes(url.port)) {
    throw new UnsafeUrlError("Use a porta padrão do site (80 para http, 443 para https).");
  }

  const hostname = plainHostname(url);
  const allowed = ipaddr.isValid(hostname)
    ? policy.isPublicAddress(hostname)
    : isPublicHostname(hostname);
  if (!allowed) throw internalAddressError();

  return url;
}

/** Resolve o domínio e recusa se qualquer um dos IPs não for público. */
export async function resolvePublicHost(
  hostname: string,
  policy: UrlPolicy = strictPolicy,
): Promise<LookupAddress[]> {
  const addresses = await policy.resolve(hostname);
  const allPublic = addresses.every(({ address }) => policy.isPublicAddress(address));
  if (addresses.length === 0 || !allPublic) throw internalAddressError();
  return addresses;
}

/** Validação completa, usada no cadastro. */
export async function assertPublicUrl(
  rawUrl: string,
  policy: UrlPolicy = strictPolicy,
): Promise<URL> {
  const url = parsePublicUrl(rawUrl, policy);
  const hostname = plainHostname(url);
  if (!ipaddr.isValid(hostname)) await resolvePublicHost(hostname, policy);
  return url;
}

/** Tira os colchetes do IPv6 e o ponto final opcional do domínio. */
function plainHostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function isPublicHostname(hostname: string): boolean {
  // Nome sem ponto só existe em rede local.
  if (!hostname.includes(".")) return false;
  return !INTERNAL_SUFFIXES.some((suffix) => hostname.endsWith(`.${suffix}`));
}

function internalAddressError(): UnsafeUrlError {
  return new UnsafeUrlError(
    "Este endereço aponta para uma rede interna e não pode ser monitorado.",
  );
}
