//! The portable Windows build: a zip with an empty `portable` file next to Flow.exe. Flow then
//! keeps what it writes in that folder, `data\` for the app and `Downloads\` for downloads, so the
//! folder can be moved, kept next to another version, or deleted without leftovers. Secrets stay
//! in the Credential Manager, named after this copy, so a stolen folder carries no keys.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use tauri::utils::config::AppDirectoriesOverride;

const MARKER: &str = "portable";
const DATA: &str = "data";
const DOWNLOADS: &str = "Downloads";
const ID_FILE: &str = "portable-id";

/// The folder Flow.exe runs from, when it is a portable copy.
pub fn folder() -> Option<&'static Path> {
    static FOLDER: OnceLock<Option<PathBuf>> = OnceLock::new();
    FOLDER.get_or_init(detect).as_deref()
}

fn detect() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    marked(dir).then(|| dir.to_path_buf())
}

fn marked(dir: &Path) -> bool {
    dir.join(MARKER).is_file()
}

/// Where a portable copy keeps the app's own files.
pub fn data_dir() -> Option<PathBuf> {
    folder().map(data_in)
}

fn data_in(folder: &Path) -> PathBuf {
    folder.join(DATA)
}

/// The default download folder of a portable copy.
pub fn downloads() -> Option<PathBuf> {
    folder().map(|folder| folder.join(DOWNLOADS))
}

/// Points every app folder Tauri resolves, the web view's included, at `data\`. Runs before the
/// app is built.
pub fn apply(config: &mut tauri::Config) {
    if let Some(data) = data_dir() {
        config.app.app_directories_override = Some(AppDirectoriesOverride::Root(data));
    }
}

/// What tells this copy's keychain items apart from the installed app's and other copies'.
pub fn keychain_suffix() -> Option<&'static str> {
    static SUFFIX: OnceLock<Option<String>> = OnceLock::new();
    SUFFIX
        .get_or_init(|| {
            data_dir()
                .and_then(|data| copy_id(&data))
                .map(|id| suffix(&id))
        })
        .as_deref()
}

fn suffix(id: &str) -> String {
    format!(".portable-{id}")
}

/// A random id kept in `data\`, made on first use. It follows the folder, so a copy moved to
/// another computer looks for its keys under the same names.
fn copy_id(data: &Path) -> Option<String> {
    let path = data.join(ID_FILE);
    if let Ok(text) = std::fs::read_to_string(&path) {
        let id = text.trim();
        if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Some(id.to_owned());
        }
    }
    let id = uuid::Uuid::new_v4().simple().to_string()[..12].to_owned();
    std::fs::create_dir_all(data).ok()?;
    std::fs::write(&path, &id).ok()?;
    Some(id)
}

/// Why a portable copy can't start here, in words for the user.
pub fn startup_problem() -> Option<&'static str> {
    let folder = folder()?;
    if !writable(&data_in(folder)) {
        return Some(
            "Flow can't write to the folder it runs from, so it can't keep your data there.\n\nMove the Flow folder somewhere you can write to, such as Documents or a USB drive, and open it again.",
        );
    }
    if !webview2_installed() {
        return Some(
            "Flow needs the Microsoft Edge WebView2 Runtime, which isn't installed on this computer.\n\nInstall it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 or use the Flow installer, which installs it for you.",
        );
    }
    None
}

fn writable(data: &Path) -> bool {
    let probe = data.join(".write-check");
    let ok = std::fs::create_dir_all(data).is_ok() && std::fs::write(&probe, b"").is_ok();
    let _ = std::fs::remove_file(probe);
    ok
}

