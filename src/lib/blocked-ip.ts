import { BlockList, isIP } from "node:net";

/**
 * Endereços que o servidor nunca acessa por causa de um link colado: rede interna, loopback, nuvem, multicast
 * e as formas de IPv6 que embutem um IPv4 (::ffff:7f00:1 é 127.0.0.1), que uma loja de verdade nunca usa.
 */
// Listas separadas: o Node confere um IPv4 também contra as regras IPv6 (como ::ffff:a.b.c.d),
// e a regra ::ffff:0:0/96 bloquearia todo IPv4 se ficasse na mesma lista.
const v4 = new BlockList();
const v6 = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3], // multicast e reservados (224/4 + 240/4)
] as const)
  v4.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96], // IPv4 mapeado
  ["::", 96], // IPv4 compatível (obsoleto)
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48],
  ["2002::", 16], // 6to4
  ["fc00::", 7], // rede local única
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local (obsoleto)
  ["ff00::", 8], // multicast
] as const)
  v6.addSubnet(net, prefix, "ipv6");

export function isBlockedIp(ip: string): boolean {
  const v = isIP(ip);
  if (!v) return true;
  return v === 6 ? v6.check(ip, "ipv6") : v4.check(ip, "ipv4");
}
