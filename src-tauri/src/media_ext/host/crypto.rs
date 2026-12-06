//! `flow.crypto`: AES (G1, G2, G21), hashes (G3), RC4 (G20), secretbox (G19), ECDSA P-256 (G18),
//! Filemoon's byse hash (G22) and the proof-of-work search (G15).

use std::time::Instant;

use aes::cipher::block_padding::Pkcs7;
use aes::cipher::{BlockModeDecrypt, BlockModeEncrypt, KeyInit, KeyIvInit, StreamCipher};
use aes::{Aes128, Aes192, Aes256};
use aes_gcm::AesGcm;
use aes_gcm::aead::consts::{U12, U16};
use aes_gcm::aead::{Aead, Payload};
use hmac::{Hmac, Mac};
use md5::{Digest, Md5};
use serde::Deserialize;
use sha2::Sha256;

use crate::media_ext::encoding::{self, Enc};

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Cbc,
    Ctr,
    Gcm,
    Ecb,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AesOpts {
    mode: Mode,
    #[serde(default)]
    key: String,
    iv: Option<String>,
    data: String,
    aad: Option<String>,
    tag: Option<String>,
    key_encoding: Option<Enc>,
    iv_encoding: Option<Enc>,
    input_encoding: Option<Enc>,
    output_encoding: Option<Enc>,
    kdf: Option<Kdf>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Kdf {
    evp_md5: EvpMd5,
}

#[derive(Deserialize)]
struct EvpMd5 {
    pass: String,
    salt: Option<String>,
}

type CryptoResult = Result<String, String>;

pub fn aes_decrypt(o: &AesOpts) -> CryptoResult {
    let mut data = encoding::decode(&o.data, o.input_encoding.unwrap_or(Enc::Base64));
    let (key, iv) = match &o.kdf {
        Some(kdf) => {
            let salt = if let Some(salt) = &kdf.evp_md5.salt {
                encoding::decode(salt, Enc::Hex)
            } else {
                if data.get(..8) != Some(b"Salted__".as_slice()) || data.len() < 16 {
                    return Err("crypto: missing Salted__ header".into());
                }
                let salt = data[8..16].to_vec();
                data.drain(..16);
                salt
            };
            let (key, iv) = evp_bytes_to_key(kdf.evp_md5.pass.as_bytes(), &salt);
            (key, Some(iv))
        }
        None => (
            encoding::decode(&o.key, o.key_encoding.unwrap_or(Enc::Utf8)),
            o.iv.as_deref()
                .map(|iv| encoding::decode(iv, o.iv_encoding.unwrap_or(Enc::Utf8))),
        ),
    };
    let plain = match o.mode {
        Mode::Cbc => cbc_decrypt(&key, need_iv(iv.as_deref())?, &data)?,
        Mode::Ecb => ecb_decrypt(&key, &data)?,
        Mode::Ctr => ctr_apply(&key, need_iv(iv.as_deref())?, data)?,
        Mode::Gcm => {
            let input_encoding = o.input_encoding.unwrap_or(Enc::Base64);
            if let Some(tag) = &o.tag {
                data.extend(encoding::decode(tag, input_encoding));
            }
            let aad = o.aad.as_deref().map(str::as_bytes).unwrap_or_default();
            gcm(&key, need_iv(iv.as_deref())?, &data, aad, false)?
        }
    };
    Ok(encoding::encode(
        &plain,
        o.output_encoding.unwrap_or(Enc::Utf8),
    ))
}

pub fn aes_encrypt(o: &AesOpts) -> CryptoResult {
    let key = encoding::decode(&o.key, o.key_encoding.unwrap_or(Enc::Utf8));
    let iv =
        o.iv.as_deref()
            .map(|iv| encoding::decode(iv, o.iv_encoding.unwrap_or(Enc::Utf8)));
    let data = encoding::decode(&o.data, o.input_encoding.unwrap_or(Enc::Utf8));
    let out = match o.mode {
        Mode::Cbc => cbc_encrypt(&key, need_iv(iv.as_deref())?, &data)?,
        Mode::Ecb => ecb_encrypt(&key, &data)?,
        Mode::Ctr => ctr_apply(&key, need_iv(iv.as_deref())?, data)?,
        Mode::Gcm => {
            let aad = o.aad.as_deref().map(str::as_bytes).unwrap_or_default();
            gcm(&key, need_iv(iv.as_deref())?, &data, aad, true)?
        }
    };
    Ok(encoding::encode(
        &out,
        o.output_encoding.unwrap_or(Enc::Base64),
    ))
}

fn need_iv(iv: Option<&[u8]>) -> Result<&[u8], String> {
    iv.ok_or_else(|| "crypto: this mode needs an iv".to_string())
}

const BAD_KEY: &str = "crypto: invalid key length";
const BAD_IV: &str = "crypto: invalid iv length";
const BAD_DECRYPT: &str = "crypto: bad decrypt";

macro_rules! by_key_size {
    ($key:expr, |$cipher:ident| $body:expr) => {
        match $key.len() {
            16 => {
                type $cipher = Aes128;
                $body
            }
            24 => {
                type $cipher = Aes192;
                $body
            }
            32 => {
                type $cipher = Aes256;
                $body
            }
            _ => Err(BAD_KEY.to_string()),
        }
    };
}

fn cbc_decrypt(key: &[u8], iv: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    by_key_size!(key, |C| cbc::Decryptor::<C>::new_from_slices(key, iv)
        .map_err(|_| BAD_IV.to_string())?
        .decrypt_padded_vec::<Pkcs7>(data)
        .map_err(|_| BAD_DECRYPT.to_string()))
}

fn cbc_encrypt(key: &[u8], iv: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    by_key_size!(key, |C| Ok(cbc::Encryptor::<C>::new_from_slices(key, iv)
        .map_err(|_| BAD_IV.to_string())?
        .encrypt_padded_vec::<Pkcs7>(data)))
}

fn ecb_decrypt(key: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    by_key_size!(key, |C| ecb::Decryptor::<C>::new_from_slice(key)
        .map_err(|_| BAD_KEY.to_string())?
        .decrypt_padded_vec::<Pkcs7>(data)
        .map_err(|_| BAD_DECRYPT.to_string()))
}

fn ecb_encrypt(key: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    by_key_size!(key, |C| Ok(ecb::Encryptor::<C>::new_from_slice(key)
        .map_err(|_| BAD_KEY.to_string())?
        .encrypt_padded_vec::<Pkcs7>(data)))
}

fn ctr_apply(key: &[u8], iv: &[u8], mut data: Vec<u8>) -> Result<Vec<u8>, String> {
    by_key_size!(key, |C| {
        ctr::Ctr128BE::<C>::new_from_slices(key, iv)
            .map_err(|_| BAD_IV.to_string())?
            .apply_keystream(&mut data);
        Ok(data)
    })
}

/// GCM with the `WebCrypto` layout: ciphertext ‖ tag16 on both sides.
fn gcm(key: &[u8], iv: &[u8], data: &[u8], aad: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    fn run<C, N>(
        key: &[u8],
        iv: &[u8],
        data: &[u8],
        aad: &[u8],
        encrypt: bool,
    ) -> Result<Vec<u8>, String>
    where
        AesGcm<C, N>: KeyInit + Aead,
        N: aes_gcm::aead::array::ArraySize,
    {
        let cipher = AesGcm::<C, N>::new_from_slice(key).map_err(|_| BAD_KEY.to_string())?;
        let nonce =
            aes_gcm::aead::Nonce::<AesGcm<C, N>>::try_from(iv).map_err(|_| BAD_IV.to_string())?;
        let payload = Payload { msg: data, aad };
        if encrypt {
            cipher
                .encrypt(&nonce, payload)
                .map_err(|_| "crypto: encrypt failed".to_string())
        } else {
            cipher
                .decrypt(&nonce, payload)
                .map_err(|_| "crypto: unsupported state or unable to authenticate data".to_string())
        }
    }
    macro_rules! nonce_size {
        ($cipher:ty) => {
            match iv.len() {
                12 => run::<$cipher, U12>(key, iv, data, aad, encrypt),
                16 => run::<$cipher, U16>(key, iv, data, aad, encrypt),
                _ => Err(BAD_IV.to_string()),
            }
        };
    }
    match key.len() {
        16 => nonce_size!(Aes128),
        24 => nonce_size!(Aes192),
        32 => nonce_size!(Aes256),
        _ => Err(BAD_KEY.to_string()),
    }
}

/// OpenSSL `EVP_BytesToKey(MD5, 1 round)` → 32-byte key + 16-byte IV.
fn evp_bytes_to_key(pass: &[u8], salt: &[u8]) -> (Vec<u8>, Vec<u8>) {
    let mut all = Vec::with_capacity(48);
    let mut previous: Vec<u8> = Vec::new();
    while all.len() < 48 {
        let mut md5 = Md5::new();
        md5.update(&previous);
        md5.update(pass);
        md5.update(salt);
        previous = md5.finalize().to_vec();
        all.extend_from_slice(&previous);
    }
    let iv = all[32..48].to_vec();
    all.truncate(32);
    (all, iv)
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
#[allow(clippy::struct_field_names)] // the JS option names
pub struct HashOpts {
    key_encoding: Option<Enc>,
    input_encoding: Option<Enc>,
    output_encoding: Option<Enc>,
}

pub fn md5(input: &str, o: &HashOpts) -> String {
    let digest = Md5::digest(encoding::decode(
        input,
        o.input_encoding.unwrap_or(Enc::Utf8),
    ));
    encoding::encode(&digest, o.output_encoding.unwrap_or(Enc::Hex))
}

pub fn sha256(input: &str, o: &HashOpts) -> String {
    let digest = Sha256::digest(encoding::decode(
        input,
        o.input_encoding.unwrap_or(Enc::Utf8),
    ));
    encoding::encode(&digest, o.output_encoding.unwrap_or(Enc::Hex))
}

pub fn hmac_sha256(key: &str, input: &str, o: &HashOpts) -> CryptoResult {
    let key = encoding::decode(key, o.key_encoding.unwrap_or(Enc::Utf8));
    let mut mac = Hmac::<Sha256>::new_from_slice(&key).map_err(|_| BAD_KEY.to_string())?;
    mac.update(&encoding::decode(
        input,
        o.input_encoding.unwrap_or(Enc::Utf8),
    ));
    Ok(encoding::encode(
        &mac.finalize().into_bytes(),
        o.output_encoding.unwrap_or(Enc::Hex),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyedOpts {
    key: String,
    nonce: Option<String>,
    data: String,
    key_encoding: Option<Enc>,
    nonce_encoding: Option<Enc>,
    input_encoding: Option<Enc>,
    output_encoding: Option<Enc>,
}

pub fn rc4(o: &KeyedOpts) -> CryptoResult {
    let key = encoding::decode(&o.key, o.key_encoding.unwrap_or(Enc::Utf8));
    if key.is_empty() {
        return Err(BAD_KEY.into());
    }
    let mut data = encoding::decode(&o.data, o.input_encoding.unwrap_or(Enc::Utf8));
    let mut s: [u8; 256] = std::array::from_fn(|i| u8::try_from(i).unwrap_or_default());
    let mut j: u8 = 0;
    for i in 0..256 {
        j = j.wrapping_add(s[i]).wrapping_add(key[i % key.len()]);
        s.swap(i, usize::from(j));
    }
    let (mut i, mut j) = (0u8, 0u8);
    for byte in &mut data {
        i = i.wrapping_add(1);
        j = j.wrapping_add(s[usize::from(i)]);
        s.swap(usize::from(i), usize::from(j));
        *byte ^= s[usize::from(s[usize::from(i)].wrapping_add(s[usize::from(j)]))];
    }
    Ok(encoding::encode(
        &data,
        o.output_encoding.unwrap_or(Enc::Base64),
    ))
}

/// `NaCl` `crypto_secretbox` (`XSalsa20-Poly1305`), returning tag16 ‖ ct.
pub fn secretbox(o: &KeyedOpts) -> CryptoResult {
    let key = encoding::decode(&o.key, o.key_encoding.unwrap_or(Enc::Utf8));
    let nonce = encoding::decode(
        o.nonce.as_deref().unwrap_or_default(),
        o.nonce_encoding.unwrap_or(Enc::Utf8),
    );
    let msg = encoding::decode(&o.data, o.input_encoding.unwrap_or(Enc::Utf8));
    let mut stream = salsa20::XSalsa20::new_from_slices(&key, &nonce)
        .map_err(|_| "crypto: secretbox needs a 32-byte key and a 24-byte nonce".to_string())?;
    let mut buf = vec![0u8; 32];
    buf.extend_from_slice(&msg);
    stream.apply_keystream(&mut buf);
    let (poly_key, ct) = buf.split_at(32);
    let poly = poly1305::Poly1305::new_from_slice(poly_key).map_err(|_| BAD_KEY.to_string())?;
    let mut out = poly.compute_unpadded(ct).to_vec();
    out.extend_from_slice(ct);
    Ok(encoding::encode(
        &out,
        o.output_encoding.unwrap_or(Enc::Base64),
    ))
}

/// ECDSA P-256 keys made during one call; handles are only valid inside it (G18).
#[derive(Default)]
pub struct EcKeys(Vec<p256::ecdsa::SigningKey>);

pub struct EcGenerated {
    pub handle: String,
    pub x: String,
    pub y: String,
}

impl EcKeys {
    pub fn generate(&mut self) -> Result<EcGenerated, String> {
        use rand::TryRng;
        let mut seed = [0u8; 32];
        for _ in 0..8 {
            rand::rngs::SysRng
                .try_fill_bytes(&mut seed)
                .map_err(|_| "crypto: no system randomness".to_string())?;
            let Ok(key) = p256::ecdsa::SigningKey::from_slice(&seed) else {
                continue;
            };
            let point = key.verifying_key().to_sec1_point(false);
            let (Some(x), Some(y)) = (point.x(), point.y()) else {
                return Err("crypto: bad public key".into());
            };
            let generated = EcGenerated {
                handle: format!("ec{}", self.0.len() + 1),
                x: encoding::encode(x, Enc::Base64url),
                y: encoding::encode(y, Enc::Base64url),
            };
            self.0.push(key);
            return Ok(generated);
        }
        Err("crypto: could not make a key".into())
    }

    /// SHA-256 ECDSA, raw r ‖ s as unpadded base64url.
    pub fn sign(&self, handle: &str, data: &str, input_encoding: Option<Enc>) -> CryptoResult {
        use p256::ecdsa::signature::Signer;
        let key = handle
            .strip_prefix("ec")
            .and_then(|n| n.parse::<usize>().ok())
            .and_then(|n| n.checked_sub(1))
            .and_then(|i| self.0.get(i))
            .ok_or_else(|| "crypto: unknown ECDSA key handle".to_string())?;
        let signature: p256::ecdsa::Signature =
            key.sign(&encoding::decode(data, input_encoding.unwrap_or(Enc::Utf8)));
        Ok(encoding::encode(&signature.to_bytes(), Enc::Base64url))
    }
}

/// `ChaCha` quarter round on `e[0..4]`.
fn ye(e: &mut [u32; 4]) {
    e[0] = e[0].wrapping_add(e[1]);
    e[3] = (e[3] ^ e[0]).rotate_left(16);
    e[2] = e[2].wrapping_add(e[3]);
    e[1] = (e[1] ^ e[2]).rotate_left(12);
    e[0] = e[0].wrapping_add(e[1]);
    e[3] = (e[3] ^ e[0]).rotate_left(8);
    e[2] = e[2].wrapping_add(e[3]);
    e[1] = (e[1] ^ e[2]).rotate_left(7);
}

/// Filemoon's hash, spec in the extension repo's host-api-gaps G22.
pub fn byse(data: &[u8]) -> [u8; 32] {
    let mut e = [0x6a09_e667_u32, 0xbb67_ae85, 0x3c6e_f372, 0xa54f_f53a];
    for &b in data {
        e[0] = e[0].wrapping_add(u32::from(b)).rotate_left(7);
        ye(&mut e);
    }
    for _ in 0..8 {
        ye(&mut e);
    }
    let mut r = [0u32; 512];
    for slot in &mut r {
        ye(&mut e);
        *slot = e[0] ^ e[2];
    }
    for _ in 0..2 {
        for s in 0..512 {
            let partner = r[(r[s] & 511) as usize];
            let c = r[s].wrapping_add(partner).rotate_left(13)
                ^ r[(s + 1) & 511].wrapping_mul(0x9e37_79b1);
            r[s] = c;
            e[0] ^= c;
            ye(&mut e);
        }
    }
    let mut out = [0u8; 32];
    for (i, word) in out.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        ye(&mut e);
        let mut s = e[0];
        for &d in &r[i * 64..i * 64 + 64] {
            s = s.wrapping_add(d).rotate_left(5) ^ d.wrapping_mul(0x85eb_ca77);
        }
        *word = (s ^ e[2]).to_be_bytes();
    }
    out
}

pub fn byse_hex(data: &str, input: Option<Enc>, output: Option<Enc>) -> String {
    encoding::encode(
        &byse(&encoding::decode(data, input.unwrap_or(Enc::Latin1))),
        output.unwrap_or(Enc::Hex),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowOpts {
    algo: PowAlgo,
    prefix: String,
    target: PowTarget,
    max: f64,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum PowAlgo {
    Sha256,
    Byse,
}

#[derive(Deserialize)]
#[serde(untagged, rename_all = "camelCase")]
enum PowTarget {
    #[serde(rename_all = "camelCase")]
    LeadingZeroBits { leading_zero_bits: u32 },
    #[serde(rename_all = "camelCase")]
    EqualsHex { equals_hex: String },
}

/// Most tries one search may take, whatever `max` says.
const POW_MAX_TRIES: u64 = 20_000_000;

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // `max` is checked finite and non-negative
pub fn pow(o: &PowOpts, deadline: Option<Instant>) -> Result<Option<u64>, String> {
    let max = if o.max.is_finite() && o.max >= 0.0 {
        (o.max as u64).min(POW_MAX_TRIES)
    } else {
        0
    };
    let wanted = match &o.target {
        PowTarget::EqualsHex { equals_hex } => Some(encoding::decode(equals_hex, Enc::Hex)),
        PowTarget::LeadingZeroBits { .. } => None,
    };
    let prefix = match o.algo {
        PowAlgo::Sha256 => o.prefix.as_bytes().to_vec(),
        PowAlgo::Byse => encoding::decode(&o.prefix, Enc::Latin1),
    };
    let mut input = prefix.clone();
    for n in 0..=max {
        if n % 1024 == 0 && deadline.is_some_and(|deadline| Instant::now() >= deadline) {
            return Err("crypto: pow ran past the call deadline".into());
        }
        input.truncate(prefix.len());
        input.extend_from_slice(n.to_string().as_bytes());
        let digest = match o.algo {
            PowAlgo::Sha256 => Sha256::digest(&input).into(),
            PowAlgo::Byse => byse(&input),
        };
        let hit = match (&o.target, &wanted) {
            (_, Some(wanted)) => digest.as_slice() == wanted.as_slice(),
            (PowTarget::LeadingZeroBits { leading_zero_bits }, None) => {
                leading_zeros(&digest) >= *leading_zero_bits
            }
            _ => false,
        };
        if hit {
            return Ok(Some(n));
        }
    }
    Ok(None)
}

fn leading_zeros(digest: &[u8]) -> u32 {
    let mut n = 0;
    for &byte in digest {
        if byte != 0 {
            return n + byte.leading_zeros();
        }
        n += 8;
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts(json: serde_json::Value) -> AesOpts {
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn cbc_round_trips_with_node_defaults() {
        let key = "0123456789abcdef0123456789abcdef";
        let iv = "abcdef9876543210";
        let ct = aes_encrypt(&opts(
            serde_json::json!({"mode": "cbc", "key": key, "iv": iv, "data": "hello world"}),
        ))
        .unwrap();
        assert_eq!(ct, "4hUyeBOXpEf+dVd0AlGbVA==");
        let pt = aes_decrypt(&opts(
            serde_json::json!({"mode": "cbc", "key": key, "iv": iv, "data": ct}),
        ))
        .unwrap();
        assert_eq!(pt, "hello world");
    }

    #[test]
    fn gcm_reads_the_tag_from_the_end_or_from_tag() {
        let key = "000102030405060708090a0b0c0d0e0f";
        let base = serde_json::json!({"mode": "gcm", "key": key, "keyEncoding": "hex", "iv": "aaaaaaaaaaaa", "data": "secret", "aad": "x"});
        let ct = aes_encrypt(&opts(base.clone())).unwrap();
        let bytes = encoding::decode(&ct, Enc::Base64);
        assert_eq!(bytes.len(), 6 + 16);
        let mut decrypt = base.clone();
        decrypt["data"] = ct.clone().into();
        assert_eq!(aes_decrypt(&opts(decrypt)).unwrap(), "secret");
        let mut detached = base;
        detached["data"] = encoding::encode(&bytes[..6], Enc::Base64).into();
        detached["tag"] = encoding::encode(&bytes[6..], Enc::Base64).into();
        assert_eq!(aes_decrypt(&opts(detached)).unwrap(), "secret");
    }

    #[test]
    fn evp_kdf_reads_the_salted_header() {
        let data = "U2FsdGVkX18AESIzRFVmd9h2ohWQJnsYQAHJpsRXO/o=";
        let o = opts(
            serde_json::json!({"mode": "cbc", "data": data, "kdf": {"evpMd5": {"pass": "abcdef"}}}),
        );
        assert_eq!(aes_decrypt(&o).unwrap(), "hi");
    }

    #[test]
    fn hashes_default_to_hex() {
        assert_eq!(
            md5("abc", &HashOpts::default()),
            "900150983cd24fb0d6963f7d28e17f72"
        );
        assert_eq!(
            sha256("abc", &HashOpts::default()),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            hmac_sha256(
                "key",
                "The quick brown fox jumps over the lazy dog",
                &HashOpts::default()
            )
            .unwrap(),
            "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8"
        );
    }

    #[test]
    fn rc4_matches_the_wikipedia_vector() {
        let o: KeyedOpts = serde_json::from_value(
            serde_json::json!({"key": "Key", "data": "Plaintext", "outputEncoding": "hex"}),
        )
        .unwrap();
        assert_eq!(rc4(&o).unwrap(), "bbf316e8d940af0ad3");
    }

    #[test]
    fn secretbox_matches_libsodium() {
        // libsodium test/default/secretbox.c: firstkey, nonce, m → c (tag ‖ ct), first bytes.
        let key = "1b27556473e985d462cd51197a9a46c76009549eac6474f206c4ee0844f68389";
        let nonce = "69696ee955b62b73cd62bda875fc73d68219e0036b7a0b37";
        let msg = "be075fc53c81f2d5cf141316ebeb0c7b5228c52a4c62cbd44b66849b64244ffce5ecbaaf33bd751a1ac728d45e6c61296cdc3c01233561f41db66cce314adb310e3be8250c46f06dceea3a7fa1348057e2f6556ad6b1318a024a838f21af1fde048977eb48f59ffd4924ca1c60902e52f0a089bc76897040e082f937763848645e0705";
        let o: KeyedOpts = serde_json::from_value(serde_json::json!({"key": key, "keyEncoding": "hex", "nonce": nonce, "nonceEncoding": "hex", "data": msg, "inputEncoding": "hex", "outputEncoding": "hex"})).unwrap();
        let out = secretbox(&o).unwrap();
        assert!(out.starts_with("f3ffc7703f9400e52a7dfb4b3d3305d98e993b9f48681273c29650ba32fc76ce48332ea7164d96a4476fb8c531a1186a"), "{out}");
    }

    #[test]
    fn ecdsa_handles_sign_within_the_call() {
        use p256::ecdsa::signature::Verifier;
        let mut keys = EcKeys::default();
        let made = keys.generate().unwrap();
        assert_eq!(made.handle, "ec1");
        assert_eq!(encoding::decode(&made.x, Enc::Base64url).len(), 32);
        let sig = keys.sign("ec1", "nonce", None).unwrap();
        let raw = encoding::decode(&sig, Enc::Base64url);
        let signature = p256::ecdsa::Signature::from_slice(&raw).unwrap();
        keys.0[0]
            .verifying_key()
            .verify(b"nonce", &signature)
            .unwrap();
        assert!(keys.sign("ec2", "nonce", None).is_err());
    }

    #[test]
    fn byse_matches_the_reference_port() {
        let cases = [
            (
                "",
                "8703893e9260f0cf2bf5d1d7a35805bc9cd563e323d5283b42cd9b249f2fef93",
            ),
            (
                "abc",
                "f2758c8c405e74dae5cc830f7e93a27736deea6ec9dca24ac5b12c3047a63974",
            ),
            (
                "nonce:12345",
                "597efafd8e143275d3bc4592f26b177b9e5888c2f19c98a92704b86282ee5b2b",
            ),
        ];
        for (input, hex) in cases {
            assert_eq!(byse_hex(input, None, None), hex, "{input:?}");
        }
    }

    #[test]
    fn pow_finds_sha256_and_byse_targets() {
        let target = sha256("salt42", &HashOpts::default());
        let o: PowOpts = serde_json::from_value(serde_json::json!({"algo": "sha256", "prefix": "salt", "target": {"equalsHex": target.to_uppercase()}, "max": 100})).unwrap();
        assert_eq!(pow(&o, None).unwrap(), Some(42));
        let o: PowOpts = serde_json::from_value(serde_json::json!({"algo": "sha256", "prefix": "salt", "target": {"equalsHex": target}, "max": 41})).unwrap();
        assert_eq!(pow(&o, None).unwrap(), None);
        let o: PowOpts = serde_json::from_value(serde_json::json!({"algo": "byse", "prefix": "n:", "target": {"leadingZeroBits": 4}, "max": 1000})).unwrap();
        let n = pow(&o, None).unwrap().unwrap();
        assert!(leading_zeros(&byse(format!("n:{n}").as_bytes())) >= 4);
    }
}
