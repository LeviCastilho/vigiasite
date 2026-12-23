import { describe, expect, it } from "vitest";
import { assertPublicUrl, isPublicAddress, parsePublicUrl, strictPolicy } from "../src/url-safety";

describe("endereços recusados sem consultar o DNS", () => {
  it.each([
    ["localhost", "http://localhost/"],
    ["localhost com ponto final", "http://localhost./"],
    ["subdomínio de localhost", "http://painel.localhost/"],
    ["loopback", "http://127.0.0.1/"],
    ["qualquer loopback", "http://127.8.8.8/"],
    ["loopback em decimal", "http://2130706433/"],
    ["loopback em hexadecimal", "http://0x7f000001/"],
    ["loopback em octal", "http://0177.0.0.1/"],
    ["loopback abreviado", "http://127.1/"],
    ["todas as interfaces", "http://0.0.0.0/"],
    ["rede privada 10/8", "http://10.0.0.5/"],
    ["rede privada 172.16/12", "https://172.16.0.1/"],
    ["rede privada 192.168/16", "https://192.168.0.1/"],
    ["rede de operadora 100.64/10", "http://100.100.100.200/"],
    ["metadados de nuvem", "http://169.254.169.254/latest/meta-data/"],
    ["serviço interno da Azure", "http://168.63.129.16/"],
    ["faixa reservada", "http://240.0.0.1/"],
    ["loopback IPv6", "http://[::1]/"],
    ["IPv4 dentro de IPv6", "http://[::ffff:127.0.0.1]/"],
    ["IPv4 antigo dentro de IPv6", "http://[::127.0.0.1]/"],
    ["rede local IPv6", "http://[fd00:ec2::254]/"],
    ["link local IPv6", "http://[fe80::1]/"],
    ["NAT64 para rede privada", "http://[64:ff9b::a00:5]/"],
    ["nome sem ponto", "http://intranet/"],
    ["nome interno de nuvem", "http://metadata.google.internal/"],
  ])("%s", (_name, url) => {
    expect(() => parsePublicUrl(url)).toThrow("rede interna");
  });

  it.each([
    "file:///etc/passwd",
    "ftp://example.com/",
    "gopher://example.com/",
    "javascript:alert(1)",
  ])("esquema inválido: %s", (url) => {
    expect(() => parsePublicUrl(url)).toThrow("http ou https");
  });

  it("texto que não é endereço", () => {
    expect(() => parsePublicUrl("meu site")).toThrow("Endereço inválido");
  });

  it("usuário e senha no endereço", () => {
    expect(() => parsePublicUrl("https://admin:123@example.com/")).toThrow("usuário e senha");
  });

  it("porta fora do padrão", () => {
    expect(() => parsePublicUrl("http://example.com:22/")).toThrow("porta padrão");
  });
});

describe("endereços recusados depois de resolver o DNS", () => {
  const resolvingTo = (...addresses: string[]) => ({
    ...strictPolicy,
    resolve: async () => addresses.map((address) => ({ address, family: 4 })),
  });

  it("domínio público que aponta para IP privado", async () => {
    const check = assertPublicUrl("https://parece-publico.com.br/", resolvingTo("192.168.0.10"));
    await expect(check).rejects.toThrow("rede interna");
  });

  it("basta um dos IPs ser interno", async () => {
    const check = assertPublicUrl(
      "https://parece-publico.com.br/",
      resolvingTo("93.184.215.14", "127.0.0.1"),
    );
    await expect(check).rejects.toThrow("rede interna");
  });

  it("aceita domínio que só tem IP público", async () => {
    const url = await assertPublicUrl(
      " https://www.example.com/loja ",
      resolvingTo("93.184.215.14"),
    );
    expect(url.href).toBe("https://www.example.com/loja");
  });
});

describe("classificação de IP", () => {
  it.each(["8.8.8.8", "93.184.215.14", "2606:4700:4700::1111"])("público: %s", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each(["198.18.0.1", "203.0.113.9", "224.0.0.1", "2001:db8::1", "ff02::1", "nada"])(
    "não público: %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(false);
    },
  );
});
