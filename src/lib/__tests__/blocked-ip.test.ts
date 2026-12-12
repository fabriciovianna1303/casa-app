import { describe, expect, it } from "vitest";
import { isBlockedIp } from "../blocked-ip";

describe("endereços bloqueados na leitura de links", () => {
  it("bloqueia rede interna e loopback em IPv4", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "198.18.0.1", "224.0.0.1", "255.255.255.255"])
      expect(isBlockedIp(ip), ip).toBe(true);
  });
  it("bloqueia IPv6 interno e IPv4 embutido em IPv6, inclusive em hexadecimal", () => {
    for (const ip of ["::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "64:ff9b::7f00:1", "2002:7f00:1::", "ff02::1"])
      expect(isBlockedIp(ip), ip).toBe(true);
  });
  it("deixa passar endereços públicos e recusa o que não é IP", () => {
    for (const ip of ["8.8.8.8", "172.32.0.1", "200.147.67.142", "2804:14c::1", "2606:4700::1111"]) expect(isBlockedIp(ip), ip).toBe(false);
    expect(isBlockedIp("localhost")).toBe(true);
  });
});
