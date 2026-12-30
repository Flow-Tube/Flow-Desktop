//! Linux: Flow's entry in the app menu. A system entry (deb, rpm) gets a copy in the user's own
//! applications folder with the picked icon, which desktops use in its place; an entry already in
//! that folder (an `AppImage` integration) is edited where it is. The usual icon removes the copy
//! or restores the entry's own icon. A profile's own entry keeps its avatar.

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use crate::services::shell_pages::opens_a_profile;

/// The picture an entry shows, on every entry Flow changed.
const PICKED: &str = "X-Flow-App-Icon";
/// The icon an edited entry had before, to give it back.
const ORIGINAL: &str = "X-Flow-Original-Icon";
/// Marks a copy Flow made of a system entry, which it removes again.
const COPY: &str = "X-Flow-Icon-Copy";
const GROUP: &str = "[Desktop Entry]";

pub struct Dirs {
    pub data_home: PathBuf,
    pub data_dirs: Vec<PathBuf>,
}

impl Dirs {
    #[cfg(target_os = "linux")]
    pub fn from_env() -> Option<Self> {
        let data_home = std::env::var_os("XDG_DATA_HOME")
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .or_else(|| {
                std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share"))
            })?;
        let data_dirs = std::env::var("XDG_DATA_DIRS")
            .ok()
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "/usr/local/share:/usr/share".into())
            .split(':')
            .filter(|dir| !dir.is_empty())
            .map(PathBuf::from)
            .collect();
        Some(Self {
            data_home,
            data_dirs,
        })
    }
}

enum Next {
    Write(String),
    Delete,
    Keep,
}

/// Gives every entry that starts one of `programs` the icon at `icon` (named after its picture),
/// or its usual icon for `None`. Returns how many entries changed.
pub fn update(
    dirs: &Dirs,
    programs: &[String],
    icon: Option<(&str, &Path)>,
) -> std::io::Result<usize> {
    let user_apps = dirs.data_home.join("applications");
    let system_apps: Vec<PathBuf> = dirs
        .data_dirs
        .iter()
        .map(|dir| dir.join("applications"))
        .filter(|dir| *dir != user_apps)
        .collect();
    let system_entry = |name: &OsString| {
        system_apps
            .iter()
            .map(|dir| dir.join(name))
            .find_map(|path| std::fs::read_to_string(path).ok())
    };

    let mut changed = 0;
    let mut handled: HashSet<OsString> = HashSet::new();
    for (path, text) in entries(&user_apps) {
        let copy = has_key(&text, COPY);
        if !copy && !has_key(&text, PICKED) && !starts(&text, programs) {
            continue;
        }
        let Some(name) = path.file_name().map(ToOwned::to_owned) else {
            continue;
        };
        let next = match icon {
            // A copy is made again from the system entry, which an update may have changed.
            Some((picture, file)) if copy => Next::Write(with_icon(
                &system_entry(&name).unwrap_or_else(|| text.clone()),
                picture,
                file,
                true,
            )),
            Some((picture, file)) => Next::Write(with_icon(&text, picture, file, false)),
            None => without_icon(&text),
        };
        handled.insert(name);
        changed += apply(&path, &text, next)?;
    }

    if let Some((picture, file)) = icon {
        for dir in &system_apps {
            for (path, text) in entries(dir) {
                let Some(name) = path.file_name().map(ToOwned::to_owned) else {
                    continue;
                };
                if handled.contains(&name) || !starts(&text, programs) {
                    continue;
                }
                std::fs::create_dir_all(&user_apps)?;
                let copy = user_apps.join(&name);
                handled.insert(name);
                changed += apply(
                    &copy,
                    "",
                    Next::Write(with_icon(&text, picture, file, true)),
                )?;
            }
        }
    }
    Ok(changed)
}

fn apply(path: &Path, text: &str, next: Next) -> std::io::Result<usize> {
    match next {
        Next::Write(next) if next != text => std::fs::write(path, next).map(|()| 1),
        Next::Delete => std::fs::remove_file(path).map(|()| 1),
        Next::Write(_) | Next::Keep => Ok(0),
    }
}

fn entries(dir: &Path) -> Vec<(PathBuf, String)> {
    let Ok(listing) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    listing
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension == "desktop")
        })
        .filter_map(|path| std::fs::read_to_string(&path).ok().map(|text| (path, text)))
        .collect()
}

/// The `[Desktop Entry]` group's line range, header excluded.
fn group(lines: &[&str]) -> Option<(usize, usize)> {
    let header = lines.iter().position(|line| line.trim() == GROUP)?;
    let end = lines[header + 1..]
        .iter()
        .position(|line| line.trim_start().starts_with('['))
        .map_or(lines.len(), |offset| header + 1 + offset);
    Some((header + 1, end))
}

