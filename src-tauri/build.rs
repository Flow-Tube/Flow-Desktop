use std::path::Path;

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
    tauri_build::build();
}
