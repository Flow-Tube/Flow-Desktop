//! A source list's signed `index.json` (extension design §6). The first time a list is added its
//! own key is read and shown to the user (trust on first use); after that only the pinned key
//! opens it (host-changes Y15: through `ai_list::envelope::open`, never its trusted keys).

use std::collections::BTreeMap;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::ai_list::envelope;
use crate::errors::AppError;
use crate::media_ext::manifest::{API_VERSION, Kind};

const PUBKEY_BYTES: usize = 32;
const FINGERPRINT_WORDS: usize = 6;

#[derive(Debug, Clone, Deserialize)]
pub struct IndexEntry {
    pub id: String,
    pub version: String,
    pub kind: Kind,
    pub manifest: String,
    pub main: String,
    pub sha256: String,
    /// The manifest grants hosts, `eval` and `browser`, so its bytes are pinned by the signature too.
    pub manifest_sha256: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RepoIndex {
    pub name: String,
    pub api: String,
    pub key_id: String,
    pub pubkey: String,
    pub status: Option<String>,
    #[serde(default)]
    pub extensions: Vec<IndexEntry>,
    #[serde(default)]
    pub config_overrides: BTreeMap<String, BTreeMap<String, serde_json::Value>>,
}

#[derive(Deserialize)]
struct Envelope {
    payload: String,
}

fn untrusted(why: impl Into<String>) -> AppError {
    AppError::ExtensionRepoUntrusted(why.into())
}

fn parse(payload: &[u8]) -> Result<RepoIndex, AppError> {
    let index: RepoIndex = serde_json::from_slice(payload)
        .map_err(|e| AppError::Validation(format!("The source list's index is malformed: {e}")))?;
    if !api_compatible(&index.api) {
        return Err(AppError::ExtensionIncompatible(format!(
            "The source list needs extension API {}; this Flow has {API_VERSION}",
            index.api
        )));
    }
    Ok(index)
}

fn decode_key(pubkey: &str) -> Result<Vec<u8>, AppError> {
    STANDARD
        .decode(pubkey)
        .ok()
        .filter(|key| key.len() == PUBKEY_BYTES)
        .ok_or_else(|| untrusted("The source list's key is not a 32-byte Ed25519 key"))
}

/// `major.minor` with the same major and a minor no newer than this host's.
pub fn api_compatible(api: &str) -> bool {
    let split = |v: &str| {
        let (major, minor) = v.split_once('.')?;
        Some((major.parse::<u32>().ok()?, minor.parse::<u32>().ok()?))
    };
    match (split(api), split(API_VERSION)) {
        (Some((major, minor)), Some((host_major, host_minor))) => {
            major == host_major && minor <= host_minor
        }
        _ => false,
    }
}

/// Opens an index with the key it names itself, for a list the user is about to add.
pub fn open_first_time(bytes: &[u8]) -> Result<RepoIndex, AppError> {
    let envelope: Envelope = serde_json::from_slice(bytes)
        .map_err(|_| AppError::Validation("This address isn't a Flow source list".into()))?;
    let unverified = STANDARD
        .decode(&envelope.payload)
        .map_err(|_| AppError::Validation("This address isn't a Flow source list".into()))?;
    let claimed = parse(&unverified)?;
    open_pinned(bytes, &claimed.key_id, &claimed.pubkey)
}

/// Opens an index only with the key pinned when the list was added.
pub fn open_pinned(bytes: &[u8], key_id: &str, pubkey: &str) -> Result<RepoIndex, AppError> {
    let key = decode_key(pubkey)?;
    let payload =
        envelope::open(bytes, |id| (id == key_id).then(|| key.clone())).map_err(|why| {
            untrusted(format!(
                "The source list's signature doesn't match its key: {why}"
            ))
        })?;
    let index = parse(&payload)?;
    if index.key_id != key_id || index.pubkey != pubkey {
        return Err(untrusted("The source list now names a different key"));
    }
    Ok(index)
}

/// Six BIP-39 words from the SHA-256 of the raw key, to compare with what the publisher shows.
pub fn fingerprint(pubkey: &str) -> Vec<String> {
    let raw = STANDARD
        .decode(pubkey)
        .unwrap_or_else(|_| pubkey.as_bytes().to_vec());
    let digest = Sha256::digest(&raw);
    let words = bip39::Language::English.word_list();
    let bits: u128 = digest[..16]
        .iter()
        .fold(0u128, |acc, byte| (acc << 8) | u128::from(*byte));
    (0..FINGERPRINT_WORDS)
        .map(|i| {
            let index = usize::try_from((bits >> (128 - 11 * (i + 1))) & 0x7ff).unwrap_or(0);
            words[index].to_string()
        })
        .collect()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    pub fn signing_key(seed: u8) -> SigningKey {
        SigningKey::from_bytes(&[seed; 32])
    }

    pub fn pubkey_of(key: &SigningKey) -> String {
        STANDARD.encode(key.verifying_key().to_bytes())
    }

    /// An envelope signed by `key` around `payload`, as `tools/publish.ts` writes it.
    pub fn signed(key: &SigningKey, key_id: &str, payload: &serde_json::Value) -> Vec<u8> {
        let bytes = payload.to_string().into_bytes();
        serde_json::json!({
            "key_id": key_id,
            "payload": STANDARD.encode(&bytes),
            "sig": STANDARD.encode(key.sign(&bytes).to_bytes()),
        })
        .to_string()
        .into_bytes()
    }

    pub fn payload(
        key: &SigningKey,
        key_id: &str,
        extensions: &serde_json::Value,
    ) -> serde_json::Value {
        serde_json::json!({
            "name": "Test list", "api": "0.2", "key_id": key_id, "pubkey": pubkey_of(key),
            "updated": "2026-11-29T00:00:00Z", "extensions": extensions, "config_overrides": {}
        })
    }

    #[test]
    fn a_list_is_opened_with_its_own_key_then_only_the_pinned_one() {
        let key = signing_key(1);
        let bytes = signed(&key, "k1", &payload(&key, "k1", &serde_json::json!([])));
        let index = open_first_time(&bytes).unwrap();
        assert_eq!(index.name, "Test list");
        assert!(open_pinned(&bytes, "k1", &index.pubkey).is_ok());

        // A new key, even one the list signs correctly, is refused once a key is pinned.
        let other = signing_key(2);
        let rotated = signed(&other, "k2", &payload(&other, "k2", &serde_json::json!([])));
        let refused = open_pinned(&rotated, "k1", &index.pubkey).unwrap_err();
        assert_eq!(refused.kind(), "extensionRepoUntrusted");
        let same_id = signed(&other, "k1", &payload(&other, "k1", &serde_json::json!([])));
        assert_eq!(
            open_pinned(&same_id, "k1", &index.pubkey)
                .unwrap_err()
                .kind(),
            "extensionRepoUntrusted"
        );

        // A payload that claims a key it wasn't signed with fails on the first add too.
        let forged = signed(&other, "k1", &payload(&key, "k1", &serde_json::json!([])));
        assert_eq!(
            open_first_time(&forged).unwrap_err().kind(),
            "extensionRepoUntrusted"
        );
    }

    #[test]
    fn newer_apis_are_refused_and_fingerprints_are_stable_words() {
        assert!(api_compatible("0.2") && api_compatible("0.1"));
        assert!(!api_compatible("0.3") && !api_compatible("1.0") && !api_compatible("x"));
        let key = signing_key(1);
        let mut newer = payload(&key, "k", &serde_json::json!([]));
        newer["api"] = "0.9".into();
        assert_eq!(
            open_first_time(&signed(&key, "k", &newer))
                .unwrap_err()
                .kind(),
            "extensionIncompatible"
        );
        let words = fingerprint(&pubkey_of(&key));
        assert_eq!(words.len(), 6);
        assert_eq!(words, fingerprint(&pubkey_of(&key)));
        assert_ne!(words, fingerprint(&pubkey_of(&signing_key(2))));
    }
}
