//! Finds the browser profiles of this computer that keep a history. Only looked for when the viewer
//! asks to import one; a history is opened once they pick its profile.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_json::Value;

use super::browser::{CHROMIUM_FILE, FIREFOX_FILE};
use super::{clean, read_file_limited};

const MAX_LIST_BYTES: u64 = 16 * 1024 * 1024;
const MAX_PROFILES: usize = 200;

/// One profile the viewer can pick.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserProfile {
    pub browser: &'static str,
    /// The name the browser shows for it; empty when the browser has no profiles.
    pub name: String,
    pub path: PathBuf,
    /// When its history last changed, so the one in use comes first.
    pub last_used: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Family {
    Chromium,
    Firefox,
}
use Family::{Chromium, Firefox};

/// The folder a browser keeps its profiles in, from the home folder or the one named by the system.
type Place = (&'static str, Family, Base, &'static str);

#[derive(Debug, Clone, Copy)]
#[allow(dead_code)] // Each system uses its own.
enum Base {
    Home,
    /// `~/Library/Application Support`, `%APPDATA%` or `~/.config`.
    Config,
    /// `%LOCALAPPDATA%` on Windows.
    Local,
}

#[cfg(target_os = "macos")]
const PLACES: &[Place] = &[
    ("Chrome", Chromium, Base::Config, "Google/Chrome"),
    ("Chrome Beta", Chromium, Base::Config, "Google/Chrome Beta"),
    ("Chromium", Chromium, Base::Config, "Chromium"),
    ("Edge", Chromium, Base::Config, "Microsoft Edge"),
    (
        "Brave",
        Chromium,
        Base::Config,
        "BraveSoftware/Brave-Browser",
    ),
    ("Vivaldi", Chromium, Base::Config, "Vivaldi"),
    ("Opera", Chromium, Base::Config, "com.operasoftware.Opera"),
    (
        "Opera GX",
        Chromium,
        Base::Config,
        "com.operasoftware.OperaGX",
    ),
    ("Arc", Chromium, Base::Config, "Arc/User Data"),
    ("Firefox", Firefox, Base::Config, "Firefox"),
    ("LibreWolf", Firefox, Base::Config, "librewolf"),
    ("Zen", Firefox, Base::Config, "zen"),
    ("Waterfox", Firefox, Base::Config, "Waterfox"),
    ("Floorp", Firefox, Base::Config, "Floorp"),
];

#[cfg(target_os = "windows")]
const PLACES: &[Place] = &[
    ("Chrome", Chromium, Base::Local, "Google/Chrome/User Data"),
    (
        "Chrome Beta",
        Chromium,
        Base::Local,
        "Google/Chrome Beta/User Data",
    ),
    ("Chromium", Chromium, Base::Local, "Chromium/User Data"),
    ("Edge", Chromium, Base::Local, "Microsoft/Edge/User Data"),
    (
        "Brave",
        Chromium,
        Base::Local,
        "BraveSoftware/Brave-Browser/User Data",
    ),
    ("Vivaldi", Chromium, Base::Local, "Vivaldi/User Data"),
    (
        "Opera",
        Chromium,
        Base::Config,
        "Opera Software/Opera Stable",
    ),
    (
        "Opera GX",
        Chromium,
        Base::Config,
        "Opera Software/Opera GX Stable",
    ),
    ("Firefox", Firefox, Base::Config, "Mozilla/Firefox"),
    ("LibreWolf", Firefox, Base::Config, "librewolf"),
    ("Zen", Firefox, Base::Config, "zen"),
    ("Waterfox", Firefox, Base::Config, "Waterfox"),
    ("Floorp", Firefox, Base::Config, "Floorp"),
];

