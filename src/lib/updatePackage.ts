/** What this install needs to update itself, from the backend's `update_package_check`. */
export interface PackageCheck {
  /** The manifest key of this build's package, on an RPM install. */
  rpmPlatform: string | null;
  /** rpm would refuse the update, so the user installs it with their package manager (#942). */
  manual: boolean;
}

/** An update the user downloads and installs themselves. */
export interface ManualPackage {
  url: string;
  command: string;
}

export function parsePackageCheck(value: unknown): PackageCheck {
  const raw = (value ?? {}) as Partial<Record<keyof PackageCheck, unknown>>;
  return {
    rpmPlatform: typeof raw.rpmPlatform === "string" ? raw.rpmPlatform : null,
    manual: raw.manual === true,
  };
}

/** Flow's RPM signing key; once rpm trusts it, later updates install in the app again. */
export const RPM_KEY_URL = "https://raw.githubusercontent.com/Flow-Tube/Flow-Desktop/main/packaging/rpm/flow-rpm.asc";

/** Where Flow's dnf repositories are published (#963), one per channel that has one. */
export const DNF_REPO_URL = "https://flow-tube.github.io/Flow-Desktop/rpm";

/**
 * The dnf 5 command that adds the channel's repository, after which `dnf upgrade` brings Flow's
 * updates and the app leaves them to it. Stable releases have no repository yet.
 */
export function dnfRepoCommand(channel: "beta" | "nightly" | "stable"): string | null {
  if (channel === "stable") return null;
  return `sudo dnf config-manager addrepo --from-repofile=${DNF_REPO_URL}/flow-desktop-${channel}.repo`;
}

const quoteForShell = (file: string) => (/^[\w.+-]+$/.test(file) ? file : `'${file.replace(/'/g, "'\\''")}'`);

/**
 * The package `platform` names in an update manifest, with the command that trusts Flow's key and
 * installs it from the folder it was saved to. `null` when the manifest has no such package.
 */
export function manualPackage(manifest: Record<string, unknown>, platform: string | null): ManualPackage | null {
  if (!platform) return null;
  const platforms = manifest.platforms as Record<string, { url?: unknown } | undefined> | undefined;
  const url = platforms?.[platform]?.url;
  if (typeof url !== "string") return null;
  let file: string;
  try {
    file = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    return null;
  }
  if (!file) return null;
  return { url, command: `sudo rpm --import ${RPM_KEY_URL} && sudo dnf install ./${quoteForShell(file)}` };
}
