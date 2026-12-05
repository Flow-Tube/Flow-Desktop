use std::path::Path;
use std::process::Command;

/// Values a developer keeps on their own machine, in `src-tauri/.env.local` (ignored by git as
/// `*.local`). The environment wins, so CI's secrets are untouched. Values are never printed.
const LOCAL_ENV: &str = ".env.local";
const LOCAL_KEYS: [&str; 1] = ["TMDB_READ_TOKEN"];

fn local_env() {
    println!("cargo:rerun-if-changed={LOCAL_ENV}");
    for key in LOCAL_KEYS {
        println!("cargo:rerun-if-env-changed={key}");
    }
    let Ok(text) = std::fs::read_to_string(Path::new(LOCAL_ENV)) else {
        return;
    };
    for line in text.lines().map(str::trim) {
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim().trim_start_matches("export ").trim();
        let value = value.trim().trim_matches('"').trim_matches('\'');
        if LOCAL_KEYS.contains(&key)
            && !value.is_empty()
            && !value.contains(char::is_whitespace)
            && std::env::var_os(key).is_none()
        {
            println!("cargo:rustc-env={key}={value}");
        }
    }
}

fn main() {
    local_env();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        build_dock_tile();
    }
    tauri_build::build()
}

/// Builds the Dock tile plug-in that `tauri.macos.conf.json` copies into the app, so the picked
/// app icon shows in the Dock while Flow is closed. It is built for both Mac processors whatever
/// the app's target, because the Dock loads it, and signed ad hoc like the app.
fn build_dock_tile() {
    const SOURCE: &str = "macos/dock-tile";
    const ICONS: &str = "icons/app-icons/dock";
    const BUNDLE: &str = "gen/dock-tile/AppIconDockTile.docktileplugin";
    println!("cargo:rerun-if-changed={SOURCE}");
    println!("cargo:rerun-if-changed={ICONS}");

    if let Err(error) = try_build_dock_tile(Path::new(SOURCE), Path::new(ICONS), Path::new(BUNDLE))
    {
        println!("cargo:warning=Could not build the Dock tile plug-in: {error}");
    }
}

fn try_build_dock_tile(source: &Path, icons: &Path, bundle: &Path) -> Result<(), String> {
    if bundle.exists() {
        std::fs::remove_dir_all(bundle).map_err(|error| error.to_string())?;
    }
    let contents = bundle.join("Contents");
    let resources = contents.join("Resources");
    std::fs::create_dir_all(contents.join("MacOS")).map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&resources).map_err(|error| error.to_string())?;
    std::fs::copy(source.join("Info.plist"), contents.join("Info.plist"))
        .map_err(|error| error.to_string())?;
    for entry in std::fs::read_dir(icons).map_err(|error| error.to_string())? {
        let path = entry.map_err(|error| error.to_string())?.path();
        if path.extension().is_some_and(|extension| extension == "png")
            && let Some(name) = path.file_name()
        {
            std::fs::copy(&path, resources.join(name)).map_err(|error| error.to_string())?;
        }
    }

    run(Command::new("xcrun")
        .args([
            "clang",
            "-fobjc-arc",
            "-bundle",
            "-O2",
            "-arch",
            "arm64",
            "-arch",
            "x86_64",
            "-mmacosx-version-min=13.0",
            "-framework",
            "AppKit",
            "-o",
        ])
        .arg(contents.join("MacOS/AppIconDockTile"))
        .arg(source.join("AppIconDockTile.m")))?;
    run(Command::new("codesign")
        .args(["--force", "--sign", "-", "--timestamp=none"])
        .arg(bundle))
}

fn run(command: &mut Command) -> Result<(), String> {
    let output = command.output().map_err(|error| error.to_string())?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}
