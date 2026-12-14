//! Decides whether this install may update itself. Flatpak, distro packages
//! and unbundled binaries are updated by something else (or not at all), and
//! the updater plugin would otherwise offer them a release package that
//! cannot install over a read-only, package-managed tree.

use std::path::Path;

use serde::Serialize;
use tauri::utils::config::BundleType;

/// Packagers install this empty file in the resource dir to say the package
/// manager owns updates.
const DISTRO_MANAGED_MARKER: &str = "distro-managed";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum UpdateBlock {
    Flatpak,
    PackageManager,
    Unbundled,
    /// macOS: the app runs from a read-only place, its disk image or the copy macOS makes of an
    /// app opened straight from Downloads (App Translocation). The updater replaces the app where
    /// it runs, so it can't there; moved to Applications, the same app updates itself.
    ReadOnlyLocation,
    /// The portable Windows zip: the updater only installs the setup program, which would land
    /// in Program Files next to a folder the user keeps elsewhere.
    Portable,
    /// An RPM install whose channel has Flow's dnf repository enabled (#963): `dnf upgrade`
    /// brings the updates, and the updater installing the same package too would race it.
    DnfRepository,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSupport {
    pub supported: bool,
    pub reason: Option<UpdateBlock>,
}

impl UpdateSupport {
    /// Whether Flow writes its own user-level `flow://` handler at startup. Only an `AppImage`
    /// and an unbundled binary need one: Flatpak, `.deb`, `.rpm` and the AUR packages install a
    /// desktop entry that already takes the link (`%u`), and a runtime handler would shadow it
    /// with an absolute path that breaks when an upgrade renames the binary.
    pub fn registers_link_handler(self, bundle: Option<&BundleType>) -> bool {
        match self.reason {
            Some(
                UpdateBlock::Flatpak
                | UpdateBlock::PackageManager
                | UpdateBlock::Portable
                | UpdateBlock::DnfRepository,
            ) => false,
            Some(UpdateBlock::Unbundled) => true,
            Some(UpdateBlock::ReadOnlyLocation) | None => {
                matches!(bundle, Some(BundleType::AppImage))
            }
        }
    }
}

fn decide(
    flatpak: bool,
    marker: bool,
    bundle: Option<&BundleType>,
    read_only: bool,
) -> UpdateSupport {
    let reason = if flatpak {
        Some(UpdateBlock::Flatpak)
    } else if marker {
        Some(UpdateBlock::PackageManager)
    } else if bundle.is_none() {
        Some(UpdateBlock::Unbundled)
    } else if read_only {
        Some(UpdateBlock::ReadOnlyLocation)
    } else {
        None
    };
    UpdateSupport {
        supported: reason.is_none(),
        reason,
    }
}

fn has_marker(resource_dir: Option<&Path>) -> bool {
    resource_dir.is_some_and(|dir| dir.join(DISTRO_MANAGED_MARKER).is_file())
}

/// The `.app` folder an executable belongs to.
#[cfg(any(target_os = "macos", test))]
fn app_bundle(executable: &Path) -> Option<&Path> {
    executable
        .ancestors()
        .find(|dir| dir.extension().is_some_and(|ext| ext == "app"))
}

/// Whether `path` is on a volume mounted read-only, as a disk image and a translocated app are.
#[cfg(target_os = "macos")]
fn on_read_only_volume(path: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;

    let Ok(path) = std::ffi::CString::new(path.as_os_str().as_bytes()) else {
        return false;
    };
    let mut stats = std::mem::MaybeUninit::<libc::statfs>::uninit();
    // SAFETY: `path` is NUL-terminated and `stats` is written in full when statfs returns 0.
    if unsafe { libc::statfs(path.as_ptr(), stats.as_mut_ptr()) } != 0 {
        return false;
    }
    // SAFETY: statfs succeeded, so it initialised `stats`.
    let flags = unsafe { stats.assume_init() }.f_flags;
    flags & libc::MNT_RDONLY.cast_unsigned() != 0
}

#[cfg(target_os = "macos")]
fn runs_from_read_only_location() -> bool {
    std::env::current_exe()
        .ok()
        .as_deref()
        .and_then(app_bundle)
        .is_some_and(on_read_only_volume)
}

#[cfg(not(target_os = "macos"))]
fn runs_from_read_only_location() -> bool {
    false
}

/// What an update needs from the user on this install: for an RPM, its manifest key, and whether
/// rpm would refuse the package so the user installs it with their package manager (#942).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageCheck {
    pub rpm_platform: Option<String>,
    pub manual: bool,
}

