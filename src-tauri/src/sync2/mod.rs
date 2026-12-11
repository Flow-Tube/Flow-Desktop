//! FLOW-SYNC/2: linked devices over an untrusted store. The specification and the shared test
//! vectors live in the `Flow-Tube/flow-sync` repository; this module follows them byte for byte.

#![allow(clippy::must_use_candidate)]

pub mod actions;
pub mod auto_sync;
pub mod batches;
pub mod blob;
pub mod bootstrap;
pub mod codes;
pub mod curve;
pub mod dashboard;
pub mod device;
pub mod engine;
pub mod entries;
pub mod envelope;
pub mod epoch;
pub mod error;
pub mod error_log;
pub mod forks;
pub mod gc;
pub mod group_store;
pub mod held;
pub mod http;
pub mod hybrid;
pub mod join_requests;
pub mod kdf;
pub mod kept;
pub mod keys;
pub mod lan;
pub mod lan_link;
pub mod lan_peers;
pub mod lan_runtime;
pub mod lan_sync;
pub mod left_out;
pub mod link_read;
pub mod link_task;
pub mod linking;
pub mod live;
pub mod live_hub;
pub mod live_message;
pub mod live_seal;
pub mod live_state;
pub mod mailbox;
pub mod membership;
pub mod meta;
pub mod missed_notes;
pub mod names;
pub mod network_failure;
pub mod pairing;
pub mod paths;
pub mod payload;
pub mod pipe;
pub mod profile_actions;
pub mod profile_links;
pub mod profile_names;
pub mod push;
pub mod read_budget;
pub mod recovery;
pub mod recovery_flow;
pub mod recovery_notice;
pub mod restore_removal;
pub mod roster;
pub mod rotation;
pub mod sealed;
pub mod server;
pub mod service;
pub mod setup;
pub mod snapshot;
pub mod state;
pub mod store;
pub mod store_login;
pub mod synced;
pub mod webdav;
pub mod webdav_login;
pub mod wrap;

#[cfg(test)]
mod fuzz;

pub use error::{Error, Result};

/// Copies a slice whose length the caller has already fixed.
fn array<const N: usize>(bytes: &[u8]) -> [u8; N] {
    let mut out = [0; N];
    out.copy_from_slice(bytes);
    out
}
