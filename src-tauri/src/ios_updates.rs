//! iOS release update checks, signing-mode inspection, and deduplicated update notifications.
#![cfg_attr(not(target_os = "ios"), allow(dead_code))]

use std::cmp::Ordering;
use serde::{Deserialize, Serialize};
#[cfg(target_os = "ios")]
use std::{ffi::{CStr, c_char}, sync::{LazyLock, Mutex}, time::{Duration, Instant}};
#[cfg(target_os = "ios")]
use tauri::{AppHandle, State};

#[cfg(target_os = "ios")]
const LATEST_RELEASE_API: &str = "https://api.github.com/repos/redshark-dev/Flow-iOS/releases/latest";
#[cfg(target_os = "ios")]
const RELEASES_FALLBACK_URL: &str = "https://github.com/redshark-dev/Flow-iOS/releases/latest";
#[cfg(target_os = "ios")]
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
#[cfg(target_os = "ios")]
const CACHE_TTL: Duration = Duration::from_secs(15 * 60);
#[cfg(target_os = "ios")]
const KEY_LAST_NOTIFIED_TAG: &str = "ios_last_notified_update_tag";
#[cfg(target_os = "ios")]
const KEY_AUTO_CHECK: &str = "ios_auto_update_check";

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IosInstallContext {
    #[serde(default)] pub build_tag: String,
    #[serde(default)] pub build_commit: String,
    #[serde(default)] pub distribution: String,
    #[serde(default)] pub has_developer_account: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IosUpdateInfo {
    pub current_version: String,
    pub current_tag: Option<String>,
    pub current_commit: Option<String>,
    pub latest_version: String,
    pub latest_tag: String,
    pub release_url: String,
    pub published_at: Option<String>,
    pub release_notes: Option<String>,
    pub update_available: bool,
    pub distribution: String,
    pub has_developer_account: bool,
    pub ota_install_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    html_url: String,
    #[serde(default)] published_at: Option<String>,
    #[serde(default)] body: Option<String>,
    #[serde(default)] target_commitish: Option<String>,
    #[serde(default)] assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedRelease {
    major: u64,
    minor: u64,
    patch: u64,
    pre: (u8, u64),
    ios_build: Option<(u64, u64)>,
}

fn parse_prerelease(raw: &str) -> (u8, u64) {
    let lower = raw.to_ascii_lowercase();
    for (prefix, rank) in [("alpha", 0), ("beta", 1), ("rc", 2)] {
        if let Some(rest) = lower.strip_prefix(prefix) {
            let digits: String = rest.trim_start_matches(['.', '-', '_']).chars().take_while(|c| c.is_ascii_digit()).collect();
            return (rank, digits.parse().unwrap_or(0));
        }
    }
    (3, 0)
}

fn parse_release(raw: &str) -> Option<ParsedRelease> {
    let trimmed = raw.trim().strip_prefix('v').unwrap_or(raw.trim());
    let (base, ios_build) = if let Some((left, right)) = trimmed.split_once("-ios.") {
        let mut parts = right.split('.');
        let date = parts.next().and_then(|s| s.parse::<u64>().ok())?;
        let seq = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        (left, Some((date, seq)))
    } else {
        (trimmed, None)
    };
    let (core, pre) = match base.split_once('-') {
        Some((nums, tag)) => (nums, parse_prerelease(tag)),
        None => (base, (4, 0)),
    };
    let mut nums = core.split('.');
    Some(ParsedRelease {
        major: nums.next()?.parse().ok()?,
        minor: nums.next()?.parse().ok()?,
        patch: nums.next().unwrap_or("0").parse().ok()?,
        pre,
        ios_build,
    })
}

fn commit_matches(installed_commit: Option<&str>, target: Option<&str>, body: Option<&str>) -> bool {
    let Some(short) = installed_commit.map(str::trim).filter(|s| s.len() >= 7) else { return false };
    let target_match = target
        .map(str::trim)
        .filter(|t| t.len() >= 7)
        .is_some_and(|t| {
            let short_lower = short.to_ascii_lowercase();
            let target_lower = t.to_ascii_lowercase();
            target_lower.starts_with(&short_lower) || short_lower.starts_with(&target_lower)
        });
    target_match || body.is_some_and(|text| text.contains(&format!("({short})")))
}