/// Installed from the system, then as a Snap, then as a Flatpak.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
const PLACES: &[Place] = &[
    ("Chrome", Chromium, Base::Config, "google-chrome"),
    ("Chrome Beta", Chromium, Base::Config, "google-chrome-beta"),
    ("Chromium", Chromium, Base::Config, "chromium"),
    ("Edge", Chromium, Base::Config, "microsoft-edge"),
    (
        "Brave",
        Chromium,
        Base::Config,
        "BraveSoftware/Brave-Browser",
    ),
    ("Vivaldi", Chromium, Base::Config, "vivaldi"),
    ("Opera", Chromium, Base::Config, "opera"),
    ("Firefox", Firefox, Base::Home, ".mozilla/firefox"),
    ("Firefox", Firefox, Base::Config, "mozilla/firefox"),
    ("LibreWolf", Firefox, Base::Home, ".librewolf"),
    ("Zen", Firefox, Base::Home, ".zen"),
    ("Waterfox", Firefox, Base::Home, ".waterfox"),
    ("Floorp", Firefox, Base::Home, ".floorp"),
    (
        "Chromium",
        Chromium,
        Base::Home,
        "snap/chromium/common/chromium",
    ),
    (
        "Firefox",
        Firefox,
        Base::Home,
        "snap/firefox/common/.mozilla/firefox",
    ),
    (
        "Chrome",
        Chromium,
        Base::Home,
        ".var/app/com.google.Chrome/config/google-chrome",
    ),
    (
        "Chromium",
        Chromium,
        Base::Home,
        ".var/app/org.chromium.Chromium/config/chromium",
    ),
    (
        "Edge",
        Chromium,
        Base::Home,
        ".var/app/com.microsoft.Edge/config/microsoft-edge",
    ),
    (
        "Brave",
        Chromium,
        Base::Home,
        ".var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser",
    ),
    (
        "Vivaldi",
        Chromium,
        Base::Home,
        ".var/app/com.vivaldi.Vivaldi/config/vivaldi",
    ),
    (
        "Firefox",
        Firefox,
        Base::Home,
        ".var/app/org.mozilla.firefox/.mozilla/firefox",
    ),
    (
        "LibreWolf",
        Firefox,
        Base::Home,
        ".var/app/io.gitlab.librewolf-community/.librewolf",
    ),
    (
        "Zen",
        Firefox,
        Base::Home,
        ".var/app/app.zen_browser.zen/.zen",
    ),
    (
        "Waterfox",
        Firefox,
        Base::Home,
        ".var/app/net.waterfox.waterfox/.waterfox",
    ),
    (
        "Floorp",
        Firefox,
        Base::Home,
        ".var/app/one.ablaze.floorp/.floorp",
    ),
];

fn last_changed(file: &Path) -> Option<u64> {
    let data = std::fs::metadata(file)
        .ok()
        .filter(std::fs::Metadata::is_file)?;
    let age = data.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(u64::try_from(age.as_millis()).unwrap_or(0))
}

fn folders_in(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| Some(entry.ok()?.path()))
        .filter(|path| path.is_dir())
        .collect()
}

fn folder_name(path: &Path) -> String {
    path.file_name()
        .map(|name| clean(&name.to_string_lossy()))
        .unwrap_or_default()
}

/// The names Chromium shows, by profile folder, from its `Local State`.
fn chromium_names(root: &Path) -> HashMap<String, String> {
    let state: Value = read_file_limited(&root.join("Local State"), MAX_LIST_BYTES)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    state["profile"]["info_cache"]
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(folder, info)| Some((folder.clone(), clean(info["name"].as_str()?))))
        .collect()
}

/// The folders and names in Firefox's `profiles.ini`. A path is relative to it unless it says not.
fn firefox_names(root: &Path) -> HashMap<PathBuf, String> {
    let text = read_file_limited(&root.join("profiles.ini"), MAX_LIST_BYTES)
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .unwrap_or_default();
    let mut names = HashMap::new();
    for section in text.split("\n[") {
        let value = |key: &str| {
            section.lines().find_map(|line| {
                let (name, value) = line.split_once('=')?;
                (name.trim() == key).then(|| value.trim())
            })
        };
        if let Some(path) = value("Path") {
            // Joining an absolute path gives that path.
            names.insert(root.join(path), clean(value("Name").unwrap_or_default()));
        }
    }
    names
}

fn profiles_at(browser: &'static str, family: Family, root: &Path) -> Vec<BrowserProfile> {
    let profile = |path: PathBuf, file: &str, name: String| {
        Some(BrowserProfile {
            browser,
            name,
            last_used: last_changed(&path.join(file))?,
            path,
        })
    };
    match family {
        Chromium => {
            let names = chromium_names(root);
            folders_in(root)
                .into_iter()
                .filter_map(|path| {
                    let folder = folder_name(&path);
                    let name = names.get(&folder).cloned().unwrap_or(folder);
                    profile(path, CHROMIUM_FILE, name)
                })
                // Opera can keep its only profile in the folder itself.
                .chain(profile(root.to_path_buf(), CHROMIUM_FILE, String::new()))
                .collect()
        }
        Firefox => {
            let names = firefox_names(root);
            let mut paths = folders_in(root);
            paths.extend(folders_in(&root.join("Profiles")));
            paths.extend(names.keys().cloned());
            paths.sort();
            paths.dedup();
            paths
                .into_iter()
                .filter_map(|path| {
                    let name = names
                        .get(&path)
                        .filter(|name| !name.is_empty())
                        .cloned()
                        .unwrap_or_else(|| {
                            // `x1y2z3.default-release`
                            let folder = folder_name(&path);
                            folder
                                .split_once('.')
                                .map_or(folder.clone(), |(_, name)| name.to_string())
                        });
                    profile(path, FIREFOX_FILE, name)
                })
                .collect()
        }
    }
}