/// Microsoft's documented check: the runtime's version under `EdgeUpdate\Clients`, per machine or
/// per user.
#[cfg(windows)]
fn webview2_installed() -> bool {
    const CLIENT: &str = r"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    let machine = |path: String| windows_registry::LOCAL_MACHINE.open(path);
    [
        machine(format!(r"SOFTWARE\WOW6432Node\{CLIENT}")),
        machine(format!(r"SOFTWARE\{CLIENT}")),
        windows_registry::CURRENT_USER.open(format!(r"Software\{CLIENT}")),
    ]
    .into_iter()
    .flatten()
    .filter_map(|key| key.get_string("pv").ok())
    .any(|version| !version.is_empty() && version != "0.0.0.0")
}

#[cfg(not(windows))]
fn webview2_installed() -> bool {
    true
}

/// Shows why Flow can't start, before any window exists.
#[cfg(windows)]
pub fn show_startup_problem(message: &str) {
    use windows::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};
    use windows::core::HSTRING;
    // SAFETY: both strings outlive the call, and no owner window is passed.
    unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(message),
            &HSTRING::from("Flow"),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(not(windows))]
pub fn show_startup_problem(message: &str) {
    eprintln!("{message}");
}

/// Keeps a second launch from the same folder out, while copies in other folders and the
/// installed app run side by side: the single-instance plugin can only key on the app identifier.
/// Returns whether this is the only instance from this folder.
#[cfg(windows)]
pub fn claim_folder(folder: &Path) -> bool {
    use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError};
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::core::HSTRING;

    let name = HSTRING::from(lock_name(folder));
    // SAFETY: the name outlives the call. The handle stays open for the whole run on purpose:
    // Windows closes it when the process ends, which releases the folder.
    let created = unsafe { CreateMutexW(None, true, &name) };
    // SAFETY: reads this thread's last error, set by the call above.
    created.is_err() || unsafe { GetLastError() } != ERROR_ALREADY_EXISTS
}

#[cfg(not(windows))]
pub fn claim_folder(_folder: &Path) -> bool {
    true
}

#[cfg(any(windows, test))]
fn lock_name(folder: &Path) -> String {
    use sha2::{Digest, Sha256};
    let path = folder.to_string_lossy().to_lowercase();
    let digest = hex::encode(Sha256::digest(path.as_bytes()));
    format!(r"Local\flow-portable-{}", &digest[..24])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        std::env::temp_dir().join(format!("flow-portable-{}", uuid::Uuid::new_v4()))
    }

    #[test]
    fn only_a_marked_folder_is_portable() {
        let dir = temp_dir();
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!marked(&dir));
        std::fs::write(dir.join(MARKER), b"").unwrap();
        assert!(marked(&dir));
        // A folder named like the marker doesn't count.
        let other = temp_dir();
        std::fs::create_dir_all(other.join(MARKER)).unwrap();
        assert!(!marked(&other));
    }

    #[test]
    fn the_copy_keeps_one_id_and_replaces_a_damaged_one() {
        let data = temp_dir().join(DATA);
        let first = copy_id(&data).unwrap();
        assert_eq!(first.len(), 12);
        assert_eq!(copy_id(&data).unwrap(), first);

        std::fs::write(data.join(ID_FILE), "../../evil").unwrap();
        let replaced = copy_id(&data).unwrap();
        assert_ne!(replaced, first);
        assert!(replaced.chars().all(|c| c.is_ascii_alphanumeric()));
        assert_eq!(suffix(&replaced), format!(".portable-{replaced}"));
    }

    #[test]
    fn a_folder_is_writable_once_its_data_folder_can_be_made() {
        let data = temp_dir().join(DATA);
        assert!(writable(&data));
        assert!(!data.join(".write-check").exists());
    }

    #[test]
    fn each_folder_gets_its_own_lock_whatever_the_case() {
        let a = lock_name(Path::new(r"C:\Tools\Flow"));
        assert_eq!(a, lock_name(Path::new(r"c:\tools\flow")));
        assert_ne!(a, lock_name(Path::new(r"D:\Flow Beta")));
        assert!(a.starts_with(r"Local\flow-portable-"));
    }
}
