import { describe, expect, it } from "vitest";

import betaRepo from "../../packaging/rpm/flow-desktop-beta.repo?raw";
import nightlyRepo from "../../packaging/rpm/flow-desktop-nightly.repo?raw";
import { dnfRepoCommand, DNF_REPO_URL, manualPackage, parsePackageCheck, RPM_KEY_URL } from "./updatePackage";

const manifest = {
  platforms: {
    "linux-x86_64-rpm": {
      url: "https://github.com/Flow-Tube/Flow-Desktop/releases/download/nightly/Flow-Nightly_0.1.0%2Bnightly.2083-1_linux-x86_64.rpm",
    },
  },
};

describe("manualPackage", () => {
  it("offers this build's RPM and the command that trusts Flow's key and installs it", () => {
    expect(manualPackage(manifest, "linux-x86_64-rpm")).toEqual({
      url: manifest.platforms["linux-x86_64-rpm"].url,
      command: `sudo rpm --import ${RPM_KEY_URL} && sudo dnf install ./Flow-Nightly_0.1.0+nightly.2083-1_linux-x86_64.rpm`,
    });
    expect(RPM_KEY_URL).toBe("https://raw.githubusercontent.com/Flow-Tube/Flow-Desktop/main/packaging/rpm/flow-rpm.asc");
  });

  it("quotes a file name the shell would split", () => {
    const spaced = { platforms: { rpm: { url: "https://example.com/Flow%20Beta.rpm" } } };
    expect(manualPackage(spaced, "rpm")?.command).toBe(`sudo rpm --import ${RPM_KEY_URL} && sudo dnf install ./'Flow Beta.rpm'`);
  });

  it("has nothing to offer without a package for this build", () => {
    expect(manualPackage(manifest, null)).toBeNull();
    expect(manualPackage(manifest, "linux-aarch64-rpm")).toBeNull();
    expect(manualPackage({}, "linux-x86_64-rpm")).toBeNull();
  });
});

describe("parsePackageCheck", () => {
  it("reads the backend's answer and defaults to installing in the app", () => {
    expect(parsePackageCheck({ rpmPlatform: "linux-x86_64-rpm", manual: true })).toEqual({
      rpmPlatform: "linux-x86_64-rpm",
      manual: true,
    });
    expect(parsePackageCheck(null)).toEqual({ rpmPlatform: null, manual: false });
  });
});

describe("dnfRepoCommand", () => {
  it("adds the channel's published repository file", () => {
    expect(dnfRepoCommand("beta")).toBe(`sudo dnf config-manager addrepo --from-repofile=${DNF_REPO_URL}/flow-desktop-beta.repo`);
    expect(dnfRepoCommand("nightly")).toContain("/flow-desktop-nightly.repo");
    expect(dnfRepoCommand("stable")).toBeNull();
  });

  it("points where the repository files say they are served", () => {
    for (const [channel, file] of [["beta", betaRepo], ["nightly", nightlyRepo]] as const) {
      expect(file).toContain(`baseurl=${DNF_REPO_URL}/${channel}/$basearch`);
      expect(file).toContain(`gpgkey=${DNF_REPO_URL}/flow-rpm.asc`);
    }
  });
});
