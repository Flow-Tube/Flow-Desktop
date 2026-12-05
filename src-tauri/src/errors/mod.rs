use serde::Serialize;

pub type AppResult<T> = Result<T, AppError>;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Validation error: {0}")]
    Validation(String),

    #[error("Extractor error: {0}")]
    Extractor(String),

    #[error("Age-restricted content: {0}")]
    AgeRestricted(String),

    #[error("Private content: {0}")]
    PrivateContent(String),

    #[error("Paid content: {0}")]
    PaidContent(String),

    #[error("Members-only content: {0}")]
    MembersOnly(String),

    /// A premiere or scheduled stream that has not started, with its start in
    /// epoch milliseconds when known.
    #[error("Upcoming: {0}")]
    LiveUpcoming(String, Option<u64>),

    #[error("Geographic restriction: {0}")]
    GeographicRestriction(String),

    #[error("YouTube Music Premium content: {0}")]
    MusicPremium(String),

    #[error("Bot check required: {0}")]
    BotCheckRequired(String),

    /// A bot check that also held for a fresh visitor identity.
    #[error("Network blocked: {0}")]
    NetworkWall(String),

    #[error("Account terminated: {0}")]
    AccountTerminated(String),

    #[error("Content not available: {0}")]
    ContentNotAvailable(String),

    /// The request timed out, the connection failed, or the server had an error.
    #[error("Network error: {0}")]
    Network(String),

    /// The server asked Flow to slow down (HTTP 429).
    #[error("Rate limited: {0}")]
    RateLimited(String),

    #[error("Database error: {0}")]
    Database(#[from] sqlx::Error),

    /// A scrobbling service refused the user name, password or token; the text is its own.
    #[error("{0}")]
    ScrobbleSignInRejected(String),

    /// Last.fm sign-in needs an API key this build does not have.
    #[error("{0}")]
    ScrobbleKeyMissing(String),

    /// Movies & TV needs a TMDB key and this build has none (and the user set none).
    #[error("{0}")]
    TitlesKeyMissing(String),

    /// TMDB refused the TMDB key in use.
    #[error("{0}")]
    TitlesKeyRejected(String),

    /// A Movies & TV source site blocked the request or showed a captcha.
    #[error("{0}")]
    ExtensionBlocked(String),

    /// A Movies & TV extension broke: a script error, a timeout or a bad result.
    #[error("{0}")]
    ExtensionFailed(String),

    /// Every enabled source was asked and none had the title.
    #[error("{0}")]
    NoSourcesFound(String),

    /// A source repository's index is signed with a key other than the one pinned for it.
    #[error("{0}")]
    ExtensionRepoUntrusted(String),

    /// An extension needs a newer extension API than this build has.
    #[error("{0}")]
    ExtensionIncompatible(String),

    /// The system keychain that holds scrobbling sessions cannot be used.
    #[error("Keychain error: {0}")]
    Keychain(String),

    /// A sixth profile was asked for; carries the limit.
    #[error("You can have up to {0} profiles")]
    ProfileLimit(usize),

    /// A profile name that is blank, too long or already used; carries `blank`, `tooLong` or
    /// `taken`.
    #[error("{0}")]
    ProfileName(&'static str),

    #[error("Profile not found: {0}")]
    ProfileNotFound(String),

    /// Default and the profile in use can't be deleted.
    #[error("Profile in use: {0}")]
    ProfileInUse(String),

    /// A picture that can't become a profile photo (unreadable, or larger than 15 MB).
    #[error("{0}")]
    ProfilePhotoInvalid(String),

    /// A switch can't start now; carries `syncRunning`, `switching` or `alreadyActive`.
    #[error("{0}")]
    ProfileSwitchRefused(&'static str),

    /// The new profile couldn't be filled from the current one; nothing was created.
    #[error("Couldn't copy into the new profile: {0}")]
    ProfileCopyFailed(String),

    /// A library file that is no longer where it was listed.
    #[error("Local file missing: {0}")]
    LocalFileMissing(String),

    /// A library file outside the chosen folders, or not a media file.
    #[error("Local file refused: {0}")]
    LocalFileRefused(String),

    /// A library file Flow's player can't show (its container or codecs), though another may.
    #[error("Local file format unsupported: {0}")]
    LocalFormatUnsupported(String),

    #[error("Streaming error: {0}")]
    #[allow(dead_code)]
    Streaming(String),

    /// The audio element could not decode the stream, even in a second format.
    /// Raised by the player's media element rather than here; listed so the
    /// kind has one definition.
    #[error("Media decode error: {0}")]
    #[allow(dead_code)]
    MediaDecode(String),

    /// The stream link was refused or expired, and fresh links failed too.
    /// Raised by the player's media element, like `MediaDecode`.
    #[error("Stream link expired: {0}")]
    #[allow(dead_code)]
    StreamExpired(String),

    #[error("Internal error: {0}")]
    Internal(String),
}

impl AppError {
    /// A refusal that belongs to the video, so it will not play for this viewer however often it is
    /// tried. A catch-all `ContentNotAvailable` is left out: it also covers failures that pass.
    #[must_use]
    pub fn is_lasting_refusal(&self) -> bool {
        matches!(
            self,
            AppError::AgeRestricted(_)
                | AppError::PrivateContent(_)
                | AppError::PaidContent(_)
                | AppError::MembersOnly(_)
                | AppError::GeographicRestriction(_)
                | AppError::AccountTerminated(_)
        )
    }
}

// Preserve the underlying cause when propagating common library errors with `?`,
// instead of hand-writing `.map_err(|e| AppError::X(e.to_string()))` at every
// call site. The formatted message keeps the source's own text so the boundary
// logger below records it.
impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        AppError::Internal(format!("IO error: {error}"))
    }
}

