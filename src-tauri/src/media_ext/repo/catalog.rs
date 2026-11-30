//! The enabled extensions, read back from disk and re-checked against their stored hash before
//! they run.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use sha2::{Digest, Sha256};
use sqlx::SqlitePool;

use crate::db::media_ext as store;
use crate::errors::AppResult;
use crate::media_ext::manifest::{Kind, Manifest};
use crate::media_ext::sandbox::Script;

pub struct Loaded {
    pub id: String,
    pub kind: Kind,
    pub priority: i64,
    /// The list's advisory health: `ok`, `empty`, `blocked` or `error`.
    pub status: Option<String>,
    pub script: Arc<Script>,
}

/// Enabled extensions in the user's order. One whose file is missing or altered is left out.
pub async fn enabled(pool: &SqlitePool, dir: &Path) -> AppResult<Vec<Loaded>> {
    let mut out = Vec::new();
    for row in store::installed(pool)
        .await?
        .into_iter()
        .filter(|row| row.enabled)
    {
        let Ok(bytes) = tokio::fs::read(dir.join(format!("{}.js", row.sha256))).await else {
            tracing::warn!(target: "flow_desktop::media_ext", id = %row.id, "an extension's script is missing");
            continue;
        };
        if hex::encode(Sha256::digest(&bytes)) != row.sha256 {
            tracing::warn!(target: "flow_desktop::media_ext", id = %row.id, "an extension's script changed on disk");
            continue;
        }
        let (Ok(manifest), Ok(source)) = (
            serde_json::from_str::<Manifest>(&row.manifest_json),
            String::from_utf8(bytes),
        ) else {
            continue;
        };
        let overrides: BTreeMap<String, serde_json::Value> =
            serde_json::from_str(&row.overrides_json).unwrap_or_default();
        out.push(Loaded {
            id: row.id,
            kind: manifest.kind,
            priority: row.priority,
            status: row.status,
            script: Arc::new(Script::new(manifest, source, &overrides)),
        });
    }
    Ok(out)
}
