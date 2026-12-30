//! Linux: a profile's entry in the app menu.

use std::path::Path;

use crate::services::shell_pages::PROFILE_ARG;

pub fn file_name(identifier: &str, profile_id: &str) -> String {
    format!("{identifier}.profile-{profile_id}.desktop")
}

pub fn text(label: &str, program: &Path, profile_id: &str, icon: &Path) -> String {
    let label = string(&label.replace(char::is_control, " "));
    let exec = string(&quoted(&program.to_string_lossy()));
    let try_exec = string(&program.to_string_lossy());
    let icon = string(&icon.to_string_lossy());
    // Desktops hide an entry whose TryExec is gone, so uninstalling Flow leaves none behind.
    format!(
        "[Desktop Entry]\nType=Application\nName={label}\nExec={exec} {PROFILE_ARG}{profile_id}\nTryExec={try_exec}\nIcon={icon}\nTerminal=false\nCategories=AudioVideo;Video;Player;\n"
    )
}

/// A value of the specification's `string` type.
fn string(value: &str) -> String {
    value.replace('\\', "\\\\")
}

/// One argument of an `Exec` line, where `%` starts a field code.
fn quoted(argument: &str) -> String {
    let mut out = String::from("\"");
    for c in argument.chars() {
        match c {
            '"' | '`' | '$' | '\\' => out.extend(['\\', c]),
            '%' => out.push_str("%%"),
            _ => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_entry_starts_flow_in_the_profile() {
        assert_eq!(
            text(
                "Study - Flow",
                Path::new("/home/me/My Apps/Flow.AppImage"),
                "ab-1",
                Path::new("/data/ab-1.png"),
            ),
            "[Desktop Entry]\nType=Application\nName=Study - Flow\nExec=\"/home/me/My Apps/Flow.AppImage\" --profile=ab-1\nTryExec=/home/me/My Apps/Flow.AppImage\nIcon=/data/ab-1.png\nTerminal=false\nCategories=AudioVideo;Video;Player;\n"
        );
        assert_eq!(
            file_name("io.github.aedev.flow.desktop", "ab-1"),
            "io.github.aedev.flow.desktop.profile-ab-1.desktop"
        );
    }

    #[test]
    fn a_name_or_path_cant_add_a_line_or_a_command() {
        let entry = text(
            "Me\nExec=evil",
            Path::new("/opt/100%/$(x)`\"\\"),
            "a",
            Path::new("/i.png"),
        );
        assert_eq!(
            entry
                .lines()
                .filter(|line| line.starts_with("Exec="))
                .collect::<Vec<_>>(),
            [r#"Exec="/opt/100%%/\\$(x)\\`\\"\\\\" --profile=a"#]
        );
        assert!(entry.contains("Name=Me Exec=evil\n"));
    }
}