/// The key Flow's RPMs are signed with, also in `packaging/rpm/flow-rpm.asc`.
const RPM_KEY_FINGERPRINT: &str = "6311e784fd338770619a2cd3536a6f6fae4d23e6";

/// Whether one of the keys `rpm -q gpg-pubkey --qf '%{VERSION}\n'` lists is Flow's. rpm 6 names a
/// key by its whole fingerprint, rpm 4 by the last 8 hex digits of it.
fn rpm_trusts_flow_key(versions: &str) -> bool {
    versions
        .lines()
        .map(|version| version.trim().to_ascii_lowercase())
        .any(|version| version.len() >= 8 && RPM_KEY_FINGERPRINT.ends_with(&version))
}

fn rpm_output(args: &[&str]) -> Option<String> {
    std::process::Command::new("rpm")
        .args(args)
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

/// rpm's `%_pkgverify_level` values that refuse a package without a trusted signature. rpm 6 on
/// Fedora 45 defaults to `all`. An rpm without the macro echoes its name, which installs as before.
fn rpm_requires_signature(level: &str) -> bool {
    matches!(level.trim(), "all" | "signature")
}

/// Asks rpm whether it would take the update, on an RPM install: it does when it doesn't check
/// signatures or already trusts Flow's key. Runs `rpm`, so it is called off the async runtime.
pub fn check_package() -> PackageCheck {
    if !matches!(tauri::utils::platform::bundle_type(), Some(BundleType::Rpm)) {
        return PackageCheck::default();
    }
    let level = rpm_output(&["--eval", "%_pkgverify_level"]);
    let checks = level.as_deref().is_some_and(rpm_requires_signature);
    let trusted = checks
        && rpm_output(&["-q", "gpg-pubkey", "--qf", "%{VERSION}\\n"])
            .is_some_and(|versions| rpm_trusts_flow_key(&versions));
    let manual = checks && !trusted;
    tracing::info!(target: "flow::updater", level = level.as_deref().unwrap_or("unknown"), trusted, manual, "rpm update check");
    PackageCheck {
        rpm_platform: Some(format!("linux-{}-rpm", std::env::consts::ARCH)),
        manual,
    }
}

/// Where dnf reads its repositories from.
const DNF_REPOS_DIR: &str = "/etc/yum.repos.d";

/// The id of the dnf repository that serves this channel's package, as in
/// `packaging/rpm/flow-desktop-*.repo`: the package's own name.
fn dnf_repository_id(identifier: &str) -> Option<String> {
    let channel = identifier.strip_prefix("io.github.aedev.flow.desktop")?;
    match channel {
        "" => Some("flow-desktop".to_owned()),
        _ => channel
            .strip_prefix('.')
            .filter(|name| !name.is_empty() && !name.contains('.'))
            .map(|name| format!("flow-desktop-{name}")),
    }
}

/// Whether a `.repo` file has the section `id` without `enabled=0`, which dnf reads as enabled.
fn repo_section_enabled(text: &str, id: &str) -> bool {
    let mut in_section = false;
    let mut found = false;
    let mut enabled = true;
    for line in text.lines().map(str::trim) {
        if let Some(name) = line
            .strip_prefix('[')
            .and_then(|rest| rest.strip_suffix(']'))
        {
            if found {
                break;
            }
            in_section = name.trim() == id;
            found = in_section;
        } else if in_section
            && let Some((key, value)) = line.split_once('=')
            && key.trim() == "enabled"
        {
            enabled = !matches!(
                value.trim().to_ascii_lowercase().as_str(),
                "0" | "false" | "no" | "off"
            );
        }
    }
    found && enabled
}

fn dnf_repository_enabled(repos_dir: &Path, id: &str) -> bool {
    let Ok(entries) = std::fs::read_dir(repos_dir) else {
        return false;
    };
    entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "repo"))
        .filter_map(|path| std::fs::read_to_string(path).ok())
        .any(|text| repo_section_enabled(&text, id))
}

