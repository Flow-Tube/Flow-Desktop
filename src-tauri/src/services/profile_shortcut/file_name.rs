//! Windows: the shortcut's file name, which is also the text under its icon.

use std::path::{Path, PathBuf};

/// Where to save the shortcut called `label`: over one that is already this profile's, and never
/// over another file.
pub fn choose(folder: &Path, label: &str, own: &[PathBuf]) -> PathBuf {
    let stem = stem(label);
    let named = |name: &str| folder.join(format!("{name}.lnk"));
    let free = |path: &PathBuf| own.contains(path) || !path.exists();
    std::iter::once(named(&stem))
        .chain((2u32..100).map(|number| named(&format!("{stem} ({number})"))))
        .find(free)
        .unwrap_or_else(|| named(&stem))
}

/// `label` without what a Windows file name can't hold.
fn stem(label: &str) -> String {
    let clean = label.replace(|c: char| c.is_control() || r#"<>:"/\|?*"#.contains(c), " ");
    clean.trim_matches([' ', '.']).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_name_is_one_windows_allows() {
        assert_eq!(stem("Study - Flow"), "Study - Flow");
        assert_eq!(stem(r"..\Kids: TV? - Flow"), "Kids  TV  - Flow");
    }

    #[test]
    fn replaces_its_own_shortcut_and_never_another_file() {
        let dir = std::env::temp_dir().join(format!("flow-lnk-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let first = dir.join("Study - Flow.lnk");
        assert_eq!(choose(&dir, "Study - Flow", &[]), first);
        std::fs::write(&first, b"").unwrap();
        assert_eq!(
            choose(&dir, "Study - Flow", &[]),
            dir.join("Study - Flow (2).lnk")
        );
        assert_eq!(
            choose(&dir, "Study - Flow", std::slice::from_ref(&first)),
            first
        );
        std::fs::remove_dir_all(dir).unwrap();
    }
}
