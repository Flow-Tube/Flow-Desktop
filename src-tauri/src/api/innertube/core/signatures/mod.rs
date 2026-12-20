//! Solves the signatures and `n` of a client whose formats are all signed (`TV_TIZEN`).
//!
//! Current players hide the signature transform behind runtime-indexed string arrays, so it is
//! found by parsing the whole script. That is the work of yt-dlp's solver
//! (<https://github.com/yt-dlp/ejs> 0.9.0, bundled here unchanged), run on this device against
//! the player script Flow already holds. The remote decoder ([`remote_decoder`]) is asked only
//! when that fails.

mod on_device;

use std::collections::HashMap;

pub use on_device::{CORE_JS, LIB_JS, PAGE_HTML};

use super::remote_decoder::{self, Challenge, DecoderPlayer};

/// Solved values by the challenge they answer.
#[derive(Debug, Default)]
pub struct Solved {
    pub signatures: HashMap<String, String>,
    pub n: HashMap<String, String>,
}

/// What solves a response, tied to one version of the player: the request has to name that
/// version's signature timestamp, or the signatures it gets back can't be solved.
pub enum Solver {
    OnDevice {
        player_id: String,
        signature_timestamp: i64,
    },
    Remote(DecoderPlayer),
}

#[derive(Clone, Copy, Debug)]
pub enum SolverKind {
    OnDevice,
    Remote,
}

/// The order solvers are tried in.
pub const SOLVERS: [SolverKind; 2] = [SolverKind::OnDevice, SolverKind::Remote];

impl Solver {
    /// None when this solver can't be used now.
    pub async fn open(kind: SolverKind) -> Option<Self> {
        match kind {
            SolverKind::OnDevice => on_device::open().await,
            SolverKind::Remote => remote_decoder::latest_player().await.map(Self::Remote),
        }
    }

    #[must_use]
    pub const fn signature_timestamp(&self) -> Option<i64> {
        match self {
            Self::OnDevice {
                signature_timestamp,
                ..
            } => Some(*signature_timestamp),
            Self::Remote(player) => player.signature_timestamp,
        }
    }

    pub async fn solve(&self, signatures: &[String], n: &[String]) -> Solved {
        match self {
            Self::OnDevice { player_id, .. } => on_device::solve(player_id, signatures, n)
                .await
                .unwrap_or_default(),
            Self::Remote(player) => {
                let (signatures, n) = tokio::join!(
                    remote_decoder::decode(player, Challenge::Signature, signatures),
                    remote_decoder::decode(player, Challenge::N, n),
                );
                Solved { signatures, n }
            }
        }
    }
}
