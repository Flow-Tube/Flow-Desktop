import { describe, expect, it } from "vitest";
import { firewallCommands, pairingFirewallCommands } from "./syncFirewall";

describe("firewallCommands", () => {
  it("opens the port on each installed firewall", () => {
    expect(firewallCommands(["ufw", "firewalld"], [47901], false)).toEqual([
      "sudo ufw allow 47901/tcp",
      "sudo firewall-cmd --permanent --add-port=47901/tcp && sudo firewall-cmd --reload",
    ]);
  });

  it("adds discovery for Linked devices", () => {
    expect(firewallCommands(["ufw"], [47900], true)).toEqual(["sudo ufw allow 47900/tcp", "sudo ufw allow 5353/udp"]);
    expect(firewallCommands(["firewalld"], [47900], true)).toEqual([
      "sudo firewall-cmd --permanent --add-port=47900/tcp --add-service=mdns && sudo firewall-cmd --reload",
    ]);
  });

  it("opens the pairing and Linked devices ports as one range (#853)", () => {
    expect(firewallCommands(["ufw", "firewalld"], [47901, 47900], true)).toEqual([
      "sudo ufw allow 47900:47901/tcp",
      "sudo ufw allow 5353/udp",
      "sudo firewall-cmd --permanent --add-port=47900-47901/tcp --add-service=mdns && sudo firewall-cmd --reload",
    ]);
  });

  it("keeps ports apart when they are not neighbours, and names each once", () => {
    expect(firewallCommands(["ufw", "firewalld"], [47900, 51234, 47900], false)).toEqual([
      "sudo ufw allow 47900/tcp",
      "sudo ufw allow 51234/tcp",
      "sudo firewall-cmd --permanent --add-port=47900/tcp --add-port=51234/tcp && sudo firewall-cmd --reload",
    ]);
  });

  it("has nothing to run without a known firewall or a port", () => {
    expect(firewallCommands([], [47901], true)).toEqual([]);
    expect(firewallCommands(["nftables"], [47901], true)).toEqual([]);
    expect(firewallCommands(["ufw"], [], true)).toEqual([]);
  });
});

describe("pairingFirewallCommands", () => {
  it("offers both firewalls' commands in a Flatpak, which cannot see either", () => {
    expect(pairingFirewallCommands({ firewalls: [], sandboxed: true, linkedPort: 47900 }, [47901], false)).toEqual([
      "sudo ufw allow 47901/tcp",
      "sudo firewall-cmd --permanent --add-port=47901/tcp && sudo firewall-cmd --reload",
    ]);
  });

  it("offers nothing outside a sandbox when no firewall is installed", () => {
    expect(pairingFirewallCommands({ firewalls: [], sandboxed: false, linkedPort: 47900 }, [47901], false)).toEqual([]);
  });

  it("uses the firewalls it found", () => {
    expect(pairingFirewallCommands({ firewalls: ["ufw"], sandboxed: false, linkedPort: 47900 }, [47901], false)).toEqual([
      "sudo ufw allow 47901/tcp",
    ]);
  });
});
