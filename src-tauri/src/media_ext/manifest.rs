use std::collections::BTreeMap;

use serde::Deserialize;

use super::permissions::Allowlist;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Provider,
    Extractor,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Permissions {
    #[serde(default)]
    pub hosts: Vec<String>,
    #[serde(default)]
    pub eval: bool,
    #[serde(default)]
    pub browser: bool,
}

/// An extension's `manifest.json` (extension repo design §5).
#[derive(Debug, Clone, Deserialize)]
pub struct Manifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub api: String,
    pub kind: Kind,
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub permissions: Permissions,
    #[serde(default)]
    pub config: BTreeMap<String, serde_json::Value>,
    #[serde(default)]
    pub handles: Vec<String>,
    pub main: Option<String>,
    pub sha256: Option<String>,
}

/// The API version this host implements.
pub const API_VERSION: &str = "0.2";

impl Manifest {
    /// `permissions.hosts` plus the signed index's `config_overrides[id].hosts` (G23).
    pub fn allowlist(&self, extra_hosts: &[String]) -> Allowlist {
        Allowlist::new(self.permissions.hosts.iter().chain(extra_hosts).cloned())
    }

    /// `flow.config(k)`: overrides first, then the manifest's defaults.
    pub fn config_with(
        &self,
        overrides: &BTreeMap<String, serde_json::Value>,
    ) -> BTreeMap<String, String> {
        self.config
            .iter()
            .chain(overrides)
            .filter(|(key, _)| key.as_str() != "hosts")
            .map(|(key, value)| {
                (
                    key.clone(),
                    value
                        .as_str()
                        .map_or_else(|| value.to_string(), str::to_string),
                )
            })
            .collect()
    }
}