fn value<'a>(text: &'a str, key: &str) -> Option<&'a str> {
    let lines: Vec<&str> = text.lines().collect();
    let (start, end) = group(&lines)?;
    lines[start..end].iter().find_map(|line| {
        let (name, value) = line.split_once('=')?;
        (name.trim() == key).then_some(value.trim())
    })
}

fn has_key(text: &str, key: &str) -> bool {
    value(text, key).is_some()
}

/// The program the entry's command starts, after any `env NAME=value` in front.
fn program(text: &str) -> Option<&str> {
    value(text, "Exec")?
        .split_whitespace()
        .find(|word| *word != "env" && !word.contains('='))
        .map(|word| word.trim_matches(|c| c == '"' || c == '\''))
}

fn starts(text: &str, programs: &[String]) -> bool {
    !value(text, "Exec").is_some_and(opens_a_profile)
        && program(text).is_some_and(|program| programs.iter().any(|known| known == program))
}

/// The entry with `Icon` set to `file`, noting the picture and, the first time, the icon it had.
fn with_icon(text: &str, picture: &str, file: &Path, copy: bool) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let Some((start, end)) = group(&lines) else {
        return text.to_string();
    };
    let original = (!copy && !has_key(text, ORIGINAL))
        .then(|| value(text, "Icon").unwrap_or_default().to_string());
    let ours = [PICKED, COPY, "Icon"];
    let mut added = vec![
        format!("Icon={}", file.display()),
        format!("{PICKED}={picture}"),
    ];
    if let Some(original) = original {
        added.push(format!("{ORIGINAL}={original}"));
    }
    if copy {
        added.push(format!("{COPY}=true"));
        // Desktops hide an entry whose program is gone, so uninstalling Flow leaves no copy behind.
        if let Some(program) = program(text).filter(|_| !has_key(text, "TryExec")) {
            added.push(format!("TryExec={program}"));
        }
    }
    rebuild(&lines, start, end, &ours, &added)
}

fn without_icon(text: &str) -> Next {
    if has_key(text, COPY) {
        return Next::Delete;
    }
    let Some(original) = value(text, ORIGINAL) else {
        return Next::Keep;
    };
    let lines: Vec<&str> = text.lines().collect();
    let Some((start, end)) = group(&lines) else {
        return Next::Keep;
    };
    let added: Vec<String> = (!original.is_empty())
        .then(|| format!("Icon={original}"))
        .into_iter()
        .collect();
    Next::Write(rebuild(
        &lines,
        start,
        end,
        &[PICKED, ORIGINAL, "Icon"],
        &added,
    ))
}

/// The lines with `drop`'s keys taken out of the group and `added` put at its top.
fn rebuild(lines: &[&str], start: usize, end: usize, drop: &[&str], added: &[String]) -> String {
    let mut out: Vec<String> = lines[..start].iter().map(ToString::to_string).collect();
    out.extend(added.iter().cloned());
    out.extend(
        lines[start..end]
            .iter()
            .filter(|line| {
                line.split_once('=')
                    .is_none_or(|(key, _)| !drop.contains(&key.trim()))
            })
            .map(ToString::to_string),
    );
    out.extend(lines[end..].iter().map(ToString::to_string));
    let mut text = out.join("\n");
    text.push('\n');
    text
}

#[cfg(test)]
mod tests {
    use super::{Dirs, update};
    use std::path::{Path, PathBuf};

    const SYSTEM: &str = "[Desktop Entry]\nName=Flow\nExec=flow-desktop %u\nIcon=flow-desktop\nType=Application\n\n[Desktop Action new-window]\nName=New window\nExec=flow-desktop --new-window\n";

    struct Tree {
        root: PathBuf,
        dirs: Dirs,
    }

