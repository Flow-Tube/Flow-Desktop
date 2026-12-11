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

const quoteForShell = (file: string) => (/^[\w.+-]+$/.test(file) ? file : `'${file.replace(/'/g, "'\\''")}'`);

/**
 * The package `platform` names in an update manifest, with the command that installs it from the
 * folder it was saved to. `null` when the manifest has no such package.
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
  return { url, command: `sudo dnf install ./${quoteForShell(file)}` };
}
