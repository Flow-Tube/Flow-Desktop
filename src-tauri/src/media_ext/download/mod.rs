//! Saving a movie or episode to disk for offline watching. Streams are fetched through the same
//! `/mext/` relay code the player uses, so every fix that makes a stream play also applies here,
//! and written as one MP4 file per title (single files are kept as they come).

pub mod fmp4_in;
pub mod hls;
pub(crate) mod job;
pub(crate) mod manager;
pub mod media;
pub mod nal;
pub mod paths;
pub(crate) mod recover;
pub mod request;
pub mod sidecar;
pub mod subtitles;
pub mod ts;
pub mod writer;