    fn tree(name: &str) -> Tree {
        let root =
            std::env::temp_dir().join(format!("flow-launcher-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let dirs = Dirs {
            data_home: root.join("home"),
            data_dirs: vec![root.join("usr")],
        };
        std::fs::create_dir_all(root.join("usr/applications")).unwrap();
        Tree { root, dirs }
    }

    fn programs() -> Vec<String> {
        vec!["flow-desktop".into(), "/opt/Flow.AppImage".into()]
    }

    fn read(path: PathBuf) -> Option<String> {
        std::fs::read_to_string(path).ok()
    }

    #[test]
    fn copies_a_system_entry_with_the_picked_icon_and_removes_it_again() {
        let tree = tree("copy");
        std::fs::write(tree.root.join("usr/applications/Flow.desktop"), SYSTEM).unwrap();
        std::fs::write(
            tree.root.join("usr/applications/other.desktop"),
            SYSTEM.replace("flow-desktop", "other"),
        )
        .unwrap();
        let icon = Path::new("/data/app-icons/ghost.png");

        assert_eq!(
            update(&tree.dirs, &programs(), Some(("ghost", icon))).unwrap(),
            1
        );
        let copy = read(tree.root.join("home/applications/Flow.desktop")).unwrap();
        assert!(copy.contains("Icon=/data/app-icons/ghost.png\n"));
        assert!(copy.contains("X-Flow-App-Icon=ghost\n"));
        assert!(copy.contains("TryExec=flow-desktop\n"));
        assert!(!copy.contains("Icon=flow-desktop"));
        assert!(copy.contains("[Desktop Action new-window]\nName=New window\n"));
        assert!(read(tree.root.join("home/applications/other.desktop")).is_none());
        assert_eq!(
            read(tree.root.join("usr/applications/Flow.desktop")).unwrap(),
            SYSTEM
        );

        assert_eq!(
            update(&tree.dirs, &programs(), Some(("ghost", icon))).unwrap(),
            0,
            "nothing to change"
        );
        assert_eq!(update(&tree.dirs, &programs(), None).unwrap(), 1);
        assert!(read(tree.root.join("home/applications/Flow.desktop")).is_none());
        let _ = std::fs::remove_dir_all(&tree.root);
    }

    #[test]
    fn a_copy_follows_an_updated_system_entry() {
        let tree = tree("follow");
        let system = tree.root.join("usr/applications/Flow.desktop");
        std::fs::write(&system, SYSTEM).unwrap();
        let icon = Path::new("/data/ghost.png");
        update(&tree.dirs, &programs(), Some(("ghost", icon))).unwrap();
        std::fs::write(
            &system,
            SYSTEM.replace("Name=Flow\n", "Name=Flow\nKeywords=YouTube;\n"),
        )
        .unwrap();
        update(&tree.dirs, &programs(), Some(("amoled", icon))).unwrap();
        let copy = read(tree.root.join("home/applications/Flow.desktop")).unwrap();
        assert!(copy.contains("Keywords=YouTube;"));
        assert!(copy.contains("X-Flow-App-Icon=amoled\n"));
        let _ = std::fs::remove_dir_all(&tree.root);
    }

    #[test]
    fn edits_a_user_entry_in_place_and_restores_its_icon() {
        let tree = tree("inplace");
        std::fs::create_dir_all(tree.root.join("home/applications")).unwrap();
        let entry = tree.root.join("home/applications/appimagekit-flow.desktop");
        let original = "[Desktop Entry]\nName=Flow\nExec=env DESKTOPINTEGRATION=1 \"/opt/Flow.AppImage\" %u\nIcon=appimagekit_flow\n";
        std::fs::write(&entry, original).unwrap();

        update(
            &tree.dirs,
            &programs(),
            Some(("ghost", Path::new("/data/ghost.png"))),
        )
        .unwrap();
        let edited = read(entry.clone()).unwrap();
        assert!(edited.contains("Icon=/data/ghost.png\n"));
        assert!(edited.contains("X-Flow-Original-Icon=appimagekit_flow\n"));

        update(
            &tree.dirs,
            &programs(),
            Some(("amoled", Path::new("/data/amoled.png"))),
        )
        .unwrap();
        let again = read(entry.clone()).unwrap();
        assert!(
            again.contains("X-Flow-Original-Icon=appimagekit_flow\n"),
            "keeps the first icon"
        );
        assert_eq!(
            again
                .lines()
                .filter(|line| line.starts_with("Icon="))
                .count(),
            1
        );

        update(&tree.dirs, &programs(), None).unwrap();
        let restored = read(entry).unwrap();
        assert!(restored.contains("Icon=appimagekit_flow\n"));
        assert!(!restored.contains("X-Flow-"));
        let _ = std::fs::remove_dir_all(&tree.root);
    }

    #[test]
    fn a_profiles_entry_keeps_its_avatar() {
        let tree = tree("profile");
        std::fs::create_dir_all(tree.root.join("home/applications")).unwrap();
        let entry = tree.root.join("home/applications/flow.profile-a.desktop");
        let text = "[Desktop Entry]\nExec=\"/opt/Flow.AppImage\" --profile=a\nIcon=/data/a.png\n";
        std::fs::write(&entry, text).unwrap();
        let icon = Path::new("/data/ghost.png");
        for picked in [Some(("ghost", icon)), None] {
            assert_eq!(update(&tree.dirs, &programs(), picked).unwrap(), 0);
        }
        assert_eq!(read(entry).unwrap(), text);
        let _ = std::fs::remove_dir_all(&tree.root);
    }

    #[test]
    fn leaves_an_entry_the_user_made_for_another_program() {
        let tree = tree("others");
        std::fs::create_dir_all(tree.root.join("home/applications")).unwrap();
        let entry = tree.root.join("home/applications/mine.desktop");
        let text = "[Desktop Entry]\nExec=flow-desktop-fork\nIcon=mine\n";
        std::fs::write(&entry, text).unwrap();
        update(
            &tree.dirs,
            &programs(),
            Some(("ghost", Path::new("/data/ghost.png"))),
        )
        .unwrap();
        assert_eq!(read(entry).unwrap(), text);
        let _ = std::fs::remove_dir_all(&tree.root);
    }
}
