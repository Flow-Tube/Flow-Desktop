use serde::{Deserialize, Serialize};

/// The `kind` of a `FlowError` an extension throws or the host rejects with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorKind {
    NotFound,
    Blocked,
    Network,
    Parse,
}

impl ErrorKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NotFound => "notFound",
            Self::Blocked => "blocked",
            Self::Network => "network",
            Self::Parse => "parse",
        }
    }

    pub fn parse(kind: &str) -> Option<Self> {
        Some(match kind {
            "notFound" => Self::NotFound,
            "blocked" => Self::Blocked,
            "network" => Self::Network,
            "parse" => Self::Parse,
            _ => return None,
        })
    }
}

/// Why one extension call produced no result.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ExtError {
    /// The extension threw a `FlowError` (an expected outcome such as "nothing found").
    #[error("{message}")]
    Flow { kind: ErrorKind, message: String },
    /// Any other exception: a bug in the extension or a broken site.
    #[error("script error: {0}")]
    Script(String),
    #[error("the call ran past its deadline")]
    Timeout,
    /// The module failed to compile or has no usable default export.
    #[error("could not load the extension: {0}")]
    Load(String),
    #[error("extension host: {0}")]
    Host(String),
}

impl From<rquickjs::Error> for ExtError {
    fn from(error: rquickjs::Error) -> Self {
        Self::Host(error.to_string())
    }
}
