//! The end screen: the cards a creator places over the last seconds of a video.
//!
//! The clients that usually win playback (VISIONOS, MWEB, `ANDROID_VR`) don't send
//! it, so this is a WEB player request of its own, cut down to the one field it
//! reads. WEB refuses a player request without a signature timestamp. IOS sends
//! the same end screen and stands in when WEB fails.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::api::innertube::InnertubeClient;
use crate::api::innertube::core::clients;
use crate::api::innertube::core::player_requests::PlayerFlights;
use crate::api::innertube::json::rich_text::target;
use crate::api::innertube::json::text::text_of;
use crate::api::innertube::json::thumbnail::largest_url;
use crate::api::innertube::transport::request::Host;
use crate::errors::AppResult;
use crate::models::end_screen::{EndScreen, EndScreenElement, EndScreenStyle};
use crate::models::rich_text::RichTarget;

const CACHE_CAPACITY: usize = 100;
const TTL: Duration = Duration::from_hours(1);
const FIELDS: &str = "&fields=endscreen,playabilityStatus.status";

type Cached = (Instant, Option<EndScreen>);

fn cache() -> &'static Mutex<HashMap<String, Cached>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Cached>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn flights() -> &'static PlayerFlights<Option<Option<EndScreen>>> {
    static FLIGHTS: OnceLock<PlayerFlights<Option<Option<EndScreen>>>> = OnceLock::new();
    FLIGHTS.get_or_init(PlayerFlights::default)
}

fn cached(video_id: &str) -> Option<Option<EndScreen>> {
    let mut cache = cache()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    cache.retain(|_, (at, _)| at.elapsed() < TTL);
    cache
        .get(video_id)
        .map(|(_, end_screen)| end_screen.clone())
}

fn remember(video_id: &str, end_screen: Option<EndScreen>) {
    let mut cache = cache()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if cache.len() >= CACHE_CAPACITY
        && let Some(oldest) = cache
            .iter()
            .min_by_key(|(_, (at, _))| *at)
            .map(|(id, _)| id.clone())
    {
        cache.remove(&oldest);
    }
    cache.insert(video_id.to_string(), (Instant::now(), end_screen));
}

/// The end screen in a player answer, or `None` for a video without one. Only
/// what the cards draw and lead to is kept: each endpoint also carries tracking
/// data and a playback URL that names the viewer's address.
#[must_use]
pub fn parse_end_screen(response: &Value, video_id: &str) -> Option<EndScreen> {
    let elements: Vec<EndScreenElement> = response["endscreen"]["endscreenRenderer"]["elements"]
        .as_array()?
        .iter()
        .filter_map(|element| parse_element(&element["endscreenElementRenderer"], video_id))
        .collect();
    (!elements.is_empty()).then_some(EndScreen { elements })
}

fn fraction(value: &Value) -> Option<f64> {
    value.as_f64().filter(|f| (0.0..=1.0).contains(f))
}

fn millis(value: &Value) -> Option<u64> {
    value
        .as_str()
        .and_then(|text| text.parse().ok())
        .or_else(|| value.as_u64())
}

