//! The description as the watch page shows it: the text with its links, and
//! the structured panel under it (headline numbers, credited songs, the
//! creator's links). Ported from Flow for Android's `VideoDescriptionPage`.

use serde_json::Value;

use super::info_renderers;
use crate::api::innertube::json::rich_text::{rich_text, target, unwrap_redirect};
use crate::api::innertube::json::text::text_of;
use crate::api::innertube::json::thumbnail::largest_url;
use crate::models::rich_text::RichTarget;
use crate::models::rich_text::RichText;
use crate::models::video::{
    AiSummary, CreatorLink, DescriptionChannel, DescriptionExtras, DescriptionMention, Disclosure,
    Factoid, MusicCard,
};

/// The description as the watch page formats it: its links, the site icons
/// before them, chips and styles. The server words it its own way (short link
/// text, a channel's name for its link), and it can be a machine translation,
/// so it can read differently from the player's plain text; the page shows the
/// plain text instead only when the user asks for original titles.
#[must_use]
pub fn description_rich(next: &Value, video_id: &str) -> Option<RichText> {
    rich_text(
        &info_renderers(next).1["attributedDescription"],
        Some(video_id),
    )
    .filter(|rich| !rich.text.trim().is_empty())
}

#[must_use]
pub fn description_extras(next: &Value, video_id: &str) -> DescriptionExtras {
    let items: Vec<&Value> = next["engagementPanels"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|panel| &panel["engagementPanelSectionListRenderer"])
        .filter(|panel| panel["panelIdentifier"] == "engagement-panel-structured-description")
        .filter_map(|panel| {
            panel["content"]["structuredDescriptionContentRenderer"]["items"].as_array()
        })
        .flatten()
        .collect();
    let likes_shown = super::primary(next).like_count_text.is_some();
    DescriptionExtras {
        factoids: items
            .iter()
            .filter_map(|item| item["videoDescriptionHeaderRenderer"]["factoid"].as_array())
            .flatten()
            .filter_map(|entry| factoid(entry, likes_shown))
            .collect(),
        music: items
            .iter()
            .map(|item| &item["horizontalCardListRenderer"])
            .filter(|list| text_of(&list["header"]["richListHeaderRenderer"]["title"]).is_some())
            .filter_map(|list| list["cards"].as_array())
            .flatten()
            .filter_map(|card| music_card(&card["videoAttributeViewModel"]))
            .collect(),
        links: items
            .iter()
            .filter_map(|item| {
                item["videoDescriptionInfocardsSectionRenderer"]["creatorCustomUrlButtons"]
                    .as_array()
            })
            .flatten()
            .filter_map(|button| creator_link(&button["buttonViewModel"]))
            .collect(),
        channel: items
            .iter()
            .find_map(|item| channel_card(&item["videoDescriptionInfocardsSectionRenderer"])),
        disclosure: items
            .iter()
            .find_map(|item| disclosure(&item["howThisWasMadeSectionViewModel"], video_id)),
        summary: items
            .iter()
            .find_map(|item| ai_summary(&item["expandableMetadataRenderer"])),
        mentions: items
            .iter()
            .filter_map(|item| {
                item["videoDescriptionInfocardsSectionRenderer"]["infocards"].as_array()
            })
            .flatten()
            .filter_map(|card| mention(&card["compactInfocardRenderer"]["content"], video_id))
            .collect(),
    }
}

/// Creators type a card's address by hand, so "Lttstore.com" comes without a scheme
/// and would not open in a browser.
fn with_scheme(url: String) -> String {
    if url.contains("://") {
        url
    } else {
        format!("https://{url}")
    }
}

