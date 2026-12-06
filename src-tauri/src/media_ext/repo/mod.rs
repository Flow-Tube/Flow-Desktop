//! Source lists: adding one (trust on first use), installing and updating its extensions, and
//! loading the enabled ones.

pub mod catalog;
pub mod index;
pub mod sync;

#[cfg(test)]
mod tests;

use std::path::PathBuf;

/// The app's source-list state: where scripts live, and one lock so two checks never install
/// into the same folder at once.
pub struct MediaSources {
    pub dir: PathBuf,
    pub busy: tokio::sync::Mutex<()>,
}

impl MediaSources {
    pub fn new(app_data_dir: &std::path::Path) -> Self {
        Self {
            dir: sync::scripts_dir(app_data_dir),
            busy: tokio::sync::Mutex::new(()),
        }
    }
}