/// Returns true when `latest_tag` is newer than the installed Flow for iOS build.
pub(crate) fn is_newer_release(
    installed_version: &str,
    installed_tag: Option<&str>,
    installed_commit: Option<&str>,
    latest_tag: &str,
    latest_commit: Option<&str>,
    release_body: Option<&str>,
) -> bool {
    let installed_tag = installed_tag.map(str::trim).filter(|s| !s.is_empty());
    let latest_trimmed = latest_tag.trim();
    if installed_tag.is_some_and(|tag| tag == latest_trimmed) {
        return false;
    }
    let Some(latest) = parse_release(latest_trimmed) else { return false };
    let Some(current) = installed_tag.and_then(parse_release).or_else(|| parse_release(installed_version)) else {
        return false;
    };
    match (latest.major, latest.minor, latest.patch, latest.pre)
        .cmp(&(current.major, current.minor, current.patch, current.pre))
    {
        Ordering::Greater => true,
        Ordering::Less => false,
        Ordering::Equal => {
            if commit_matches(installed_commit, latest_commit, release_body) {
                return false;
            }
            matches!((current.ios_build, latest.ios_build), (Some(cur), Some(lat)) if lat > cur)
                || (current.ios_build.is_none() && latest.ios_build.is_some())
        }
    }
}