/// A site that blocked the extension is its own state; anything else the extension did wrong is
/// one failure the user can only retry or skip.
#[cfg(feature = "media-ext")]
impl From<crate::media_ext::error::ExtError> for AppError {
    fn from(error: crate::media_ext::error::ExtError) -> Self {
        use crate::media_ext::error::{ErrorKind, ExtError};
        match error {
            ExtError::Flow {
                kind: ErrorKind::Blocked,
                message,
            } => Self::ExtensionBlocked(message),
            other => Self::ExtensionFailed(other.to_string()),
        }
    }
}

impl From<serde_json::Error> for AppError {
    fn from(error: serde_json::Error) -> Self {
        AppError::Extractor(format!("JSON error: {error}"))
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorResponse {
    pub message: String,
    pub kind: String,
    /// When an upcoming premiere or stream starts, in epoch milliseconds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub starts_at_ms: Option<u64>,
}

/// Walks `source()` and joins the chain into `caused by -> ... -> ...`. Empty
/// for the current `String`-backed variants; captures the real chain automatically
/// once variants carry `#[source]`.
fn cause_chain(error: &AppError) -> String {
    use std::error::Error;
    let mut chain = String::new();
    let mut source = error.source();
    while let Some(err) = source {
        if !chain.is_empty() {
            chain.push_str(" -> ");
        }
        chain.push_str(&err.to_string());
        source = err.source();
    }
    chain
}

impl AppError {
    /// The `kind` the frontend switches on.
    #[must_use]
    pub const fn kind(&self) -> &'static str {
        match self {
            Self::Validation(_) => "validation",
            Self::Extractor(_) => "extractor",
            Self::AgeRestricted(_) => "ageRestricted",
            Self::PrivateContent(_) => "privateContent",
            Self::PaidContent(_) => "paidContent",
            Self::MembersOnly(_) => "membersOnly",
            Self::LiveUpcoming(..) => "liveUpcoming",
            Self::GeographicRestriction(_) => "geographicRestriction",
            Self::MusicPremium(_) => "musicPremium",
            Self::BotCheckRequired(_) => "botCheckRequired",
            Self::NetworkWall(_) => "networkWall",
            Self::AccountTerminated(_) => "accountTerminated",
            Self::ContentNotAvailable(_) => "contentNotAvailable",
            Self::Network(_) => "network",
            Self::RateLimited(_) => "rateLimited",
            Self::Database(_) => "database",
            Self::ScrobbleSignInRejected(_) => "scrobbleSignInRejected",
            Self::ScrobbleKeyMissing(_) => "scrobbleKeyMissing",
            Self::TitlesKeyMissing(_) => "titlesKeyMissing",
            Self::TitlesKeyRejected(_) => "titlesKeyRejected",
            Self::ExtensionBlocked(_) => "extensionBlocked",
            Self::ExtensionFailed(_) => "extensionFailed",
            Self::NoSourcesFound(_) => "noSourcesFound",
            Self::ExtensionRepoUntrusted(_) => "extensionRepoUntrusted",
            Self::ExtensionIncompatible(_) => "extensionIncompatible",
            Self::Keychain(_) => "keychain",
            Self::ProfileLimit(_) => "profileLimit",
            Self::ProfileName(_) => "profileName",
            Self::ProfileNotFound(_) => "profileNotFound",
            Self::ProfileInUse(_) => "profileInUse",
            Self::ProfileCopyFailed(_) => "profileCopyFailed",
            Self::ProfileSwitchRefused(_) => "profileSwitchRefused",
            Self::ProfilePhotoInvalid(_) => "profilePhotoInvalid",
            Self::LocalFileMissing(_) => "localFileMissing",
            Self::LocalFileRefused(_) => "localFileRefused",
            Self::LocalFormatUnsupported(_) => "localFormatUnsupported",
            Self::Streaming(_) => "streaming",
            Self::MediaDecode(_) => "mediaDecode",
            Self::StreamExpired(_) => "streamExpired",
            Self::Internal(_) => "internal",
        }
    }
}

impl From<AppError> for ErrorResponse {
    fn from(error: AppError) -> Self {
        let kind = error.kind();

        let message = error.to_string();
        let cause = cause_chain(&error);
        let starts_at_ms = match &error {
            AppError::LiveUpcoming(_, start) => *start,
            _ => None,
        };

        // Log every failure that crosses the backend->frontend boundary so a
        // user-visible error always leaves a diagnosable trail in the log file.
        // Severity by kind: internal/database faults are bugs (error); extraction
        // and streaming failures are operational (warn); content restrictions are
        // expected outcomes (debug) and shouldn't spam the default `info` log.
        match kind {
            "internal" | "database" => {
                tracing::error!(kind, error = %message, cause = %cause, "backend_error")
            }
            "extractor" | "streaming" | "validation" | "botCheckRequired" | "networkWall"
            | "network" | "rateLimited" | "mediaDecode" | "streamExpired" | "keychain"
            | "extensionFailed" => {
                tracing::warn!(kind, error = %message, cause = %cause, "backend_error")
            }
            _ => tracing::debug!(kind, error = %message, "backend_error"),
        }

        Self {
            message,
            kind: kind.to_string(),
            starts_at_ms,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_each_variant_to_its_kind() {
        let cases = [
            (AppError::Validation("v".into()), "validation"),
            (AppError::Extractor("e".into()), "extractor"),
            (AppError::AgeRestricted("a".into()), "ageRestricted"),
            (AppError::BotCheckRequired("b".into()), "botCheckRequired"),
            (AppError::Network("n".into()), "network"),
            (AppError::MembersOnly("m".into()), "membersOnly"),
            (AppError::NetworkWall("w".into()), "networkWall"),
            (AppError::LiveUpcoming("u".into(), Some(5)), "liveUpcoming"),
            (AppError::RateLimited("r".into()), "rateLimited"),
            (AppError::MediaDecode("d".into()), "mediaDecode"),
            (AppError::StreamExpired("x".into()), "streamExpired"),
            (AppError::Database(sqlx::Error::RowNotFound), "database"),
            (
                AppError::ScrobbleSignInRejected("s".into()),
                "scrobbleSignInRejected",
            ),
            (
                AppError::ScrobbleKeyMissing("k".into()),
                "scrobbleKeyMissing",
            ),
            (AppError::TitlesKeyMissing("t".into()), "titlesKeyMissing"),
            (AppError::TitlesKeyRejected("t".into()), "titlesKeyRejected"),
            (AppError::ExtensionBlocked("b".into()), "extensionBlocked"),
            (AppError::ExtensionFailed("f".into()), "extensionFailed"),
            (AppError::NoSourcesFound("n".into()), "noSourcesFound"),
            (
                AppError::ExtensionRepoUntrusted("u".into()),
                "extensionRepoUntrusted",
            ),
            (
                AppError::ExtensionIncompatible("i".into()),
                "extensionIncompatible",
            ),
            (AppError::Keychain("c".into()), "keychain"),
            (AppError::ProfileLimit(5), "profileLimit"),
            (AppError::ProfileName("taken"), "profileName"),
            (AppError::ProfileNotFound("p".into()), "profileNotFound"),
            (AppError::ProfileInUse("p".into()), "profileInUse"),
            (AppError::ProfileCopyFailed("p".into()), "profileCopyFailed"),
            (
                AppError::ProfileSwitchRefused("switching"),
                "profileSwitchRefused",
            ),
            (AppError::LocalFileMissing("m".into()), "localFileMissing"),
            (AppError::LocalFileRefused("r".into()), "localFileRefused"),
            (
                AppError::LocalFormatUnsupported("f".into()),
                "localFormatUnsupported",
            ),
            (AppError::Internal("i".into()), "internal"),
        ];
        for (error, expected_kind) in cases {
            let response: ErrorResponse = error.into();
            assert_eq!(response.kind, expected_kind);
        }
    }

    #[test]
    fn only_refusals_about_the_video_are_lasting() {
        assert!(AppError::MembersOnly("m".into()).is_lasting_refusal());
        assert!(AppError::GeographicRestriction("g".into()).is_lasting_refusal());
        assert!(!AppError::BotCheckRequired("b".into()).is_lasting_refusal());
        assert!(!AppError::ContentNotAvailable("c".into()).is_lasting_refusal());
        assert!(!AppError::Network("n".into()).is_lasting_refusal());
    }

    #[test]
    fn io_error_converts_preserving_the_source_message() {
        let io = std::io::Error::new(std::io::ErrorKind::NotFound, "missing.dat");
        let response: ErrorResponse = AppError::from(io).into();
        assert_eq!(response.kind, "internal");
        assert!(response.message.contains("missing.dat"));
    }
}