fn parse_element(element: &Value, video_id: &str) -> Option<EndScreenElement> {
    let style = match element["style"].as_str()? {
        "VIDEO" => EndScreenStyle::Video,
        "PLAYLIST" => EndScreenStyle::Playlist,
        "CHANNEL" => EndScreenStyle::Channel,
        "WEBSITE" => EndScreenStyle::Website,
        _ => return None,
    };
    let endpoint = &element["endpoint"];
    // A playlist card opens on its first video; the playlist is what the card is.
    let target = match endpoint["watchEndpoint"]["playlistId"].as_str() {
        Some(playlist_id) if style == EndScreenStyle::Playlist => RichTarget::Playlist {
            playlist_id: playlist_id.to_string(),
        },
        _ => target(endpoint, Some(video_id))?,
    };
    let left = fraction(&element["left"])?;
    let top = fraction(&element["top"])?;
    let width = fraction(&element["width"]).filter(|width| *width > 0.0)?;
    let aspect_ratio = element["aspectRatio"]
        .as_f64()
        .filter(|ratio| ratio.is_finite() && *ratio > 0.0)?;
    let start_ms = millis(&element["startMs"])?;
    let end_ms = millis(&element["endMs"]).filter(|end| *end > start_ms)?;
    Some(EndScreenElement {
        style,
        left,
        top,
        width,
        aspect_ratio,
        start_ms,
        end_ms,
        title: text_of(&element["title"]).filter(|title| !title.is_empty())?,
        metadata: text_of(&element["metadata"]).filter(|text| !text.is_empty()),
        image_url: largest_url(&element["image"]["thumbnails"]),
        length_text: element["thumbnailOverlays"]
            .as_array()
            .into_iter()
            .flatten()
            .find_map(|overlay| text_of(&overlay["thumbnailOverlayTimeStatusRenderer"]["text"])),
        playlist_length: text_of(&element["playlistLength"]),
        is_subscribe: element["isSubscribe"].as_bool().unwrap_or(false),
        target,
    })
}

impl InnertubeClient {
    /// The video's end screen, or `None` when it has none or neither client
    /// answers: the cards are optional, so a failure only means none show.
    pub async fn get_video_end_screen(&self, video_id: &str) -> AppResult<Option<EndScreen>> {
        if let Some(end_screen) = cached(video_id) {
            return Ok(end_screen);
        }
        let flight = flights().for_video(video_id);
        let outcome = flight
            .get_or_init(|| async {
                let end_screen = match self.end_screen_answer(video_id, &clients::WEB).await {
                    Some(answer) => parse_end_screen(&answer, video_id),
                    None => parse_end_screen(
                        &self.end_screen_answer(video_id, &clients::IOS).await?,
                        video_id,
                    ),
                };
                remember(video_id, end_screen.clone());
                Some(end_screen)
            })
            .await;
        Ok(outcome.clone().flatten())
    }

