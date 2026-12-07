//! Flow's secrets inside a Flatpak. The sandbox reaches the host's Secret Service only with a
//! grant that would also show Flow every other app's passwords, so the Secret portal gives Flow a
//! key of its own instead. That key unlocks a keyring file in the sandbox's data folder: oo7's
//! file backend, the format libsecret uses in a sandbox too.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use oo7::Secret;
use oo7::file::UnlockedKeyring;
use tokio::runtime::Runtime;

use super::keychain::{CredentialError, KeychainProblem};

const LOCKED: CredentialError = CredentialError::new(
    KeychainProblem::Locked,
    "The keyring is locked or refused access",
);
const FAILED: CredentialError = CredentialError::failed("The keyring file failed");

pub struct PortalStore {
    runtime: Runtime,
    file: UnlockedKeyring,
    /// Whether to look for items to move in the host's Secret Service, which a Flatpak reaches
    /// only when the user granted it.
    from_host: bool,
    /// The services already looked for there. Held for a whole call, so calls run one at a time.
    moved: Mutex<HashSet<String>>,
}

impl PortalStore {
    /// The store, or `None` when no Secret portal answers, so the caller can try the Secret
    /// Service instead.
    pub fn open() -> Result<Option<Self>, CredentialError> {
        let runtime = runtime()?;
        let secret = match runtime.block_on(oo7::ashpd::desktop::secret::retrieve()) {
            Ok(secret) => Secret::from(secret),
            Err(oo7::ashpd::Error::PortalNotFound(_)) => return Ok(None),
            Err(error) => {
                tracing::warn!(target: "flow::keychain", %error, "the Secret portal gave no key");
                return Err(LOCKED);
            }
        };
        let path = keyring_path().ok_or(FAILED)?;
        Self::load(runtime, &path, secret, true).map(Some)
    }

    fn load(
        runtime: Runtime,
        path: &Path,
        secret: Secret,
        from_host: bool,
    ) -> Result<Self, CredentialError> {
        let file = runtime
            .block_on(UnlockedKeyring::load(path, secret))
            .map_err(|error| file_error(&error))?;
        Ok(Self {
            runtime,
            file,
            from_host,
            moved: Mutex::new(HashSet::new()),
        })
    }

    pub fn read(&self, service: &str, name: &str) -> Result<Option<String>, CredentialError> {
        self.with_service(service, |file| async move {
            let items = file
                .search_items(&attributes(service, name))
                .await
                .map_err(|error| file_error(&error))?;
            let Some(item) = items.first() else {
                return Ok(None);
            };
            String::from_utf8(item.as_unlocked().secret().as_bytes().to_vec())
                .map(Some)
                .map_err(|_| FAILED)
        })
    }

    pub fn write(&self, service: &str, name: &str, value: &str) -> Result<(), CredentialError> {
        self.with_service(service, |file| async move {
            file.create_item(
                &format!("{name}@{service}"),
                &attributes(service, name),
                Secret::text(value),
                true,
            )
            .await
            .map(|_| ())
            .map_err(|error| file_error(&error))
        })
    }

    pub fn remove(&self, service: &str, name: &str) -> Result<(), CredentialError> {
        self.with_service(service, |file| async move {
            file.delete(&attributes(service, name))
                .await
                .map_err(|error| file_error(&error))
        })
    }

    /// Runs `job` on the file once the service's items in the host Secret Service, if any, were
    /// moved here: read first, the file would have nothing and Sync would ask to link again.
    fn with_service<'a, T, F>(
        &'a self,
        service: &str,
        job: impl FnOnce(&'a UnlockedKeyring) -> F,
    ) -> Result<T, CredentialError>
    where
        F: Future<Output = Result<T, CredentialError>>,
    {
        let mut moved = self.moved.lock().unwrap_or_else(PoisonError::into_inner);
        if self.from_host && !moved.contains(service) {
            let count = self.runtime.block_on(move_from_host(&self.file, service))?;
            if count > 0 {
                tracing::info!(target: "flow::keychain", count, "moved items from the host keyring into the Flatpak's");
            }
            moved.insert(service.to_owned());
        }
        self.runtime.block_on(job(&self.file))
    }
}

fn attributes<'a>(service: &'a str, name: &'a str) -> [(&'static str, &'a str); 2] {
    [("service", service), ("username", name)]
}

