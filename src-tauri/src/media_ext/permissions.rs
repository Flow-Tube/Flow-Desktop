//! Manifest host allowlists: `example.com` matches exactly, `*.example.com` matches subdomains.

use std::net::IpAddr;

#[derive(Debug, Clone, Default)]
pub struct Allowlist {
    globs: Vec<String>,
    #[cfg(test)]
    allow_private: bool,
}

impl Allowlist {
    pub fn new<I: IntoIterator<Item = String>>(globs: I) -> Self {
        Self {
            globs: globs
                .into_iter()
                .map(|glob| glob.to_ascii_lowercase())
                .collect(),
            #[cfg(test)]
            allow_private: false,
        }
    }

    /// For tests against a local mock server.
    #[cfg(test)]
    pub fn new_unchecked_for_tests<I: IntoIterator<Item = String>>(globs: I) -> Self {
        Self {
            allow_private: true,
            ..Self::new(globs)
        }
    }

    /// True when `host` is listed and is not this machine or a private network address,
    /// whatever the manifest lists.
    pub fn allows(&self, host: &str) -> bool {
        let host = host.to_ascii_lowercase();
        self.reachable(&host) && self.globs.iter().any(|glob| matches(&host, glob))
    }

    /// False for this machine and private network addresses, listed or not.
    pub fn reachable(&self, host: &str) -> bool {
        #[cfg(test)]
        let private_ok = self.allow_private;
        #[cfg(not(test))]
        let private_ok = false;
        private_ok || !is_private_host(&host.to_ascii_lowercase())
    }
}

fn matches(host: &str, glob: &str) -> bool {
    match glob.strip_prefix('*') {
        Some(suffix) if suffix.starts_with('.') => host.ends_with(suffix),
        _ => host == glob,
    }
}

fn is_private_host(host: &str) -> bool {
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    if bare == "localhost" || bare.ends_with(".localhost") {
        return true;
    }
    match bare.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => {
            ip.is_loopback() || ip.is_private() || ip.is_link_local() || ip.is_unspecified()
        }
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
                || ip
                    .to_ipv4_mapped()
                    .is_some_and(|v4| v4.is_loopback() || v4.is_private())
        }
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::Allowlist;

    #[test]
    fn globs_match_like_the_extension_tooling() {
        let list = Allowlist::new(["site.tld".to_string(), "*.cdn.tld".to_string()]);
        assert!(list.allows("site.tld"));
        assert!(list.allows("SITE.tld"));
        assert!(!list.allows("www.site.tld"));
        assert!(list.allows("a.b.cdn.tld"));
        assert!(!list.allows("cdn.tld"));
        assert!(!list.allows("evilcdn.tld"));
    }

    #[test]
    fn local_and_private_targets_are_never_allowed() {
        let list = Allowlist::new(
            ["localhost", "127.0.0.1", "10.0.0.1", "[::1]", "192.168.1.2"].map(String::from),
        );
        for host in ["localhost", "127.0.0.1", "10.0.0.1", "[::1]", "192.168.1.2"] {
            assert!(!list.allows(host), "{host}");
        }
    }
}
