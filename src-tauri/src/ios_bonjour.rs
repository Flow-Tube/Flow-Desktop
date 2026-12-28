//! What `sync2/lan_runtime.rs` uses of `mdns_sd`, over the system's Bonjour (`ios/FlowBonjour.m`): iOS
//! lets an app send multicast itself only with an entitlement a sideloaded app can't have, so members were
//! found only at the addresses kept from an earlier meeting. The same names, so that file only imports
//! them from here on iOS (see ios-playback.py).

use std::collections::HashSet;
use std::ffi::{CStr, CString, c_char};
use std::net::Ipv4Addr;
use std::sync::{Mutex, OnceLock};

use tokio::sync::mpsc::{self, UnboundedReceiver, UnboundedSender};
use tokio::sync::watch;

pub use mdns_sd::DaemonEvent;

unsafe extern "C" {
    fn flow_bonjour_browse(found: extern "C" fn(*const c_char, *const c_char, u16, *const c_char));
    fn flow_bonjour_announce(name: *const c_char, port: u16, tag: *const c_char);
    fn flow_bonjour_stop_announcing();
}

/// The one browse there is at a time; a new one takes its place.
static FOUND: Mutex<Option<UnboundedSender<ServiceEvent>>> = Mutex::new(None);
static RESUMED: OnceLock<watch::Sender<u64>> = OnceLock::new();

fn resumed_channel() -> &'static watch::Sender<u64> {
    RESUMED.get_or_init(|| watch::channel(0).0)
}

/// The app is in front again after it was away. iOS closes the sockets of an app it puts to sleep, the
/// one members dial and the server live socket included, so both open anew.
pub fn resume() {
    resumed_channel().send_modify(|count| *count = count.wrapping_add(1));
}

/// Completes once the app was [`resume`]d.
pub async fn resumed() {
    let mut rx = resumed_channel().subscribe();
    let _ = rx.changed().await;
}

/// The events of a browse, or of the network when there is a daemon behind them.
pub enum Receiver<T> {
    Browse(tokio::sync::Mutex<UnboundedReceiver<T>>),
    Daemon(mdns_sd::Receiver<T>),
}

pub struct Ended;

impl<T> Receiver<T> {
    pub async fn recv_async(&self) -> Result<T, Ended> {
        match self {
            Self::Browse(events) => events.lock().await.recv().await.ok_or(Ended),
            Self::Daemon(events) => events.recv_async().await.map_err(|_| Ended),
        }
    }
}

pub enum ServiceEvent {
    ServiceResolved(Box<ResolvedService>),
}

pub struct ResolvedService {
    fullname: String,
    tag: String,
    port: u16,
    addresses: HashSet<Ipv4Addr>,
}

impl ResolvedService {
    fn new(name: &str, tag: &str, port: u16, addresses: &str) -> Self {
        Self {
            fullname: fullname(name),
            tag: tag.to_owned(),
            port,
            addresses: addresses.split(',').filter_map(|ip| ip.parse().ok()).collect(),
        }
    }

    pub fn get_fullname(&self) -> &str {
        &self.fullname
    }

    pub const fn get_port(&self) -> u16 {
        self.port
    }

    pub fn get_addresses_v4(&self) -> HashSet<Ipv4Addr> {
        self.addresses.clone()
    }

    pub fn get_property_val_str(&self, key: &str) -> Option<&str> {
        (key == "t").then_some(self.tag.as_str())
    }
}

fn fullname(instance: &str) -> String {
    format!("{instance}._flow._tcp.local.")
}

#[derive(Clone)]
pub struct ServiceInfo {
    instance: String,
    fullname: String,
    port: u16,
    tag: String,
}

impl ServiceInfo {
    /// The service type and the host are the system's to fill in.
    pub fn new(
        _service_type: &str,
        instance: &str,
        _host: &str,
        _address: &str,
        port: u16,
        properties: &[(&str, &str)],
    ) -> Result<Self, Ended> {
        let tag = properties.iter().find(|(key, _)| *key == "t").ok_or(Ended)?.1;
        Ok(Self {
            instance: instance.to_owned(),
            fullname: fullname(instance),
            port,
            tag: tag.to_owned(),
        })
    }

    pub fn get_fullname(&self) -> &str {
        &self.fullname
    }

    /// The system announces every address the device has.
    pub const fn enable_addr_auto(self) -> Self {
        self
    }
}

extern "C" fn found(name: *const c_char, tag: *const c_char, port: u16, addresses: *const c_char) {
    // SAFETY: the native side passes NUL-terminated strings that live through this call.
    let [name, tag, addresses] =
        [name, tag, addresses].map(|text| unsafe { CStr::from_ptr(text) }.to_string_lossy());
    let service = ResolvedService::new(&name, &tag, port, &addresses);
    if let Some(sender) = FOUND.lock().ok().and_then(|sender| sender.clone()) {
        let _ = sender.send(ServiceEvent::ServiceResolved(Box::new(service)));
    }
}

/// `mdns_sd`'s daemon still tells when the device's addresses change, which needs no multicast.
pub struct ServiceDaemon(mdns_sd::ServiceDaemon);

impl ServiceDaemon {
    pub fn new() -> Result<Self, mdns_sd::Error> {
        mdns_sd::ServiceDaemon::new().map(Self)
    }

    pub fn monitor(&self) -> Result<Receiver<DaemonEvent>, mdns_sd::Error> {
        self.0.monitor().map(Receiver::Daemon)
    }

    pub fn browse(&self, _service_type: &str) -> Result<Receiver<ServiceEvent>, Ended> {
        let (sender, receiver) = mpsc::unbounded_channel();
        *FOUND.lock().map_err(|_| Ended)? = Some(sender);
        // SAFETY: may be called from any thread; `found` lives as long as the program.
        unsafe { flow_bonjour_browse(found) };
        Ok(Receiver::Browse(tokio::sync::Mutex::new(receiver)))
    }

    pub fn register(&self, service: ServiceInfo) -> Result<(), Ended> {
        let name = CString::new(service.instance).map_err(|_| Ended)?;
        let tag = CString::new(service.tag).map_err(|_| Ended)?;
        // SAFETY: may be called from any thread; the strings are copied.
        unsafe { flow_bonjour_announce(name.as_ptr(), service.port, tag.as_ptr()) };
        Ok(())
    }

    pub fn unregister(&self, _fullname: &str) -> Result<(), Ended> {
        // SAFETY: may be called from any thread.
        unsafe { flow_bonjour_stop_announcing() };
        Ok(())
    }

    pub fn shutdown(&self) -> Result<(), mdns_sd::Error> {
        // SAFETY: may be called from any thread.
        unsafe { flow_bonjour_stop_announcing() };
        self.0.shutdown().map(|_| ())
    }
}