/// Every profile with a history, the one used last first. Reads folders, so call it off the main thread.
#[must_use]
pub fn browser_profiles() -> Vec<BrowserProfile> {
    let mut found: Vec<BrowserProfile> = PLACES
        .iter()
        .filter_map(|(browser, family, base, folder)| {
            let base = match base {
                Base::Home => dirs::home_dir(),
                Base::Config => dirs::config_dir(),
                Base::Local => dirs::data_local_dir(),
            };
            Some(profiles_at(browser, *family, &base?.join(folder)))
        })
        .flatten()
        .collect();
    found.sort_by_key(|profile| std::cmp::Reverse(profile.last_used));
    found.truncate(MAX_PROFILES);
    found
}

#[cfg(test)]
mod tests {
    use super::super::test_support::TempDir;
    use super::*;

    fn write(root: &Path, file: &str, text: &str) {
        let path = root.join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn named(mut profiles: Vec<BrowserProfile>) -> Vec<(String, String)> {
        profiles.sort_by(|a, b| a.path.cmp(&b.path));
        profiles
            .into_iter()
            .map(|profile| (profile.name, folder_name(&profile.path)))
            .collect()
    }

    fn pairs(list: &[(&str, &str)]) -> Vec<(String, String)> {
        list.iter()
            .map(|(a, b)| ((*a).to_string(), (*b).to_string()))
            .collect()
    }

    #[test]
    fn chromium_profiles_have_the_names_the_browser_shows() {
        let dir = TempDir::new();
        write(&dir.0, "Default/History", "");
        write(&dir.0, "Profile 2/History", "");
        write(&dir.0, "Crashpad/reports", "");
        write(
            &dir.0,
            "Local State",
            r#"{"profile":{"info_cache":{"Default":{"name":"Home"},"Profile 9":{"name":"Gone"}}}}"#,
        );
        assert_eq!(
            named(profiles_at("Chrome", Chromium, &dir.0)),
            pairs(&[("Home", "Default"), ("Profile 2", "Profile 2")])
        );
    }

    #[test]
    fn a_browser_without_profiles_is_listed_itself() {
        let dir = TempDir::new();
        write(&dir.0, "Opera Stable/History", "");
        let root = dir.0.join("Opera Stable");
        assert_eq!(
            named(profiles_at("Opera", Chromium, &root)),
            pairs(&[("", "Opera Stable")])
        );
    }

    #[test]
    fn firefox_profiles_come_from_its_list_and_its_folder() {
        let dir = TempDir::new();
        let elsewhere = TempDir::new();
        write(&elsewhere.0, "places.sqlite", "");
        write(&dir.0, "Profiles/a1b2.default-release/places.sqlite", "");
        write(&dir.0, "Profiles/c3d4.second/places.sqlite", "");
        write(&dir.0, "Profiles/e5f6.never-used/prefs.js", "");
        let outside = elsewhere.0.display();
        write(
            &dir.0,
            "profiles.ini",
            &format!(
                "[General]\nVersion=2\n\n[Profile1]\r\nName=Main\r\nIsRelative=1\r\nPath=Profiles/a1b2.default-release\r\n\n[Profile0]\nName=Moved\nIsRelative=0\nPath={outside}\n"
            ),
        );
        let mut names: Vec<String> = profiles_at("Firefox", Firefox, &dir.0)
            .into_iter()
            .map(|profile| profile.name)
            .collect();
        names.sort();
        assert_eq!(names, ["Main", "Moved", "second"]);
    }

    #[test]
    fn a_browser_that_is_not_there_has_no_profiles() {
        let dir = TempDir::new();
        assert!(profiles_at("Zen", Firefox, &dir.0.join("zen")).is_empty());
        assert!(profiles_at("Edge", Chromium, &dir.0.join("edge")).is_empty());
    }
}