fn runtime() -> Result<Runtime, CredentialError> {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| FAILED)
}

/// Where oo7 keeps a sandboxed app's keyring, inside the Flatpak's own data folder.
fn keyring_path() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("keyrings").join("default.keyring"))
}

/// Moves the service's items from the host's Secret Service, for a user who granted the Flatpak
/// access to it before: copied first, deleted there once all are here. A Secret Service that
/// can't be reached has nothing to give.
async fn move_from_host(file: &UnlockedKeyring, service: &str) -> Result<usize, CredentialError> {
    let Ok(host) = oo7::dbus::Service::new().await else {
        return Ok(0);
    };
    let Ok(collection) = host.default_collection().await else {
        return Ok(0);
    };
    let items = collection
        .search_items(&[("service", service)])
        .await
        .map_err(|error| host_error(&error))?;
    for item in &items {
        if item.is_locked().await.map_err(|e| host_error(&e))? {
            item.unlock(None).await.map_err(|e| host_error(&e))?;
        }
        let attributes: HashMap<String, String> =
            item.attributes().await.map_err(|e| host_error(&e))?;
        let label = item.label().await.map_err(|e| host_error(&e))?;
        let secret = item.secret().await.map_err(|e| host_error(&e))?;
        file.create_item(&label, &attributes, secret, true)
            .await
            .map_err(|error| file_error(&error))?;
    }
    for item in &items {
        if let Err(error) = item.delete(None).await {
            // The copy is safe here; one left behind there is only unused.
            tracing::warn!(target: "flow::keychain", %error, "a moved item stayed in the host keyring");
        }
    }
    Ok(items.len())
}

/// A fixed description per failure: none of these carry secrets, but the messages stay ours.
fn host_error(error: &oo7::dbus::Error) -> CredentialError {
    if matches!(error, oo7::dbus::Error::Dismissed) {
        return LOCKED;
    }
    tracing::warn!(target: "flow::keychain", %error, "the host keyring failed");
    CredentialError::failed("The host keyring failed")
}

fn file_error(error: &oo7::file::Error) -> CredentialError {
    tracing::warn!(target: "flow::keychain", %error, "the keyring file failed");
    FAILED
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_path() -> PathBuf {
        std::env::temp_dir()
            .join(format!("flow-portal-store-{}", uuid::Uuid::new_v4()))
            .join("default.keyring")
    }

    fn open(path: &Path, secret: &Secret) -> Result<PortalStore, CredentialError> {
        PortalStore::load(runtime().unwrap(), path, secret.clone(), false)
    }

    #[test]
    fn the_store_can_be_shared_between_threads() {
        fn shared<T: Send + Sync>() {}
        shared::<PortalStore>();
    }

    #[test]
    fn items_are_written_read_replaced_and_removed() {
        let (path, secret) = (temp_path(), Secret::random().unwrap());
        let store = open(&path, &secret).unwrap();
        assert_eq!(store.read("flow.sync", "DEVICE").unwrap(), None);

        store.write("flow.sync", "DEVICE", "first").unwrap();
        store.write("flow.sync", "DEVICE", "second").unwrap();
        store.write("flow.scrobble", "DEVICE", "other").unwrap();
        assert_eq!(
            store.read("flow.sync", "DEVICE").unwrap().as_deref(),
            Some("second")
        );

        store.remove("flow.sync", "DEVICE").unwrap();
        store.remove("flow.sync", "DEVICE").unwrap();
        assert_eq!(store.read("flow.sync", "DEVICE").unwrap(), None);
        assert_eq!(
            store.read("flow.scrobble", "DEVICE").unwrap().as_deref(),
            Some("other")
        );
    }

    #[test]
    fn items_outlive_the_store_and_need_the_same_key() {
        let (path, secret) = (temp_path(), Secret::random().unwrap());
        open(&path, &secret)
            .unwrap()
            .write("flow.sync", "DEVICE", "kept")
            .unwrap();

        let reopened = open(&path, &secret).unwrap();
        assert_eq!(
            reopened.read("flow.sync", "DEVICE").unwrap().as_deref(),
            Some("kept")
        );
        assert_eq!(open(&path, &Secret::random().unwrap()).err(), Some(FAILED));
    }
}
