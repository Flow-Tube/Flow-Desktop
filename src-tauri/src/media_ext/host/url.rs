//! The Rust half of the WHATWG `URL`/`URLSearchParams` globals (G8): parsing, setters and the
//! urlencoded form codec come from the `url` crate; `prelude.js` only adds the JS classes.

use serde::Serialize;
use url::{Url, quirks};

#[derive(Serialize)]
struct Parts<'a> {
    href: &'a str,
    origin: String,
    protocol: &'a str,
    username: &'a str,
    password: &'a str,
    host: &'a str,
    hostname: &'a str,
    port: &'a str,
    pathname: &'a str,
    search: &'a str,
    hash: &'a str,
}

fn parts(url: &Url) -> Option<String> {
    serde_json::to_string(&Parts {
        href: quirks::href(url),
        origin: quirks::origin(url),
        protocol: quirks::protocol(url),
        username: quirks::username(url),
        password: quirks::password(url),
        host: quirks::host(url),
        hostname: quirks::hostname(url),
        port: quirks::port(url),
        pathname: quirks::pathname(url),
        search: quirks::search(url),
        hash: quirks::hash(url),
    })
    .ok()
}

/// The URL's parts as JSON, or `None` where `new URL(input, base)` would throw.
pub fn parse(input: &str, base: Option<&str>) -> Option<String> {
    let url = match base {
        Some(base) => Url::parse(base).ok()?.join(input).ok()?,
        None => Url::parse(input).ok()?,
    };
    parts(&url)
}

/// Applies a setter like the WHATWG one: an invalid value leaves the URL as it was, except
/// `href`, which reports `None` so the caller can throw.
pub fn set(href: &str, field: &str, value: &str) -> Option<String> {
    let mut url = Url::parse(href).ok()?;
    match field {
        "href" => quirks::set_href(&mut url, value).ok()?,
        "protocol" => drop(quirks::set_protocol(&mut url, value)),
        "username" => drop(quirks::set_username(&mut url, value)),
        "password" => drop(quirks::set_password(&mut url, value)),
        "host" => drop(quirks::set_host(&mut url, value)),
        "hostname" => drop(quirks::set_hostname(&mut url, value)),
        "port" => drop(quirks::set_port(&mut url, value)),
        "pathname" => quirks::set_pathname(&mut url, value),
        "search" => quirks::set_search(&mut url, value),
        "hash" => quirks::set_hash(&mut url, value),
        _ => {}
    }
    parts(&url)
}

pub fn form_parse(query: &str) -> String {
    let pairs: Vec<(String, String)> = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect();
    serde_json::to_string(&pairs).unwrap_or_else(|_| "[]".into())
}

pub fn form_serialize(pairs: &[(String, String)]) -> String {
    url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(pairs)
        .finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relative_urls_resolve_like_whatwg() {
        let p: serde_json::Value = serde_json::from_str(
            &parse("//cdn.tld/a/../b?x=1#f", Some("https://site.tld/e/1")).unwrap(),
        )
        .unwrap();
        assert_eq!(p["href"], "https://cdn.tld/b?x=1#f");
        assert_eq!(p["origin"], "https://cdn.tld");
        assert_eq!(p["search"], "?x=1");
        assert_eq!(parse("not a url", None), None);
        assert_eq!(parse("/x", None), None);
    }

    #[test]
    fn form_codec_matches_url_search_params() {
        assert_eq!(
            form_serialize(&[("a b".into(), "c&d=é*~".into())]),
            "a+b=c%26d%3D%C3%A9*%7E"
        );
        assert_eq!(form_parse("a+b=c%26d&x"), r#"[["a b","c&d"],["x",""]]"#);
    }

    #[test]
    fn setters_keep_invalid_values_out() {
        let href = "https://site.tld/p?q=1";
        let p: serde_json::Value =
            serde_json::from_str(&set(href, "port", "nope").unwrap()).unwrap();
        assert_eq!(p["href"], href);
        let p: serde_json::Value = serde_json::from_str(&set(href, "search", "").unwrap()).unwrap();
        assert_eq!(p["href"], "https://site.tld/p");
        assert_eq!(set(href, "href", "::"), None);
    }
}
