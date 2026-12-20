//! Each frame of a crash as a module and an offset into it (#1025). Windows builds carry no
//! symbols, so the standard backtrace there is all `<unknown>`; with the offsets, the PDB that CI
//! keeps for every nightly names each function. Other systems return nothing here.

use std::fmt::Write as _;

/// The frames of the calling thread, one `index: module+offset` line each.
#[cfg(windows)]
pub fn module_offsets() -> String {
    use std::ffi::c_void;

    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::System::Diagnostics::Debug::RtlCaptureStackBackTrace;
    use windows::Win32::System::LibraryLoader::{
        GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS, GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
        GetModuleFileNameW, GetModuleHandleExW,
    };
    use windows::core::PCWSTR;

    let mut frames = [std::ptr::null_mut::<c_void>(); 128];
    // SAFETY: the call writes at most `frames.len()` addresses into the buffer it is given.
    let count = unsafe { RtlCaptureStackBackTrace(0, &mut frames, None) };
    let mut out = String::new();
    for (index, &address) in frames.iter().take(usize::from(count)).enumerate() {
        let mut module = HMODULE::default();
        // SAFETY: with FROM_ADDRESS the name argument is read as an address inside a module, not
        // as a string, and UNCHANGED_REFCOUNT leaves no handle to free.
        let found = unsafe {
            GetModuleHandleExW(
                GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS
                    | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                PCWSTR(address.cast::<u16>().cast_const()),
                &raw mut module,
            )
        }
        .is_ok();
        let place = found.then(|| {
            let mut path = [0u16; 520];
            // SAFETY: the call writes at most `path.len()` units and returns how many it wrote.
            let len = unsafe { GetModuleFileNameW(Some(module), &mut path) } as usize;
            let path = String::from_utf16_lossy(&path[..len.min(path.len())]);
            (file_name(&path).to_owned(), module.0 as usize)
        });
        push_frame(
            &mut out,
            index,
            address as usize,
            place.as_ref().map(|(name, base)| (name.as_str(), *base)),
        );
    }
    out
}

#[cfg(not(windows))]
pub fn module_offsets() -> String {
    String::new()
}

/// Only the file name: the folder can hold the user's name.
#[cfg_attr(not(windows), allow(dead_code))]
fn file_name(path: &str) -> &str {
    path.rsplit(['\\', '/']).next().unwrap_or(path)
}

#[cfg_attr(not(windows), allow(dead_code))]
fn push_frame(out: &mut String, index: usize, address: usize, module: Option<(&str, usize)>) {
    let _ = match module {
        Some((name, base)) if !name.is_empty() && address >= base => {
            writeln!(out, "{index:>4}: {name}+{:#x}", address - base)
        }
        _ => writeln!(out, "{index:>4}: {address:#x}"),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frame_is_its_module_and_offset() {
        let mut out = String::new();
        push_frame(
            &mut out,
            7,
            0x7ff6_1234_5678,
            Some(("flow.exe", 0x7ff6_1200_0000)),
        );
        push_frame(&mut out, 8, 0x1234, None);
        push_frame(&mut out, 9, 0x10, Some(("", 0)));
        assert_eq!(out, "   7: flow.exe+0x345678\n   8: 0x1234\n   9: 0x10\n");
    }

    #[test]
    fn a_module_path_keeps_only_its_file_name() {
        assert_eq!(
            file_name(r"C:\Users\someone\AppData\Local\Flow\flow.exe"),
            "flow.exe"
        );
        assert_eq!(file_name("/usr/lib/flow"), "flow");
        assert_eq!(file_name("flow.exe"), "flow.exe");
    }
}