/// One of the video's info cards as the panel lists it. A video card is a
/// `structuredDescriptionVideoLockupRenderer` and a link a `mediaLockupRenderer`;
/// the fields are read by name so a kind not seen yet still works if it has them.
/// Only the title, texts, picture and target are kept: every endpoint also
/// carries tracking data and a playback URL that names the viewer's address.
fn mention(content: &Value, video_id: &str) -> Option<DescriptionMention> {
    let card = content.as_object()?.values().next()?;
    let command = card
        .get("navigationEndpoint")
        .or_else(|| card.get("endpoint"))?;
    let target = match target(command, Some(video_id))? {
        RichTarget::Url { url } => RichTarget::Url {
            url: with_scheme(url),
        },
        other => other,
    };
    let title = text_of(&card["title"]).filter(|title| !title.is_empty())?;
    let image_url = if matches!(target, RichTarget::Video { .. }) {
        None
    } else {
        largest_url(&card["thumbnailDetails"]["thumbnails"])
            .or_else(|| largest_url(&card["thumbnail"]["thumbnails"]))
    };
    Some(DescriptionMention {
        subtitle: text_of(&card["shortBylineText"])
            .or_else(|| text_of(&card["subtitle"]))
            .filter(|text| !text.is_empty() && !text.eq_ignore_ascii_case(&title)),
        title,
        detail: text_of(&card["metadataDetails"]).filter(|text| !text.is_empty()),
        length_text: text_of(&card["lengthText"]).filter(|text| !text.is_empty()),
        image_url,
        target,
    })
}

/// The AI summary the panel offers on some videos, signed out too: its paragraphs, and the short
/// text the header shows folded when none came.
fn ai_summary(section: &Value) -> Option<AiSummary> {
    let header = &section["header"];
    let mut paragraphs: Vec<String> =
        section["expandedContent"]["videoSummaryContentViewModel"]["paragraphs"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| p["videoSummaryParagraphViewModel"]["text"]["content"].as_str())
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_string)
            .collect();
    if paragraphs.is_empty() {
        paragraphs.extend(text_of(&header["collapsedTitle"]));
    }
    if paragraphs.is_empty() {
        return None;
    }
    Some(AiSummary {
        label: text_of(&header["collapsedLabel"]),
        title: text_of(&header["expandedTitle"]),
        disclaimer: text_of(&header["expandedSubtitle"]),
        paragraphs,
    })
}

fn channel_card(section: &Value) -> Option<DescriptionChannel> {
    let button = |name: &str| &section[name]["buttonRenderer"]["command"]["browseEndpoint"];
    Some(DescriptionChannel {
        name: text_of(&section["sectionTitle"]).filter(|name| !name.is_empty())?,
        subtitle: text_of(&section["sectionSubtitle"]).filter(|text| !text.is_empty()),
        avatar_url: largest_url(&section["channelAvatar"]["thumbnails"]),
        channel_id: section["channelEndpoint"]["browseEndpoint"]["browseId"]
            .as_str()
            .map(ToOwned::to_owned),
        videos_params: button("creatorVideosButton")["params"]
            .as_str()
            .map(ToOwned::to_owned),
        has_about: button("creatorAboutButton").is_object(),
    })
}

fn disclosure(section: &Value, video_id: &str) -> Option<Disclosure> {
    let header = text_of(&section["bodyHeader"]).filter(|text| !text.is_empty());
    let body = rich_text(&section["bodyText"], Some(video_id)).filter(|body| !body.text.is_empty());
    if header.is_none() && body.is_none() {
        return None;
    }
    Some(Disclosure {
        title: text_of(&section["sectionTitle"]).filter(|text| !text.is_empty()),
        header,
        body,
    })
}

/// A headline number. View and upload-time factoids wrap the plain one, so a plain one without a
/// digit is the like count of a video that hides it: a video nobody liked says "0".
fn factoid(entry: &Value, likes_shown: bool) -> Option<Factoid> {
    let plain = entry.get("factoidRenderer").is_some();
    let renderer = entry.get("factoidRenderer").or_else(|| {
        entry
            .as_object()?
            .values()
            .find_map(|wrapper| wrapper["factoid"].get("factoidRenderer"))
    })?;
    let value = text_of(&renderer["value"])?;
    Some(Factoid {
        hidden: plain && !likes_shown && !value.chars().any(char::is_numeric),
        value,
        label: text_of(&renderer["label"])?,
    })
}

fn music_card(card: &Value) -> Option<MusicCard> {
    Some(MusicCard {
        title: card["title"]
            .as_str()
            .filter(|title| !title.is_empty())?
            .to_string(),
        artist: card["subtitle"].as_str().map(ToOwned::to_owned),
        album: text_of(&card["secondarySubtitle"]),
        thumbnail_url: largest_url(&card["image"]["sources"]),
    })
}