fn percent_encode_url(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for byte in input.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(*byte as char),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn ota_install_url(assets: &[GitHubAsset], has_developer_account: bool) -> Option<String> {
    if !has_developer_account {
        return None;
    }
    let manifest = assets.iter().find(|a| a.name == "manifest.plist" && a.browser_download_url.starts_with("https://"))?;
    Some(format!("itms-services://?action=download-manifest&url={}", percent_encode_url(&manifest.browser_download_url)))
}

#[cfg(target_os = "ios")]
unsafe extern "C" {
    fn flow_device_update_context() -> *mut c_char;
    fn free(pointer: *mut std::ffi::c_void);
}

#[cfg(target_os = "ios")]
fn read_install_context() -> IosInstallContext {
    let json = crate::ios_chrome::on_main_thread(crate::ios_glass::MAIN_THREAD_TIMEOUT, || unsafe {
        let raw = flow_device_update_context();
        if raw.is_null() { return String::from("{}"); }
        let text = CStr::from_ptr(raw).to_string_lossy().into_owned();
        free(raw.cast());
        text
    })
    .unwrap_or_else(|_| String::from("{}"));
    serde_json::from_str(&json).unwrap_or_default()
}

#[cfg(target_os = "ios")]
static UPDATE_CACHE: LazyLock<Mutex<Option<(Instant, IosUpdateInfo)>>> = LazyLock::new(|| Mutex::new(None));

#[cfg(target_os = "ios")]
pub(crate) async fn check_latest(app: &AppHandle, force: bool) -> Result<IosUpdateInfo, String> {
    if !force && let Ok(guard) = UPDATE_CACHE.lock() && let Some((at, info)) = guard.as_ref() && at.elapsed() < CACHE_TTL {
        return Ok(info.clone());
    }
    let current_version = app.package_info().version.to_string();
    let ctx = read_install_context();
    let current_tag = (!ctx.build_tag.trim().is_empty()).then_some(ctx.build_tag.clone());
    let current_commit = (!ctx.build_commit.trim().is_empty()).then_some(ctx.build_commit.clone());
    let response = crate::api::http::shared_client()
        .get(LATEST_RELEASE_API)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", format!("Flow-iOS/{current_version}"))
        .timeout(REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub returned HTTP {}", response.status().as_u16()));
    }
    let release: GitHubRelease = response.json().await.map_err(|e| e.to_string())?;
    let update_available = is_newer_release(&current_version, current_tag.as_deref(), current_commit.as_deref(), &release.tag_name, release.target_commitish.as_deref(), release.body.as_deref());
    let info = IosUpdateInfo {
        current_version,
        current_tag,
        current_commit,
        latest_version: release.tag_name.trim_start_matches('v').to_string(),
        latest_tag: release.tag_name,
        release_url: if release.html_url.is_empty() { RELEASES_FALLBACK_URL.to_string() } else { release.html_url },
        published_at: release.published_at,
        release_notes: release.body,
        update_available,
        distribution: if ctx.distribution.is_empty() { String::from("sideload") } else { ctx.distribution },
        has_developer_account: ctx.has_developer_account,
        ota_install_url: ota_install_url(&release.assets, ctx.has_developer_account),
    };
    if let Ok(mut guard) = UPDATE_CACHE.lock() { *guard = Some((Instant::now(), info.clone())); }
    Ok(info)
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn ios_check_app_update(app: AppHandle, force: bool) -> Result<IosUpdateInfo, String> {
    check_latest(&app, force).await
}

#[cfg(target_os = "ios")]
async fn notify_once(pool: &sqlx::SqlitePool, tag: &str, title: &str, body: &str) -> Result<bool, String> {
    if tag.trim().is_empty() { return Ok(false); }
    if matches!(crate::db::settings::get_setting(pool, KEY_LAST_NOTIFIED_TAG).await, Ok(Some(ref last)) if last == tag) {
        return Ok(false);
    }
    crate::db::settings::set_setting(pool, KEY_LAST_NOTIFIED_TAG, tag).await.map_err(|e| e.to_string())?;
    crate::ios_notifications::post_update(tag, title, body);
    Ok(true)
}

#[cfg(target_os = "ios")]
#[tauri::command]
pub async fn ios_notify_app_update(pool: State<'_, sqlx::SqlitePool>, tag: String, title: String, body: String) -> Result<bool, String> {
    notify_once(&pool, &tag, &title, &body).await
}

/// Runs during background refresh so users hear about new releases even when Flow stays closed.
#[cfg(target_os = "ios")]
pub(crate) async fn check_in_background(app: &AppHandle, pool: &sqlx::SqlitePool) {
    if matches!(crate::db::settings::get_setting(pool, KEY_AUTO_CHECK).await, Ok(Some(ref v)) if v == "false") { return; }
    let Ok(info) = check_latest(app, false).await else { return };
    if !info.update_available || info.distribution == "testflight" || info.distribution == "appstore" { return; }
    let is_de = matches!(
        crate::db::settings::get_setting(pool, "app_language").await,
        Ok(Some(ref lang)) if lang.eq_ignore_ascii_case("de") || lang.to_ascii_lowercase().starts_with("de-")
    );
    let (title, body) = if is_de {
        ("Neue Version verfügbar", format!("Flow {} ist verfügbar.", info.latest_version))
    } else {
        ("New version available", format!("Flow {} is available.", info.latest_version))
    };
    let _ = notify_once(pool, &info.latest_tag, title, &body).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_ios_build_dates_and_sequence_numbers() {
        assert!(is_newer_release("0.1.0-beta4", Some("v0.1.0-beta4-ios.20261227"), None, "v0.1.0-beta4-ios.20261228", None, None));
        assert!(is_newer_release("0.1.0-beta4", Some("v0.1.0-beta4-ios.20261228"), None, "v0.1.0-beta4-ios.20261228.2", None, None));
        assert!(!is_newer_release("0.1.0-beta4", Some("v0.1.0-beta4-ios.20261228"), None, "v0.1.0-beta4-ios.20261228", None, None));
        assert!(!is_newer_release("0.1.0-beta4", Some("v0.1.0-beta4-ios.20261228"), None, "v0.1.0-beta4-ios.20261227", None, None));
    }

    #[test]
    fn compares_semver_and_commit_match() {
        assert!(is_newer_release("0.1.0-beta4", None, None, "v0.1.0-beta5-ios.20261228", None, None));
        assert!(is_newer_release("0.1.0-beta4", None, None, "v0.1.0", None, None));
        assert!(!is_newer_release("0.2.0", None, None, "v0.1.0-beta4-ios.20261228", None, None));
        assert!(!is_newer_release("0.1.0-beta4", None, Some("7369a87"), "v0.1.0-beta4-ios.20261228", Some("7369a87c12"), None));
        assert!(is_newer_release("0.1.0-beta4", None, Some("1111111"), "v0.1.0-beta4-ios.20261228", Some("7369a87c12"), None));
        assert!(is_newer_release("0.1.0-beta4", Some("v0.1.0-beta4-ios.20261227"), Some("abcdef0"), "v0.1.0-beta4-ios.20261228", Some(""), None));
        assert!(is_newer_release("0.1.0-beta4", Some("v0.1.0-beta4-ios.20261227"), Some("abcdef0"), "v0.1.0-beta4-ios.20261228", Some("abc"), None));
    }

    #[test]
    fn ota_url_only_returned_for_developer_accounts() {
        let assets = vec![GitHubAsset {
            name: "manifest.plist".to_string(),
            browser_download_url: "https://github.com/redshark-dev/Flow-iOS/releases/download/v0.1.0/manifest.plist".to_string(),
        }];
        assert_eq!(ota_install_url(&assets, false), None);
        assert_eq!(
            ota_install_url(&assets, true).as_deref(),
            Some("itms-services://?action=download-manifest&url=https%3A%2F%2Fgithub.com%2Fredshark-dev%2FFlow-iOS%2Freleases%2Fdownload%2Fv0.1.0%2Fmanifest.plist"),
        );
    }
}
