import { useEffect, useState } from "react";
import { getSyncFirewallHelp, type FirewallHelp } from "./api/sync";

/** Discovery on the network; Linked devices also needs it, one-time transfer does not. */
const MDNS_PORT = 5353;

/** A Flatpak cannot see the host's tools, so it offers the command for each of these. */
const SANDBOX_FIREWALLS = ["ufw", "firewalld"] as const;

/** Distinct ports, ascending, with neighbours joined: 47900 and 47901 become one range. */
function portRanges(ports: readonly number[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const port of [...new Set(ports)].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && port === last[1] + 1) last[1] = port;
    else ranges.push([port, port]);
  }
  return ranges;
}

/**
 * One command per installed firewall that lets the other device reach `ports`. The rules are
 * permanent, since the ports are fixed unless something else already held one.
 */
export function firewallCommands(firewalls: readonly string[], ports: readonly number[], discovery: boolean): string[] {
  const ranges = portRanges(ports);
  if (ranges.length === 0) return [];
  return firewalls.flatMap((firewall) => {
    if (firewall === "ufw") {
      return [
        ...ranges.map(([from, to]) => `sudo ufw allow ${from === to ? from : `${from}:${to}`}/tcp`),
        ...(discovery ? [`sudo ufw allow ${MDNS_PORT}/udp`] : []),
      ];
    }
    if (firewall === "firewalld") {
      const open = ranges.map(([from, to]) => ` --add-port=${from === to ? from : `${from}-${to}`}/tcp`).join("");
      const mdns = discovery ? " --add-service=mdns" : "";
      return [`sudo firewall-cmd --permanent${open}${mdns} && sudo firewall-cmd --reload`];
    }
    return [];
  });
}

/** The commands to offer here: for the firewalls found, or in a Flatpak, for each it may be. */
export function pairingFirewallCommands(help: FirewallHelp, ports: readonly number[], discovery: boolean): string[] {
  const firewalls = help.firewalls.length === 0 && help.sandboxed ? SANDBOX_FIREWALLS : help.firewalls;
  return firewallCommands(firewalls, ports, discovery);
}

/** The firewalls on this computer and the Linked devices port, read once per mount. */
export function useSyncFirewallHelp(): FirewallHelp | null {
  const [help, setHelp] = useState<FirewallHelp | null>(null);
  useEffect(() => {
    let active = true;
    getSyncFirewallHelp()
      .then((result) => {
        if (active) setHelp(result);
      })
      .catch(() => {
        // Without it the hint still explains the problem, just with no command.
      });
    return () => {
      active = false;
    };
  }, []);
  return help;
}