fn creator_link(button: &Value) -> Option<CreatorLink> {
    let command = &button["onTap"]["innertubeCommand"];
    let url = command["urlEndpoint"]["url"]
        .as_str()
        .or_else(|| command["commandMetadata"]["webCommandMetadata"]["url"].as_str())?;
    Some(CreatorLink {
        title: button["title"]
            .as_str()
            .filter(|title| !title.is_empty())?
            .to_string(),
        url: unwrap_redirect(url),
        icon_url: button["iconImage"]["url"]
            .as_str()
            .map(ToOwned::to_owned)
            .or_else(|| largest_url(&button["iconImage"]["sources"])),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn with_panel(items: &Value) -> Value {
        json!({ "engagementPanels": [{ "engagementPanelSectionListRenderer": {
            "panelIdentifier": "engagement-panel-structured-description",
            "content": { "structuredDescriptionContentRenderer": { "items": items } }
        } }] })
    }

    #[test]
    fn hidden_likes_are_told_from_a_video_without_likes() {
        let likes = |tile: &str, button: Option<&str>| {
            let mut next = with_panel(&json!([{ "videoDescriptionHeaderRenderer": { "factoid": [
                { "factoidRenderer": { "value": { "simpleText": tile }, "label": { "simpleText": "Likes" } } },
                { "viewCountFactoidRenderer": { "factoid": { "factoidRenderer": {
                    "value": { "simpleText": "No views" }, "label": { "simpleText": "Views" } } } } },
                { "factoidRenderer": { "value": { "simpleText": "Dec 26" }, "label": { "simpleText": "2026" } } }
            ] } }]));
            next["contents"]["twoColumnWatchNextResults"]["results"]["results"]["contents"] = json!([
                { "videoPrimaryInfoRenderer": { "videoActions": { "menuRenderer": { "topLevelButtons": [
                    { "segmentedLikeDislikeButtonViewModel": { "likeButtonViewModel": { "likeButtonViewModel": {
                        "toggleButtonViewModel": { "toggleButtonViewModel": { "defaultButtonViewModel": {
                            "buttonViewModel": { "title": button.unwrap_or("Like") }
                        } } }
                    } } } }
                ] } } } }
            ]);
            description_extras(&next, "v")
                .factoids
                .iter()
                .map(|factoid| factoid.hidden)
                .collect::<Vec<_>>()
        };
        for hidden in ["N/A", "–", "なし", "موجود نیست"] {
            assert_eq!(likes(hidden, None), [true, false, false], "{hidden}");
        }
        assert_eq!(likes("0", Some("0")), [false; 3]);
        assert_eq!(likes("19 میلیون", Some("19 میلیون")), [false; 3]);
    }

    #[test]
    fn factoids_songs_and_links_are_read_from_the_panel() {
        let next = with_panel(&json!([
            { "videoDescriptionHeaderRenderer": { "factoid": [
                { "factoidRenderer": { "value": { "simpleText": "19M" }, "label": { "simpleText": "Likes" } } },
                { "viewCountFactoidRenderer": { "factoid": { "factoidRenderer": {
                    "value": { "simpleText": "1,829,262,761" }, "label": { "simpleText": "Views" } } } } }
            ] } },
            { "horizontalCardListRenderer": {
                "header": { "richListHeaderRenderer": { "title": { "simpleText": "Music" } } },
                "cards": [{ "videoAttributeViewModel": {
                    "title": "Never Gonna Give You Up",
                    "subtitle": "Rick Astley",
                    "secondarySubtitle": { "content": "Whenever You Need Somebody" },
                    "image": { "sources": [{ "url": "https://yt3.googleusercontent.com/song" }] }
                } }]
            } },
            { "videoDescriptionInfocardsSectionRenderer": {
                "sectionTitle": { "simpleText": "Rick Astley" },
                "sectionSubtitle": { "simpleText": "4.4M subscribers" },
                "channelAvatar": { "thumbnails": [{ "url": "https://yt3.ggpht.com/rick", "width": 88 }] },
                "channelEndpoint": { "browseEndpoint": { "browseId": "UCuAXFkgsw1L7xaCfnd5JJOw" } },
                "creatorVideosButton": { "buttonRenderer": { "command": {
                    "browseEndpoint": { "browseId": "UCuAXFkgsw1L7xaCfnd5JJOw", "params": "EgZ2" }
                } } },
                "creatorAboutButton": { "buttonRenderer": { "command": {
                    "browseEndpoint": { "browseId": "UCuAXFkgsw1L7xaCfnd5JJOw", "params": "EgVh" }
                } } },
                "creatorCustomUrlButtons": [
                    { "buttonViewModel": { "title": "Instagram",
                        "iconImage": { "sources": [{ "url": "https://e/ig.png" }] },
                        "onTap": { "innertubeCommand": { "urlEndpoint": {
                            "url": "https://www.youtube.com/redirect?event=x&q=https%3A%2F%2Fwww.instagram.com%2Frick%2F"
                        } } } } }
                ]
            } },
            { "howThisWasMadeSectionViewModel": {
                "sectionTitle": { "content": "How this content was made" },
                "bodyHeader": { "content": "Altered or synthetic content" },
                "bodyText": { "content": "Sound or visuals were altered." }
            } }
        ]));
        let extras = description_extras(&next, "v");
        assert_eq!(
            extras.factoids,
            [
                Factoid {
                    value: "19M".into(),
                    label: "Likes".into(),
                    hidden: false,
                },
                Factoid {
                    value: "1,829,262,761".into(),
                    label: "Views".into(),
                    hidden: false,
                },
            ]
        );
        assert_eq!(extras.music.len(), 1);
        assert_eq!(extras.music[0].artist.as_deref(), Some("Rick Astley"));
        assert_eq!(
            extras.music[0].album.as_deref(),
            Some("Whenever You Need Somebody")
        );
        assert_eq!(
            extras.links,
            [CreatorLink {
                title: "Instagram".into(),
                url: "https://www.instagram.com/rick/".into(),
                icon_url: Some("https://e/ig.png".into()),
            }]
        );
        assert_eq!(
            extras.channel,
            Some(DescriptionChannel {
                name: "Rick Astley".into(),
                subtitle: Some("4.4M subscribers".into()),
                avatar_url: Some("https://yt3.ggpht.com/rick".into()),
                channel_id: Some("UCuAXFkgsw1L7xaCfnd5JJOw".into()),
                videos_params: Some("EgZ2".into()),
                has_about: true,
            })
        );
        let disclosure = extras.disclosure.expect("disclosure");
        assert_eq!(
            disclosure.header.as_deref(),
            Some("Altered or synthetic content")
        );
        assert_eq!(
            disclosure.body.map(|body| body.text).as_deref(),
            Some("Sound or visuals were altered.")
        );
    }

    #[test]
    fn the_ai_summary_is_read_with_its_label_and_warning() {
        let next = with_panel(&json!([{ "expandableMetadataRenderer": {
            "header": {
                "collapsedTitle": { "simpleText": "Short version." },
                "collapsedLabel": { "simpleText": "Summary" },
                "expandedTitle": { "simpleText": "AI-generated video summary" },
                "expandedSubtitle": { "simpleText": "AI can make mistakes, so double-check it." }
            },
            "expandedContent": { "videoSummaryContentViewModel": { "paragraphs": [
                { "videoSummaryParagraphViewModel": { "text": { "content": "First part. " } } },
                { "videoSummaryParagraphViewModel": { "text": { "content": "Second part." } } }
            ] } }
        } }]));
        let summary = description_extras(&next, "v").summary.unwrap();
        assert_eq!(summary.label.as_deref(), Some("Summary"));
        assert_eq!(summary.title.as_deref(), Some("AI-generated video summary"));
        assert_eq!(
            summary.disclaimer.as_deref(),
            Some("AI can make mistakes, so double-check it.")
        );
        assert_eq!(summary.paragraphs, ["First part.", "Second part."]);
    }

    #[test]
    fn a_summary_without_paragraphs_falls_back_to_its_folded_text_and_none_is_none() {
        let folded = with_panel(&json!([{ "expandableMetadataRenderer": {
            "header": { "collapsedTitle": { "simpleText": "Only this." } }
        } }]));
        assert_eq!(
            description_extras(&folded, "v").summary.unwrap().paragraphs,
            ["Only this."]
        );
        assert!(
            description_extras(&with_panel(&json!([])), "v")
                .summary
                .is_none()
        );
    }

    #[test]
    fn mentioned_videos_and_links_are_read_without_their_tracking() {
        let next = with_panel(&json!([{ "videoDescriptionInfocardsSectionRenderer": {
            "sectionTitle": { "simpleText": "Tom Scott" },
            "infocards": [
                { "compactInfocardRenderer": { "content": { "structuredDescriptionVideoLockupRenderer": {
                    "thumbnail": { "thumbnails": [{ "url": "https://yt3.ggpht.com/proxy/x=s224", "width": 224 }] },
                    "title": { "simpleText": "Design and Build a PCB" },
                    "shortBylineText": { "simpleText": "by The Engineering Mindset" },
                    "metadataDetails": { "simpleText": "672K views · 4 years ago" },
                    "lengthText": { "simpleText": "10:44" },
                    "navigationEndpoint": {
                        "clickTrackingParams": "tracking-token",
                        "watchEndpoint": {
                            "videoId": "hr1gUTix3_M",
                            "watchEndpointSupportedOnesieConfig": { "html5PlaybackOnesieConfig": {
                                "commonConfig": { "url": "https://rr1---sn-x.googlevideo.com/initplayback?ip=1.2.3.4" }
                            } }
                        }
                    },
                    "trackingParams": "tracking-token"
                } } } },
                { "compactInfocardRenderer": { "content": { "mediaLockupRenderer": {
                    "title": { "simpleText": "Tom Scott on Nebula" },
                    "subtitle": { "simpleText": "Sign up" },
                    "thumbnailDetails": { "thumbnails": [
                        { "url": "https://i.ytimg.com/an/v/small_hq.jpg", "width": 112 },
                        { "url": "https://i.ytimg.com/an/v/large_hq.jpg", "width": 224 }
                    ] },
                    "endpoint": { "urlEndpoint": {
                        "url": "https://www.youtube.com/redirect?event=infocard&redir_token=t&q=https%3A%2F%2Fgo.nebula.tv%2Ftomscott"
                    } }
                } } } },
                { "compactInfocardRenderer": { "content": { "mediaLockupRenderer": {
                    "title": { "simpleText": "Check out our Merch!" },
                    "subtitle": { "simpleText": "Check out our Merch!" },
                    "endpoint": { "urlEndpoint": {
                        "url": "https://www.youtube.com/redirect?event=infocard&q=Lttstore.com"
                    } }
                } } } },
                { "compactInfocardRenderer": { "content": { "mediaLockupRenderer": {
                    "title": { "simpleText": "No target" }
                } } } }
            ]
        } }]));
        let mentions = description_extras(&next, "v").mentions;
        assert_eq!(
            mentions,
            [
                DescriptionMention {
                    title: "Design and Build a PCB".into(),
                    subtitle: Some("by The Engineering Mindset".into()),
                    detail: Some("672K views · 4 years ago".into()),
                    length_text: Some("10:44".into()),
                    image_url: None,
                    target: RichTarget::Video {
                        video_id: "hr1gUTix3_M".into(),
                        start_seconds: None,
                    },
                },
                DescriptionMention {
                    title: "Tom Scott on Nebula".into(),
                    subtitle: Some("Sign up".into()),
                    detail: None,
                    length_text: None,
                    image_url: Some("https://i.ytimg.com/an/v/large_hq.jpg".into()),
                    target: RichTarget::Url {
                        url: "https://go.nebula.tv/tomscott".into(),
                    },
                },
                DescriptionMention {
                    title: "Check out our Merch!".into(),
                    subtitle: None,
                    detail: None,
                    length_text: None,
                    image_url: None,
                    target: RichTarget::Url {
                        url: "https://Lttstore.com".into(),
                    },
                },
            ]
        );
        let serialized = serde_json::to_string(&mentions).unwrap();
        assert!(!serialized.contains("googlevideo"));
        assert!(!serialized.contains("tracking"));
        assert!(!serialized.contains("redirect"));
    }

    #[test]
    fn the_formatted_description_is_kept_even_when_it_reads_differently() {
        let next = json!({ "contents": { "twoColumnWatchNextResults": { "results": { "results": {
            "contents": [{ "videoSecondaryInfoRenderer": { "attributedDescription": {
                "content": "Hola instagram.com/rick",
                "commandRuns": [{ "startIndex": 5, "length": 18, "onTap": { "innertubeCommand": {
                    "urlEndpoint": { "url": "https://www.instagram.com/rick/" } } } }]
            } } }]
        } } } } });
        let rich = description_rich(&next, "v").expect("formatted description");
        assert_eq!(rich.text, "Hola instagram.com/rick");
        assert_eq!(rich.spans.len(), 1);
        assert!(description_rich(&json!({}), "v").is_none());
    }
}
