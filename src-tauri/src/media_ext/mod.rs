//! The Movies & TV extension host: runs third-party JS extensions on embedded `QuickJS` with a
//! Rust `flow` API. Nothing here is shared with the `YouTube` client: it has its own HTTP client,
//! cookie jars, errors and stores (host-changes Y1–Y19).

#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![allow(clippy::must_use_candidate)]

pub mod cache;
pub mod dns;
pub mod download;
pub mod encoding;
pub mod error;
pub mod external;
pub mod fixture;
pub mod host;
pub mod io;
pub mod language;
pub mod live;
pub mod manifest;
pub mod opensubtitles;
pub mod permissions;
pub mod playback;
pub mod profile;
pub mod repo;
pub mod resolve;
pub mod runtime;
pub mod sandbox;
pub mod sections;
pub mod stremio;
pub mod workers;

#[cfg(test)]
pub(crate) mod fuzz_support;
#[cfg(test)]
mod tests;
