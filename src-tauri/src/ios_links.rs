//! googlevideo's refusals of what `AVPlayer` fetches itself. The proxy sees a refusal of every stream it
//! relays and has the walled client and visitor replaced, but `YouTube`'s own HLS playlist names its
//! segments by their googlevideo addresses, so `AVPlayer` gets those without the proxy and only it hears
//! the 403. Unreported, a walled visitor stayed in use for its whole week and every video stopped after
//! the few seconds it had loaded, a restart or a reboot later too.

use std::time::Duration;

use crate::api::innertube::core::clients;
use crate::api::innertube::core::gate_tracker;

/// The client that issued the playlist behind a proxy address (`/proxy/<token>?url=<playlist>`): the
/// playlist names it as `/c/<client>/` in its path or as `c=`. A playlist without a name came from the
/// client that leads the ladder. None for the app's own playlists, whose streams the proxy watches over.
fn issuer(local_url: &str) -> Option<String> {
    let local = reqwest::Url::parse(local_url).ok()?;
    let playlist = local.query_pairs().find(|(key, _)| key == "url")?.1.into_owned();
    let playlist = reqwest::Url::parse(&playlist).ok()?;
    let in_query = playlist
        .query_pairs()
        .find(|(key, _)| key == "c")
        .map(|(_, client)| client.into_owned());
    let in_path = || {
        let mut parts = playlist.path_segments()?;
        parts.find(|part| *part == "c")?;
        parts.next().map(str::to_owned)
    };
    Some(
        in_query
            .or_else(in_path)
            .unwrap_or_else(|| clients::VISIONOS.name.to_owned()),
    )
}

/// The player was refused what `url` plays, `age_seconds` after its links were issued. The next resolve
/// then asks under a new visitor, or a client that still serves this one.
#[tauri::command]
pub fn ios_links_refused(url: String, age_seconds: f64) {
    if let Some(client) = issuer(&url) {
        let age = Duration::try_from_secs_f64(age_seconds).unwrap_or(Duration::MAX);
        gate_tracker::record_refused_client(&client, age);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proxied(playlist: &str) -> String {
        let mut url = reqwest::Url::parse("http://127.0.0.1:4000/proxy/token").unwrap();
        url.query_pairs_mut().append_pair("url", playlist);
        url.to_string()
    }

    #[test]
    fn reads_the_client_that_issued_a_playlist() {
        let path = "https://manifest.googlevideo.com/api/manifest/hls_variant/expire/1/c/ANDROID_VR/file/index.m3u8";
        assert_eq!(issuer(&proxied(path)).as_deref(), Some("ANDROID_VR"));
        let query = "https://manifest.googlevideo.com/index.m3u8?c=IOS&expire=1";
        assert_eq!(issuer(&proxied(query)).as_deref(), Some("IOS"));
        let nameless = "https://manifest.googlevideo.com/api/manifest/hls_variant/expire/1/file/index.m3u8";
        assert_eq!(issuer(&proxied(nameless)).as_deref(), Some("VISIONOS"));
    }

    #[test]
    fn leaves_the_apps_own_playlists_to_the_proxy() {
        assert_eq!(issuer("http://127.0.0.1:4000/stream/token"), None);
        assert_eq!(issuer("http://127.0.0.1:4000/vp9/token/index.m3u8"), None);
    }
}
