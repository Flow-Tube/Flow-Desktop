// SABR error taxonomy
use std::fmt;

#[derive(Debug, Clone)]
pub enum SabrError {
    // --- protocol-stage problems ---
    HttpStatus(u16),
    UmpDecode(String),
    ServerError { kind: String, code: i32 },
    RedirectLoop,
    BackoffExceeded,
    AttestationRequired,
    ReloadRequired,
    SegmentTimeout,

    // --- transport ---
    Network(String),
    RemoteReset,
    Cancelled,
}

impl SabrError {
    pub fn code(&self) -> &'static str {
        match self {
            SabrError::HttpStatus(_) => "SabrHttpStatus",
            SabrError::UmpDecode(_) => "SabrUmpDecode",
            SabrError::ServerError { .. } => "SabrServerError",
            SabrError::RedirectLoop => "SabrRedirectLoop",
            SabrError::BackoffExceeded => "SabrBackoffExceeded",
            SabrError::AttestationRequired => "SabrAttestationRequired",
            SabrError::ReloadRequired => "SabrReloadRequired",
            SabrError::SegmentTimeout => "SabrSegmentTimeout",
            SabrError::Network(_) => "SabrNetwork",
            SabrError::RemoteReset => "RemoteReset",
            SabrError::Cancelled => "Cancelled",
        }
    }

    /// What the session can do about it.
    #[must_use]
    pub const fn remedy(&self) -> Remedy {
        match self {
            Self::HttpStatus(500..=599) | Self::Network(_) | Self::RemoteReset => Remedy::Retry,
            Self::AttestationRequired => Remedy::Renew { new_page: true },
            Self::HttpStatus(_)
            | Self::ServerError { .. }
            | Self::RedirectLoop
            | Self::BackoffExceeded
            | Self::ReloadRequired => Remedy::Renew { new_page: false },
            Self::UmpDecode(_) | Self::SegmentTimeout | Self::Cancelled => Remedy::GiveUp,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Remedy {
    /// The same request again, once the connection is back.
    Retry,
    /// A new player response for the same client, with a token from a new page when the server
    /// refused this one.
    Renew {
        new_page: bool,
    },
    GiveUp,
}

impl fmt::Display for SabrError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SabrError::HttpStatus(code) => write!(f, "SABR request returned HTTP {code}"),
            SabrError::UmpDecode(msg) => write!(f, "UMP decode error: {msg}"),
            SabrError::ServerError { kind, code } => {
                write!(f, "SABR server error: type={kind}, code={code}")
            }
            SabrError::RedirectLoop => write!(f, "SABR redirect loop detected"),
            SabrError::BackoffExceeded => write!(f, "SABR backoff budget exceeded"),
            SabrError::AttestationRequired => {
                write!(f, "SABR attestation required (token refresh needed)")
            }
            SabrError::ReloadRequired => write!(f, "SABR session must reload player response"),
            SabrError::SegmentTimeout => write!(f, "timed out waiting for a SABR segment"),
            SabrError::Network(msg) => write!(f, "network error: {msg}"),
            SabrError::RemoteReset => write!(f, "remote closed the stream mid-body"),
            SabrError::Cancelled => write!(f, "SABR session cancelled"),
        }
    }
}

impl std::error::Error for SabrError {}

pub type SabrResult<T> = Result<T, SabrError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_failure_has_its_remedy() {
        assert_eq!(SabrError::HttpStatus(503).remedy(), Remedy::Retry);
        assert_eq!(SabrError::RemoteReset.remedy(), Remedy::Retry);
        let renew = |new_page| Remedy::Renew { new_page };
        assert_eq!(SabrError::AttestationRequired.remedy(), renew(true));
        assert_eq!(SabrError::ReloadRequired.remedy(), renew(false));
        assert_eq!(SabrError::HttpStatus(403).remedy(), renew(false));
        assert_eq!(SabrError::Cancelled.remedy(), Remedy::GiveUp);
    }

    #[test]
    fn codes_are_stable() {
        assert_eq!(SabrError::ReloadRequired.code(), "SabrReloadRequired");
        assert_eq!(SabrError::HttpStatus(500).code(), "SabrHttpStatus");
    }
}
