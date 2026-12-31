//! An artist's popular songs as the `YouTube` Music app lists them: up to 20, where the
//! website gives five.

use serde_json::{Value, json};

use super::clients::ANDROID_MUSIC_PAGES;
use crate::api::innertube::InnertubeClient;
use crate::errors::AppResult;
use crate::models::music::{Artist, SongItem};

const LIST_MODEL: &str = "musicListItemCarouselModel";
const SEPARATOR: &str = " \u{2022} ";
const ROWS: &str = "contents.singleColumnBrowseResultsRenderer.tabs.tabRenderer.content.sectionListRenderer.contents.itemSectionRenderer.contents.elementRenderer.newElement.type.componentType.model.musicListItemCarouselModel.items";
/// The only parts read. The full answer is several megabytes, these are about 2 KB.
const ROW_FIELDS: [&str; 5] = [
    "title",
    "subtitle",
    "thumbnail.image.sources.url",
    "onTap.innertubeCommand.watchEndpoint.videoId",
    "musicInlineBadges.iconName",
];

impl InnertubeClient {
    /// The popular songs of the artist whose page lists `known`. Empty for a page without them.
    pub(crate) async fn music_artist_popular_songs(
        &self,
        browse_id: &str,
        known: &[String],
    ) -> AppResult<Vec<SongItem>> {
        let mut payload = json!({ "browseId": browse_id });
        let res = self
            .post_music(
                "browse",
                &ANDROID_MUSIC_PAGES,
                &mut payload,
                Some(&fields_query()),
            )
            .await?;
        Ok(popular_songs(&res, known))
    }
}

fn fields_query() -> String {
    let fields = ROW_FIELDS.map(|field| format!("{ROWS}.{field}"));
    format!("&fields={}", fields.join(","))
}

/// The page can hold other lists of the same shape, such as a live stream, so the
/// right one is the list that shares a song with the website's.
fn popular_songs(res: &Value, known: &[String]) -> Vec<SongItem> {
    let mut lists = Vec::new();
    collect_lists(res, &mut lists);
    lists
        .into_iter()
        .map(|items| items.iter().filter_map(song).collect::<Vec<_>>())
        .find(|songs| songs.iter().any(|song| known.contains(&song.id)))
        .unwrap_or_default()
}

fn collect_lists<'a>(value: &'a Value, lists: &mut Vec<&'a Vec<Value>>) {
    match value {
        Value::Object(map) => {
            for (key, child) in map {
                match child["items"].as_array() {
                    Some(items) if key == LIST_MODEL => lists.push(items),
                    _ => collect_lists(child, lists),
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|item| collect_lists(item, lists)),
        _ => {}
    }
}

fn song(row: &Value) -> Option<SongItem> {
    let id = row["onTap"]["innertubeCommand"]["watchEndpoint"]["videoId"].as_str()?;
    let mut line = row["subtitle"]
        .as_str()
        .unwrap_or_default()
        .split(SEPARATOR);
    let artist = line.next().filter(|name| !name.is_empty());
    Some(SongItem {
        id: id.to_string(),
        title: row["title"].as_str()?.to_string(),
        artists: artist
            .map(|name| Artist {
                name: name.to_string(),
                id: None,
            })
            .into_iter()
            .collect(),
        album: None,
        duration: None,
        music_video_type: None,
        thumbnail: row["thumbnail"]["image"]["sources"]
            .as_array()
            .and_then(|sources| sources.last()?["url"].as_str())
            .unwrap_or_default()
            .to_string(),
        explicit: row["musicInlineBadges"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|badge| {
                badge["iconName"]
                    .as_str()
                    .is_some_and(|icon| icon.contains("explicit"))
            }),
        video_id: Some(id.to_string()),
        playlist_id: None,
        params: None,
        views_text: line.last().map(ToOwned::to_owned),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(id: &str) -> Value {
        json!({
            "title": id,
            "subtitle": "Eminem \u{2022} 2.6B plays",
            "thumbnail": { "image": { "sources": [{ "url": "small" }, { "url": "large" }] } },
            "onTap": { "innertubeCommand": { "watchEndpoint": { "videoId": id } } },
            "musicInlineBadges": [{ "iconName": "yt_outline_explicit" }]
        })
    }

    fn page(lists: &[&[&str]]) -> Value {
        let models: Vec<Value> = lists
            .iter()
            .map(|ids| {
                let items: Vec<Value> = ids.iter().map(|id| row(id)).collect();
                json!({ "model": { LIST_MODEL: { "items": items } } })
            })
            .collect();
        json!({ "contents": models })
    }

    #[test]
    fn the_list_is_the_one_sharing_a_song_with_the_page() {
        let songs = popular_songs(&page(&[&["live"], &["a", "b"]]), &["b".into()]);
        let ids: Vec<_> = songs.iter().map(|song| song.id.as_str()).collect();
        assert_eq!(ids, ["a", "b"]);
        assert_eq!(songs[0].artists[0].name, "Eminem");
        assert_eq!(songs[0].views_text.as_deref(), Some("2.6B plays"));
        assert_eq!(songs[0].thumbnail, "large");
        assert!(songs[0].explicit);
        assert!(popular_songs(&page(&[&["live"]]), &["b".into()]).is_empty());
        assert!(popular_songs(&json!({}), &["b".into()]).is_empty());
    }
}