pub fn detect(resource_dir: Option<&Path>, identifier: &str) -> UpdateSupport {
    if crate::portable::folder().is_some() {
        return UpdateSupport {
            supported: false,
            reason: Some(UpdateBlock::Portable),
        };
    }
    let flatpak = std::env::var_os("FLATPAK_ID").is_some() || Path::new("/.flatpak-info").exists();
    let bundle = tauri::utils::platform::bundle_type();
    let support = decide(
        flatpak,
        has_marker(resource_dir),
        bundle.as_ref(),
        runs_from_read_only_location(),
    );
    if support.supported
        && matches!(bundle, Some(BundleType::Rpm))
        && dnf_repository_id(identifier)
            .is_some_and(|id| dnf_repository_enabled(Path::new(DNF_REPOS_DIR), &id))
    {
        return UpdateSupport {
            supported: false,
            reason: Some(UpdateBlock::DnfRepository),
        };
    }
    support
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_installs_update_themselves() {
        for bundle in [
            BundleType::AppImage,
            BundleType::Deb,
            BundleType::Rpm,
            BundleType::Nsis,
            BundleType::Msi,
            BundleType::App,
        ] {
            assert!(
                decide(false, false, Some(&bundle), false).supported,
                "{bundle:?}"
            );
        }
    }

    #[test]
    fn flow_key_is_found_under_rpm_4_and_rpm_6_names() {
        assert!(rpm_trusts_flow_key(
            "4f50a6114cd5c6976a7f1179655a4b02f577861e\n6311e784fd338770619a2cd3536a6f6fae4d23e6\n"
        ));
        assert!(rpm_trusts_flow_key("ae4d23e6"));
        assert!(rpm_trusts_flow_key("AE4D23E6\n"));
        assert!(!rpm_trusts_flow_key(
            "4f50a6114cd5c6976a7f1179655a4b02f577861e"
        ));
        assert!(!rpm_trusts_flow_key("23e6"));
        assert!(!rpm_trusts_flow_key(""));
    }

    #[test]
    fn rpm_refuses_unsigned_updates_only_when_it_checks_signatures() {
        assert!(rpm_requires_signature("all\n"));
        assert!(rpm_requires_signature("signature"));
        for level in ["digest", "none", "", "%_pkgverify_level"] {
            assert!(!rpm_requires_signature(level), "{level}");
        }
    }

    #[test]
    fn each_channel_has_its_own_dnf_repository() {
        assert_eq!(
            dnf_repository_id("io.github.aedev.flow.desktop").as_deref(),
            Some("flow-desktop")
        );
        assert_eq!(
            dnf_repository_id("io.github.aedev.flow.desktop.beta").as_deref(),
            Some("flow-desktop-beta")
        );
        assert_eq!(
            dnf_repository_id("io.github.aedev.flow.desktop.nightly").as_deref(),
            Some("flow-desktop-nightly")
        );
        assert_eq!(
            dnf_repository_id("io.github.aedev.flow.desktop.agenttest.x"),
            None
        );
        assert_eq!(dnf_repository_id("org.example.flow"), None);
    }

    #[test]
    fn a_repo_section_counts_unless_it_is_turned_off() {
        let published = include_str!("../../packaging/rpm/flow-desktop-beta.repo");
        assert!(repo_section_enabled(published, "flow-desktop-beta"));
        assert!(!repo_section_enabled(published, "flow-desktop-nightly"));
        assert!(repo_section_enabled(
            "[flow-desktop-beta]\nname=Flow Beta\n",
            "flow-desktop-beta"
        ));
        assert!(!repo_section_enabled(
            "[flow-desktop-beta]\nenabled = 0\n",
            "flow-desktop-beta"
        ));
        assert!(!repo_section_enabled(
            "[flow-desktop-beta]\nenabled=False\n",
            "flow-desktop-beta"
        ));
        // Another section's switch is not this one's.
        assert!(repo_section_enabled(
            "[flow-desktop-beta]\nenabled=1\n[fedora]\nenabled=0\n",
            "flow-desktop-beta"
        ));
        assert!(!repo_section_enabled(
            "[fedora]\nenabled=1\n",
            "flow-desktop-beta"
        ));
    }

    #[test]
    fn an_enabled_repository_file_in_the_folder_is_found() {
        let dir = std::env::temp_dir().join(format!("flow-dnf-repos-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("fedora.repo"), "[fedora]\nenabled=1\n").unwrap();
        assert!(!dnf_repository_enabled(&dir, "flow-desktop-nightly"));
        std::fs::write(
            dir.join("flow-desktop-nightly.repo"),
            include_str!("../../packaging/rpm/flow-desktop-nightly.repo"),
        )
        .unwrap();
        assert!(dnf_repository_enabled(&dir, "flow-desktop-nightly"));
        assert!(!dnf_repository_enabled(&dir, "flow-desktop-beta"));
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(!dnf_repository_enabled(&dir, "flow-desktop-nightly"));
    }

    #[test]
    fn flatpak_wins_over_everything() {
        let support = decide(true, true, Some(&BundleType::Deb), false);
        assert_eq!(support.reason, Some(UpdateBlock::Flatpak));
        assert!(!support.supported);
    }

    #[test]
    fn marker_blocks_a_repackaged_deb() {
        let support = decide(false, true, Some(&BundleType::Deb), false);
        assert_eq!(support.reason, Some(UpdateBlock::PackageManager));
    }

    #[test]
    fn a_raw_binary_is_unbundled() {
        let support = decide(false, false, None, false);
        assert_eq!(support.reason, Some(UpdateBlock::Unbundled));
    }

    #[test]
    fn only_appimages_and_raw_binaries_register_links_at_runtime() {
        let appimage = Some(&BundleType::AppImage);
        assert!(decide(false, false, appimage, false).registers_link_handler(appimage));
        assert!(decide(false, false, None, false).registers_link_handler(None));
        for bundle in [BundleType::Deb, BundleType::Rpm] {
            let bundle = Some(&bundle);
            assert!(!decide(false, false, bundle, false).registers_link_handler(bundle));
        }
    }

    #[test]
    fn packaged_installs_keep_their_own_desktop_entry() {
        // The AUR repackages the .deb and the Flatpak runs a raw cargo build.
        let deb = Some(&BundleType::Deb);
        assert!(!decide(false, true, deb, false).registers_link_handler(deb));
        assert!(!decide(true, false, None, false).registers_link_handler(None));
        let appimage = Some(&BundleType::AppImage);
        assert!(!decide(false, true, appimage, false).registers_link_handler(appimage));
        let portable = UpdateSupport {
            supported: false,
            reason: Some(UpdateBlock::Portable),
        };
        assert!(!portable.registers_link_handler(None));
        assert_eq!(
            serde_json::to_string(&UpdateBlock::Portable).unwrap(),
            "\"portable\""
        );
    }

    #[test]
    fn a_mac_app_on_a_read_only_volume_waits_to_be_moved() {
        let app = Some(&BundleType::App);
        let support = decide(false, false, app, true);
        assert_eq!(support.reason, Some(UpdateBlock::ReadOnlyLocation));
        assert!(!support.supported);
        assert!(decide(false, false, app, false).supported);
    }

    #[test]
    fn finds_the_app_bundle_around_the_executable() {
        assert_eq!(
            app_bundle(Path::new("/Volumes/Flow/Flow.app/Contents/MacOS/flow")),
            Some(Path::new("/Volumes/Flow/Flow.app"))
        );
        assert_eq!(app_bundle(Path::new("/usr/bin/flow")), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn tells_a_read_only_volume_from_a_writable_one() {
        // macOS mounts the sealed system volume read-only.
        assert!(on_read_only_volume(Path::new("/System")));
        assert!(!on_read_only_volume(&std::env::temp_dir()));
    }

    #[test]
    fn marker_is_read_from_the_resource_dir() {
        let dir = std::env::temp_dir().join(format!("flow-update-support-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let before = has_marker(Some(&dir));
        std::fs::write(dir.join(DISTRO_MANAGED_MARKER), b"").unwrap();
        let after = has_marker(Some(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(!before);
        assert!(after);
        assert!(!has_marker(None));
    }

    #[test]
    fn serializes_for_the_frontend() {
        let json =
            serde_json::to_string(&decide(false, true, Some(&BundleType::Deb), false)).unwrap();
        assert_eq!(json, r#"{"supported":false,"reason":"package-manager"}"#);
        let json =
            serde_json::to_string(&decide(false, false, Some(&BundleType::Deb), false)).unwrap();
        assert_eq!(json, r#"{"supported":true,"reason":null}"#);
    }
}