    /// A player answer cut down to its end screen, or `None` when the request
    /// fails or the video doesn't play for this client.
    async fn end_screen_answer(
        &self,
        video_id: &str,
        client: &clients::YouTubeClient,
    ) -> Option<Value> {
        let mut payload = serde_json::json!({
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true,
        });
        if client.name == clients::WEB.name {
            payload["playbackContext"] = serde_json::json!({
                "contentPlaybackContext": {
                    "signatureTimestamp": clients::DEFAULT_SIGNATURE_TIMESTAMP,
                }
            });
        }
        let answer = self
            .post_via(
                &self.client,
                Host::Www,
                "player",
                client,
                &mut payload,
                None,
                Some(FIELDS),
            )
            .await
            .ok()?;
        (answer["playabilityStatus"]["status"] == "OK").then_some(answer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn answer(elements: &Value) -> Value {
        json!({ "endscreen": { "endscreenRenderer": { "startMs": "1275060", "elements": elements } } })
    }

    fn element(style: &str, endpoint: &Value) -> Value {
        json!({ "endscreenElementRenderer": {
            "style": style,
            "left": 0.022_807_017, "top": 0.528_070_15, "width": 0.322_807, "aspectRatio": 1.777_777_8,
            "startMs": "1275060", "endMs": "1295060",
            "title": { "simpleText": "A title" },
            "metadata": { "simpleText": "1,589,846 views" },
            "image": { "thumbnails": [
                { "url": "https://i.ytimg.com/vi/x/small.jpg", "width": 168 },
                { "url": "https://i.ytimg.com/vi/x/large.jpg", "width": 336 }
            ] },
            "endpoint": endpoint,
            "trackingParams": "tracking-token"
        } })
    }

    #[test]
    fn each_style_keeps_its_place_time_and_target() {
        let mut video = element(
            "VIDEO",
            &json!({
                "clickTrackingParams": "tracking-token",
                "watchEndpoint": {
                    "videoId": "FKPw0JcmFrE",
                    "watchEndpointSupportedOnesieConfig": { "html5PlaybackOnesieConfig": { "commonConfig": {
                        "url": "https://rr1---sn-x.googlevideo.com/initplayback?ip=1.2.3.4"
                    } } }
                }
            }),
        );
        video["endscreenElementRenderer"]["thumbnailOverlays"] = json!([{ "thumbnailOverlayTimeStatusRenderer": { "text": { "simpleText": "33:33" } } }]);
        let mut playlist = element(
            "PLAYLIST",
            &json!({ "watchEndpoint": { "videoId": "fNk_zzaMoSs", "playlistId": "PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab" } }),
        );
        playlist["endscreenElementRenderer"]["playlistLength"] =
            json!({ "simpleText": "16 videos" });
        let mut channel = element(
            "CHANNEL",
            &json!({ "browseEndpoint": { "browseId": "UCBJycsmduvYEL83R_U4JriQ" } }),
        );
        channel["endscreenElementRenderer"]["isSubscribe"] = json!(true);
        channel["endscreenElementRenderer"]["hovercardButton"] = json!({ "subscribeButtonRenderer": { "signInEndpoint": { "url": "https://accounts.google.com/ServiceLogin" } } });
        let website = element(
            "WEBSITE",
            &json!({ "urlEndpoint": {
                "url": "https://www.youtube.com/redirect?event=endscreen&redir_token=t&q=https%3A%2F%2Fve42.co%2FBlueLEDsES"
            } }),
        );

        let end_screen =
            parse_end_screen(&answer(&json!([video, playlist, channel, website])), "own").unwrap();
        let elements = &end_screen.elements;
        assert_eq!(elements.len(), 4);
        assert_eq!(elements[0].style, EndScreenStyle::Video);
        assert_eq!(
            elements[0].target,
            RichTarget::Video {
                video_id: "FKPw0JcmFrE".into(),
                start_seconds: None
            }
        );
        assert_eq!(elements[0].length_text.as_deref(), Some("33:33"));
        assert!((elements[0].left - 0.022_807_017).abs() < 1e-9);
        assert_eq!(
            (elements[0].start_ms, elements[0].end_ms),
            (1_275_060, 1_295_060)
        );
        assert_eq!(
            elements[0].image_url.as_deref(),
            Some("https://i.ytimg.com/vi/x/large.jpg")
        );
        assert_eq!(
            elements[1].target,
            RichTarget::Playlist {
                playlist_id: "PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab".into()
            }
        );
        assert_eq!(elements[1].playlist_length.as_deref(), Some("16 videos"));
        assert_eq!(
            elements[2].target,
            RichTarget::Channel {
                channel_id: "UCBJycsmduvYEL83R_U4JriQ".into()
            }
        );
        assert!(elements[2].is_subscribe);
        assert_eq!(
            elements[3].target,
            RichTarget::Url {
                url: "https://ve42.co/BlueLEDsES".into()
            }
        );

        let serialized = serde_json::to_string(&end_screen).unwrap();
        for leak in ["googlevideo", "tracking", "accounts.google.com", "redirect"] {
            assert!(!serialized.contains(leak), "{leak} must not be kept");
        }
    }

    #[test]
    fn broken_or_unknown_elements_are_skipped_and_none_left_is_no_end_screen() {
        let endpoint = json!({ "watchEndpoint": { "videoId": "FKPw0JcmFrE" } });
        let mut off_frame = element("VIDEO", &endpoint);
        off_frame["endscreenElementRenderer"]["left"] = json!(1.4);
        let mut backwards = element("VIDEO", &endpoint);
        backwards["endscreenElementRenderer"]["endMs"] = json!("1000");
        let mut untitled = element("VIDEO", &endpoint);
        untitled["endscreenElementRenderer"]["title"] = json!({ "simpleText": "" });
        let unknown = element("POLL", &endpoint);
        let no_target = element("VIDEO", &json!({}));
        assert!(
            parse_end_screen(
                &answer(&json!([off_frame, backwards, untitled, unknown, no_target])),
                "own"
            )
            .is_none()
        );
        assert!(
            parse_end_screen(&json!({ "playabilityStatus": { "status": "OK" } }), "own").is_none()
        );
    }
}
