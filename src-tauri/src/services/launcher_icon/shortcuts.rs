//! Windows: the shortcuts that start Flow, in the Start menu, on the desktop and pinned to the
//! taskbar, show the picked icon from an .ico in Flow's data folder. Shortcuts of other programs
//! are only read, and a profile's own shortcut keeps its avatar.

use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
    CoUninitialize, IPersistFile, STGM_READ, STGM_READWRITE,
};
use windows::Win32::UI::Shell::{
    IShellLinkW, SHCNE_ASSOCCHANGED, SHCNE_UPDATEITEM, SHCNF_IDLIST, SHCNF_PATHW, SHChangeNotify,
    ShellLink,
};
use windows::core::{HSTRING, Interface, PCWSTR, Result};

use crate::services::shell_pages::opens_a_profile;

/// Points Flow's shortcuts at `icon`, or back at Flow's own icon for `None`. Returns how many
/// changed. Runs on a thread of its own, since COM needs an apartment.
pub fn update(icon: Option<&Path>) -> usize {
    let Ok(exe) = std::env::current_exe() else {
        return 0;
    };
    let mut changed = 0;
    // SAFETY: COM calls on interfaces this function owns, on a thread it initialises and
    // uninitialises around them.
    unsafe {
        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return 0;
        }
        for shortcut in shortcuts() {
            match point(&shortcut, &exe, icon) {
                Ok(true) => changed += 1,
                Ok(false) => {}
                Err(error) => tracing::debug!(%error, "could not update a shortcut's icon"),
            }
        }
        if changed > 0 {
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
        }
        CoUninitialize();
    }
    changed
}

/// The `.lnk` files where installers and Windows keep shortcuts, one folder deep.
fn shortcuts() -> Vec<PathBuf> {
    let env = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let mut folders = Vec::new();
    if let Some(app_data) = env("APPDATA") {
        folders.push(app_data.join(r"Microsoft\Windows\Start Menu\Programs"));
        folders
            .push(app_data.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"));
        folders
            .push(app_data.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\StartMenu"));
    }
    if let Some(program_data) = env("ProgramData") {
        folders.push(program_data.join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    folders.extend(dirs::desktop_dir());
    if let Some(public) = env("PUBLIC") {
        folders.push(public.join("Desktop"));
    }

    let mut found = Vec::new();
    for folder in folders {
        let Ok(listing) = std::fs::read_dir(&folder) else {
            continue;
        };
        for path in listing
            .filter_map(std::result::Result::ok)
            .map(|entry| entry.path())
        {
            if path.is_dir() {
                if let Ok(inner) = std::fs::read_dir(&path) {
                    found.extend(
                        inner
                            .filter_map(std::result::Result::ok)
                            .map(|entry| entry.path())
                            .filter(|path| is_shortcut(path)),
                    );
                }
            } else if is_shortcut(&path) {
                found.push(path);
            }
        }
    }
    found
}

pub fn is_shortcut(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("lnk"))
}

/// The arguments `shortcut` starts `exe` with, or `None` when it starts something else.
pub unsafe fn starts_with_arguments(shortcut: &Path, exe: &Path) -> Result<Option<String>> {
    // SAFETY: the caller initialised COM on this thread.
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        let path = HSTRING::from(shortcut.as_os_str());
        link.cast::<IPersistFile>()?.Load(&path, STGM_READ)?;
        arguments_for(&link, exe)
    }
}

unsafe fn arguments_for(link: &IShellLinkW, exe: &Path) -> Result<Option<String>> {
    // SAFETY: the caller initialised COM on this thread and loaded `link`.
    unsafe {
        let mut target = [0u16; 1024];
        link.GetPath(&mut target, std::ptr::null_mut(), 0)?;
        if !same_path(&from_wide(&target), &exe.to_string_lossy()) {
            return Ok(None);
        }
        let mut arguments = [0u16; 1024];
        link.GetArguments(&mut arguments)?;
        Ok(Some(from_wide(&arguments)))
    }
}

/// Gives `shortcut` the icon when it starts `exe`; false when it starts something else,
/// opens one profile or already shows it.
unsafe fn point(shortcut: &Path, exe: &Path, icon: Option<&Path>) -> Result<bool> {
    // SAFETY: the caller initialised COM on this thread.
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        let file: IPersistFile = link.cast()?;
        let path = HSTRING::from(shortcut.as_os_str());
        file.Load(&path, STGM_READWRITE)?;

        if arguments_for(&link, exe)?.is_none_or(|arguments| opens_a_profile(&arguments)) {
            return Ok(false);
        }
        let mut current = [0u16; 1024];
        let mut index = 0;
        link.GetIconLocation(&mut current, &mut index)?;
        let current = from_wide(&current);
        let wanted = icon.unwrap_or(exe).to_string_lossy().into_owned();
        // A shortcut with no icon of its own shows the program's, which is the usual icon.
        let shows_wanted = if current.is_empty() {
            icon.is_none()
        } else {
            same_path(&current, &wanted) && index == 0
        };
        if shows_wanted {
            return Ok(false);
        }
        link.SetIconLocation(&HSTRING::from(wanted.as_str()), 0)?;
        file.Save(PCWSTR::null(), true)?;
        let wide: Vec<u16> = shortcut.as_os_str().encode_wide().chain([0]).collect();
        SHChangeNotify(
            SHCNE_UPDATEITEM,
            SHCNF_PATHW,
            Some(wide.as_ptr().cast()),
            None,
        );
        Ok(true)
    }
}

fn from_wide(buffer: &[u16]) -> String {
    let end = buffer
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..end])
}

fn same_path(left: &str, right: &str) -> bool {
    let normal = |path: &str| path.replace('/', "\\").to_lowercase();
    normal(left) == normal(right)
}
