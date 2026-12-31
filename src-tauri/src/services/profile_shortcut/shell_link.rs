//! Windows: a profile's `.lnk` on the desktop. It is found again by what it starts, not by its
//! name, so one the user renamed is still replaced and removed with its profile.

use std::io;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
    CoUninitialize, IPersistFile,
};
use windows::Win32::UI::Shell::{
    IShellLinkW, SHCNE_ASSOCCHANGED, SHCNE_CREATE, SHCNE_DELETE, SHCNE_ID, SHCNF_IDLIST,
    SHCNF_PATHW, SHChangeNotify, ShellLink,
};
use windows::core::{HSTRING, Interface, Result};

use super::file_name;
use crate::services::launcher_icon::shortcuts;
use crate::services::shell_pages::PROFILE_ARG;

pub fn create(label: &str, profile_id: &str, icon: &Path) -> io::Result<()> {
    let argument = format!("{PROFILE_ARG}{profile_id}");
    in_apartment(|| {
        let exe = std::env::current_exe()?;
        let desktop = desktop()?;
        let own = own_shortcuts(&desktop, &exe, &argument);
        let path = file_name::choose(&desktop, label, &own);
        // SAFETY: `in_apartment` initialised COM on this thread.
        unsafe { save(&path, &exe, &argument, icon) }.map_err(io::Error::other)?;
        notify(SHCNE_CREATE, &path);
        for old in own.iter().filter(|old| **old != path) {
            std::fs::remove_file(old)?;
            notify(SHCNE_DELETE, old);
        }
        // The icon file keeps its path when the avatar changes, so Explorer has to read it again.
        // SAFETY: this event takes no items.
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
        Ok(())
    })
}

pub fn remove(profile_id: &str) -> io::Result<()> {
    let argument = format!("{PROFILE_ARG}{profile_id}");
    in_apartment(|| {
        let exe = std::env::current_exe()?;
        for path in own_shortcuts(&desktop()?, &exe, &argument) {
            std::fs::remove_file(&path)?;
            notify(SHCNE_DELETE, &path);
        }
        Ok(())
    })
}

fn desktop() -> io::Result<PathBuf> {
    dirs::desktop_dir().ok_or_else(|| io::ErrorKind::NotFound.into())
}

/// Runs `work` on a thread of its own, since COM needs an apartment.
fn in_apartment(work: impl FnOnce() -> io::Result<()> + Send) -> io::Result<()> {
    std::thread::scope(|scope| {
        scope
            .spawn(|| {
                // SAFETY: paired with the call below, on a thread nothing else uses.
                unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }
                    .ok()
                    .map_err(io::Error::other)?;
                let done = work();
                // SAFETY: `work` has dropped every interface it made.
                unsafe { CoUninitialize() };
                done
            })
            .join()
            .unwrap_or_else(|_| Err(io::Error::other("the shortcut thread stopped")))
    })
}

fn own_shortcuts(desktop: &Path, exe: &Path, argument: &str) -> Vec<PathBuf> {
    let Ok(listing) = std::fs::read_dir(desktop) else {
        return Vec::new();
    };
    listing
        .filter_map(std::result::Result::ok)
        .map(|entry| entry.path())
        .filter(|path| shortcuts::is_shortcut(path))
        .filter(|path| {
            // SAFETY: only called inside `in_apartment`.
            unsafe { shortcuts::starts_with_arguments(path, exe) }
                .is_ok_and(|arguments| arguments.is_some_and(|found| found.trim() == argument))
        })
        .collect()
}

unsafe fn save(path: &Path, exe: &Path, argument: &str, icon: &Path) -> Result<()> {
    // SAFETY: the caller initialised COM on this thread.
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        link.SetPath(&HSTRING::from(exe.as_os_str()))?;
        link.SetArguments(&HSTRING::from(argument))?;
        link.SetIconLocation(&HSTRING::from(icon.as_os_str()), 0)?;
        link.cast::<IPersistFile>()?
            .Save(&HSTRING::from(path.as_os_str()), true)
    }
}

fn notify(event: SHCNE_ID, path: &Path) {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: `wide` is null-terminated and outlives the call.
    unsafe { SHChangeNotify(event, SHCNF_PATHW, Some(wide.as_ptr().cast()), None) };
}
