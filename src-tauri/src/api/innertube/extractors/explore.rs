//! Explore, rebuilt on the destinations that still answer anonymously (Flow for
//! Android's `ExploreDestination`). `FEtrending` and `FEexplore` answer 400 on
//! every client since 2026-09-18, and charts.youtube.com 429 since 2026-10-08,
//! so there is no anonymous "Trending" left. Movies still answers, but signed out every
//! title on it asks for payment, so Explore leaves it out (#968). Podcasts, Shopping and
//! Courses answer only in some countries and come back empty elsewhere. Music reads the music
//! channel's page, which answers again, below the region's chart. Only the browse ids live
//! here: every shelf and tab token is read back out of the page that carries it,
//! so a token rotation cannot strand a destination.

use serde_json::{Value, json};

use crate::api::innertube::InnertubeClient;
use crate::api::innertube::core::clients;
use crate::api::innertube::core::utils::short_video_summary_from_item;
use crate::api::innertube::json::continuation::{continuation_item_lists, last_continuation_token};
use crate::api::innertube::json::text::text_of;
use crate::api::innertube::json::thumbnail::{largest_url, normalize_youtube_image_url};
use crate::api::innertube::renderers::lockup::{lockup_item, related_to_video};
use crate::api::innertube::renderers::video::video_from_item;
use crate::errors::{AppError, AppResult};
use crate::models::channel::PlaylistSummary;
use crate::models::explore::{
    ExploreGame, ExploreGrid, ExplorePage, ExploreShelf, ExploreTab, ExploreTarget,
};
use crate::models::music::YTItem;
use crate::models::video::VideoSummary;

const TRENDING_PLAYLIST_PREFIX: &str = "OLAK5uy_";

/// A destination's browse id, and its params when it has any.
fn destination(id: &str) -> Option<(&'static str, Option<&'static str>)> {
    Some(match id {
        "live" => ("UC4R8DWoMoI7CAwX8_LjQHig", None),
        "gaming" => ("UCOpNcN46UbXVtpKMrmU4Abg", None),
        "music" => ("UC-9-kyTW8ZkZNDHQJ6FgpwQ", None),
        "news" => ("FEnews_destination", None),
        "sports" => ("UCEgdi0XIXXZ-qJOFPf4JSKw", None),
        "learning" => ("UCtFRv9O2AHqOZjjynzrv-xg", None),
        "fashion" => ("UCrpQ4p1Ql_hG8rKXIKM1MOQ", None),
        // The landing with every section, as the web guide's Podcasts link asks for it.
        // Without params the browse answers 400.
        "podcasts" => ("FEpodcasts_destination", Some("qgcCCAE%3D")),
        "shopping" => ("UCkYQyvc_i9hXEo4xic9Hh2g", None),
        "originals" => ("UCqVDpXKLmKeBU_yyt_QkItQ", None),
        // youtube.com/courses outside the countries that have Courses serves the
        // Learning page instead, which Explore already has.
        "courses" => ("FEcourses_destination", None),
        _ => return None,
    })
}

fn sanitize_region(region: Option<&str>) -> String {
    crate::api::innertube::core::locale::normalize_country(region)
}

fn target_of(endpoint: &Value) -> Option<ExploreTarget> {
    let browse = &endpoint["browseEndpoint"];
    Some(ExploreTarget {
        browse_id: browse["browseId"].as_str()?.to_string(),
        params: browse["params"].as_str().map(ToOwned::to_owned),
    })
}

fn tab_renderers(page: &Value) -> Vec<&Value> {
    page["contents"]["twoColumnBrowseResultsRenderer"]["tabs"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|tab| {
            tab.get("tabRenderer")
                .or_else(|| tab.get("expandableTabRenderer"))
        })
        .collect()
}

/// The selected tab's content, falling back to the first that has any: News
/// marks a tab selected, Live does not.
fn selected_container(page: &Value) -> Option<&Value> {
    let tabs = tab_renderers(page);
    let tab = tabs
        .iter()
        .find(|tab| tab["selected"].as_bool() == Some(true) && tab.get("content").is_some())
        .or_else(|| tabs.iter().find(|tab| tab.get("content").is_some()))?;
    let content = &tab["content"];
    content
        .get("richGridRenderer")
        .or_else(|| content.get("sectionListRenderer"))
}

/// A card as a section list lays it out, or as a rich grid wraps it.
fn unwrapped(item: &Value) -> &Value {
    item.get("richItemRenderer")
        .map_or(item, |rich| &rich["content"])
}

fn lockup_of(item: &Value) -> Option<crate::models::video::RelatedContentItem> {
    lockup_item(unwrapped(item).get("lockupViewModel")?)
}

fn video_of(item: &Value) -> Option<VideoSummary> {
    video_from_item(item).or_else(|| {
        lockup_of(item)
            .filter(|lockup| lockup.item_type == "video")
            .map(related_to_video)
    })
}

/// A playlist or mix card.
fn playlist_of(item: &Value) -> Option<PlaylistSummary> {
    let lockup = lockup_of(item).filter(|lockup| lockup.item_type != "video")?;
    Some(PlaylistSummary {
        id: lockup.playlist_id?,
        title: lockup.title,
        thumbnail_url: lockup.thumbnail_url,
        video_count_text: lockup.view_count_text,
    })
}

/// A shelf as a rich grid (`richShelfRenderer`) or a section list
/// (`shelfRenderer` around a grid or list) holds it.
fn shelf_of(shelf: &Value) -> Option<ExploreShelf> {
    let content = &shelf["content"];
    let items = shelf["contents"]
        .as_array()
        .or_else(|| content["gridRenderer"]["items"].as_array())
        .or_else(|| content["horizontalListRenderer"]["items"].as_array())
        .or_else(|| content["verticalListRenderer"]["items"].as_array())
        .or_else(|| content["expandedShelfContentsRenderer"]["items"].as_array())?;
    let videos: Vec<VideoSummary> = items.iter().filter_map(video_of).collect();
    let playlists: Vec<PlaylistSummary> = items.iter().filter_map(playlist_of).collect();
    // A channel's shelf can mix Shorts in with its videos (YouTube Originals).
    let shorts: Vec<_> = items
        .iter()
        .filter_map(|item| short_video_summary_from_item(unwrapped(item)))
        .collect();
    if videos.is_empty() && playlists.is_empty() && shorts.is_empty() {
        return None;
    }
    Some(ExploreShelf {
        title: text_of(&shelf["title"]).unwrap_or_default(),
        videos,
        playlists,
        shorts,
        games: Vec::new(),
        more: target_of(&shelf["endpoint"]),
    })
}

fn game_of(card: &Value) -> Option<ExploreGame> {
    let game = &card["gameCardRenderer"]["game"]["gameDetailsRenderer"];
    Some(ExploreGame {
        title: text_of(&game["title"])?,
        box_art_url: largest_url(&game["boxArt"]["thumbnails"])
            .map(|url| normalize_youtube_image_url(&url)),
        channel_id: game["endpoint"]["browseEndpoint"]["browseId"]
            .as_str()?
            .to_string(),
    })
}

/// A row of Gaming's landing page: video cards or game cards under a header,
/// which links a video row to its full tab ("Trending videos").
fn card_list_of(list: &Value) -> Option<ExploreShelf> {
    let cards = list["cards"].as_array()?;
    let videos: Vec<VideoSummary> = cards.iter().filter_map(video_of).collect();
    let games: Vec<ExploreGame> = cards.iter().filter_map(game_of).collect();
    if videos.is_empty() && games.is_empty() {
        return None;
    }
    let header = &list["header"]["richListHeaderRenderer"];
    // A games row links to a page of games, which "See all" has no grid for.
    let more = (!videos.is_empty())
        .then(|| target_of(&header["endpoint"]))
        .flatten();
    Some(ExploreShelf {
        title: text_of(&header["title"]).unwrap_or_default(),
        videos,
        playlists: Vec::new(),
        shorts: Vec::new(),
        games,
        more,
    })
}

fn reel_shelf_of(shelf: &Value) -> Option<ExploreShelf> {
    let shorts: Vec<_> = shelf["items"]
        .as_array()?
        .iter()
        .filter_map(short_video_summary_from_item)
        .collect();
    (!shorts.is_empty()).then(|| ExploreShelf {
        title: text_of(&shelf["title"]).unwrap_or_default(),
        videos: Vec::new(),
        playlists: Vec::new(),
        shorts,
        games: Vec::new(),
        more: None,
    })
}

/// Cards laid straight into a page's grid, outside any shelf.
#[derive(Default)]
struct Loose {
    videos: Vec<VideoSummary>,
    playlists: Vec<PlaylistSummary>,
}

fn collect_shelves(items: &[Value], shelves: &mut Vec<ExploreShelf>, loose: &mut Loose) {
    for item in items {
        if let Some(inner) = item["itemSectionRenderer"]["contents"].as_array() {
            collect_shelves(inner, shelves, loose);
        } else if let Some(shelf) = item["richSectionRenderer"]["content"]
            .get("richShelfRenderer")
            .or_else(|| item.get("shelfRenderer"))
        {
            shelves.extend(shelf_of(shelf));
        } else if let Some(list) = item.get("horizontalCardListRenderer") {
            shelves.extend(card_list_of(list));
        } else if let Some(reels) = item.get("reelShelfRenderer") {
            shelves.extend(reel_shelf_of(reels));
        } else if let Some(video) = video_of(item) {
            loose.videos.push(video);
        } else if let Some(playlist) = playlist_of(item) {
            // Popular podcasts' grid is all shows.
            loose.playlists.push(playlist);
        }
    }
}

/// A destination landing page or one of its tabs.
#[must_use]
pub fn parse_explore_page(page: &Value) -> ExplorePage {
    let mut shelves = Vec::new();
    let mut loose = Loose::default();
    if let Some(items) =
        selected_container(page).and_then(|container| container["contents"].as_array())
    {
        collect_shelves(items, &mut shelves, &mut loose);
    }
    // Cards laid straight into the grid read as one shelf under the page's title.
    let title = page["header"]["pageHeaderRenderer"]["pageTitle"]
        .as_str()
        .filter(|title| !title.is_empty())
        .map(ToOwned::to_owned);
    if !loose.videos.is_empty() || !loose.playlists.is_empty() {
        shelves.insert(
            0,
            ExploreShelf {
                title: title.clone().unwrap_or_default(),
                videos: loose.videos,
                playlists: loose.playlists,
                shorts: Vec::new(),
                games: Vec::new(),
                more: None,
            },
        );
    }
    let tabs = tab_renderers(page)
        .into_iter()
        .filter_map(|tab| {
            Some(ExploreTab {
                title: text_of(&tab["title"])?.trim().to_string(),
                target: target_of(&tab["endpoint"])?,
                selected: tab["selected"].as_bool().unwrap_or(false),
            })
        })
        .filter(|tab| !tab.title.is_empty())
        .collect();
    ExplorePage {
        title,
        tabs,
        shelves,
    }
}

/// A page of a shelf's full grid: the first, or a continuation.
#[must_use]
pub fn parse_explore_grid(page: &Value) -> ExploreGrid {
    let first: Vec<&Vec<Value>> = selected_container(page)
        .and_then(|container| container["contents"].as_array())
        .into_iter()
        .collect();
    let lists: Vec<&Vec<Value>> = first
        .into_iter()
        .chain(continuation_item_lists(page))
        .collect();
    let mut shelves = Vec::new();
    let mut loose = Loose::default();
    for list in &lists {
        collect_shelves(list, &mut shelves, &mut loose);
    }
    let Loose {
        mut videos,
        mut playlists,
    } = loose;
    for shelf in shelves {
        videos.extend(shelf.videos);
        playlists.extend(shelf.playlists);
    }
    let mut seen = std::collections::HashSet::new();
    videos.retain(|video| seen.insert(video.id.clone()));
    playlists.retain(|playlist| seen.insert(playlist.id.clone()));
    ExploreGrid {
        videos,
        playlists,
        continuation: lists.last().and_then(|list| last_continuation_token(list)),
    }
}

/// The Music destination: the region's ranked chart, then the Music page's
/// shelves. Either one is enough; when both fail the chart's error is the one
/// shown, so being rate limited still reads as such.
fn with_chart_first(
    page: AppResult<ExplorePage>,
    chart: AppResult<ExplorePage>,
) -> AppResult<ExplorePage> {
    match (page, chart) {
        (Ok(mut page), Ok(chart)) => {
            page.shelves.splice(0..0, chart.shelves);
            Ok(page)
        }
        (Ok(page), Err(error)) => {
            tracing::warn!(%error, "Explore music chart failed; showing the Music page alone");
            Ok(page)
        }
        (Err(error), Ok(chart)) => {
            tracing::warn!(%error, "Explore Music page failed; showing the chart alone");
            Ok(chart)
        }
        (Err(_), Err(error)) => Err(error),
    }
}

impl InnertubeClient {
    /// A browse request in `region`, under the visitor identity every other
    /// request carries: a see-all grid's continuation is refused without it.
    async fn explore_browse(&self, mut body: Value, region: Option<&str>) -> AppResult<Value> {
        let visitor = self.fetch_visitor_data().await;
        body["context"] = clients::WEB.context(visitor.as_deref(), Some(&sanitize_region(region)));
        self.post_innertube("browse", &clients::WEB, &mut body)
            .await
    }

    /// One of Explore's destinations: `live`, `gaming`, `music`, `news`,
    /// `sports`, `learning`, `fashion`, `podcasts`, `shopping`, `originals` or `courses`.
    pub async fn get_explore_destination(
        &self,
        id: &str,
        region: Option<&str>,
    ) -> AppResult<ExplorePage> {
        let (browse_id, params) = destination(id)
            .ok_or_else(|| AppError::Validation(format!("Unknown Explore destination {id}")))?;
        if id == "music" {
            let (page, chart) = tokio::join!(
                self.get_explore_page(browse_id, params, region),
                self.music_video_chart(region)
            );
            // The Music channel's only other tab is its posts, which Explore does not show.
            return with_chart_first(page, chart).map(|page| ExplorePage {
                tabs: Vec::new(),
                ..page
            });
        }
        self.get_explore_page(browse_id, params, region).await
    }

    /// A destination page or one of its tabs, by the target a response named.
    pub async fn get_explore_page(
        &self,
        browse_id: &str,
        params: Option<&str>,
        region: Option<&str>,
    ) -> AppResult<ExplorePage> {
        let mut body = json!({ "browseId": browse_id });
        if let Some(params) = params {
            body["params"] = json!(params);
        }
        Ok(parse_explore_page(
            &self.explore_browse(body, region).await?,
        ))
    }

    /// A shelf's full grid, page by page.
    pub async fn get_explore_grid(
        &self,
        target: Option<&ExploreTarget>,
        continuation: Option<&str>,
        region: Option<&str>,
    ) -> AppResult<ExploreGrid> {
        let body = match (continuation, target) {
            (Some(token), _) => json!({ "continuation": token }),
            (None, Some(target)) => {
                let mut body = json!({ "browseId": target.browse_id });
                if let Some(params) = &target.params {
                    body["params"] = json!(params);
                }
                body
            }
            (None, None) => {
                return Err(AppError::Validation(
                    "An Explore grid needs a target or a token".into(),
                ));
            }
        };
        Ok(parse_explore_grid(
            &self.explore_browse(body, region).await?,
        ))
    }

    /// The region's trending music videos, ranked, from the music service's
    /// charts: the auto-generated trending playlist when the region has one,
    /// else its first video chart.
    async fn music_video_chart(&self, region: Option<&str>) -> AppResult<ExplorePage> {
        let region = sanitize_region(region);
        let charts = self.music_charts_page(None, Some(&region)).await?;
        let playlists: Vec<_> = charts
            .sections
            .iter()
            .filter(|section| section.chart_type == "Playlists")
            .flat_map(|section| &section.items)
            .filter_map(|item| match item {
                YTItem::Playlist(playlist) => Some(playlist),
                _ => None,
            })
            .collect();
        let chart = playlists
            .iter()
            .find(|playlist| {
                playlist
                    .id
                    .trim_start_matches("VL")
                    .starts_with(TRENDING_PLAYLIST_PREFIX)
            })
            .or_else(|| playlists.first())
            .ok_or_else(|| {
                AppError::ContentNotAvailable("No music chart for this region".into())
            })?;
        let playlist = self
            .get_playlist_details(chart.id.trim_start_matches("VL"), None)
            .await?;
        let mut videos = playlist.videos;
        for (index, video) in videos.iter_mut().enumerate() {
            video.badges.insert(0, format!("#{}", index + 1));
        }
        Ok(ExplorePage {
            title: Some(chart.title.clone()),
            tabs: Vec::new(),
            shelves: vec![ExploreShelf {
                title: chart.title.clone(),
                videos,
                playlists: Vec::new(),
                shorts: Vec::new(),
                games: Vec::new(),
                more: None,
            }],
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn video(id: &str) -> Value {
        json!({ "richItemRenderer": { "content": { "videoRenderer": {
            "videoId": id, "title": { "runs": [{ "text": id }] }
        } } } })
    }

    #[test]
    fn a_rich_grid_page_reads_its_shelves_and_tabs() {
        let page = json!({
            "header": { "pageHeaderRenderer": { "pageTitle": "News" } },
            "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
                { "tabRenderer": { "title": "Top stories", "selected": true,
                    "endpoint": { "browseEndpoint": { "browseId": "FEnews_destination", "params": "TOP" } },
                    "content": { "richGridRenderer": { "contents": [
                        { "richSectionRenderer": { "content": { "carouselItemRenderer": {} } } },
                        { "richSectionRenderer": { "content": { "richShelfRenderer": {
                            "title": { "runs": [{ "text": "Live Now" }] },
                            "contents": [video("aaaaaaaaaaa"), video("bbbbbbbbbbb")],
                            "endpoint": { "browseEndpoint": { "browseId": "UC4R8DWoMoI7CAwX8_LjQHig", "params": "MORE" } }
                        } } } }
                    ] } } } },
                { "tabRenderer": { "title": "Sports",
                    "endpoint": { "browseEndpoint": { "browseId": "FEnews_destination", "params": "SPORTS" } } } }
            ] } }
        });
        let parsed = parse_explore_page(&page);
        assert_eq!(parsed.title.as_deref(), Some("News"));
        assert_eq!(parsed.shelves.len(), 1);
        assert_eq!(parsed.shelves[0].title, "Live Now");
        assert_eq!(parsed.shelves[0].videos.len(), 2);
        assert_eq!(
            parsed.shelves[0]
                .more
                .as_ref()
                .and_then(|more| more.params.as_deref()),
            Some("MORE")
        );
        assert_eq!(parsed.tabs.len(), 2);
        assert!(parsed.tabs[0].selected);
        assert_eq!(parsed.tabs[1].target.params.as_deref(), Some("SPORTS"));
    }

    fn lockup(kind: &str, id: &str, command: &Value) -> Value {
        json!({ "richItemRenderer": { "content": { "lockupViewModel": {
            "contentType": kind,
            "contentId": id,
            "rendererContext": { "commandContext": { "onTap": { "innertubeCommand": command } } },
            "metadata": { "lockupMetadataViewModel": { "title": { "content": id } } }
        } } } })
    }

    fn rich_shelf(title: &str, contents: &[Value]) -> Value {
        json!({ "richSectionRenderer": { "content": { "richShelfRenderer": {
            "title": { "runs": [{ "text": title }] },
            "contents": contents
        } } } })
    }

    #[test]
    fn shelves_of_mixes_and_playlists_are_kept() {
        let page = json!({ "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
            { "tabRenderer": { "selected": true, "content": { "richGridRenderer": { "contents": [
                rich_shelf("Today's Biggest Hits", &[lockup(
                    "LOCKUP_CONTENT_TYPE_STATION",
                    "RDCLAK5uy_hits",
                    &json!({ "watchPlaylistEndpoint": { "playlistId": "RDCLAK5uy_hits" } }),
                )]),
                rich_shelf("Top Charts", &[lockup(
                    "LOCKUP_CONTENT_TYPE_PLAYLIST",
                    "PLcharts",
                    &json!({ "watchEndpoint": { "videoId": "fffffffffff", "playlistId": "PLcharts" } }),
                )]),
                rich_shelf("New This Week", &[lockup(
                    "LOCKUP_CONTENT_TYPE_VIDEO",
                    "ggggggggggg",
                    &json!({ "watchEndpoint": { "videoId": "ggggggggggg" } }),
                )]),
            ] } } } }
        ] } } });
        let parsed = parse_explore_page(&page);
        let titles: Vec<&str> = parsed
            .shelves
            .iter()
            .map(|shelf| shelf.title.as_str())
            .collect();
        assert_eq!(
            titles,
            ["Today's Biggest Hits", "Top Charts", "New This Week"]
        );
        assert_eq!(parsed.shelves[0].playlists[0].id, "RDCLAK5uy_hits");
        assert!(parsed.shelves[0].videos.is_empty());
        assert_eq!(parsed.shelves[1].playlists[0].id, "PLcharts");
        assert_eq!(parsed.shelves[2].videos[0].id, "ggggggggggg");
        assert!(parsed.shelves[2].playlists.is_empty());
    }

    #[test]
    fn gaming_reads_its_card_rows_shorts_and_games() {
        let page = json!({ "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
            { "tabRenderer": { "selected": true, "content": { "sectionListRenderer": { "contents": [
                { "itemSectionRenderer": { "contents": [
                    { "carouselItemRenderer": { "carouselItems": [] } },
                    { "horizontalCardListRenderer": {
                        "header": { "richListHeaderRenderer": {
                            "title": { "runs": [{ "text": "Trending videos" }] },
                            "endpoint": { "browseEndpoint": {
                                "browseId": "UCOpNcN46UbXVtpKMrmU4Abg", "params": "TRENDING" } }
                        } },
                        "cards": [{ "videoCardRenderer": {
                            "videoId": "hhhhhhhhhhh", "title": { "runs": [{ "text": "H" }] } } }]
                    } },
                    { "reelShelfRenderer": {
                        "title": { "runs": [{ "text": "Featured Shorts" }] },
                        "items": [{ "shortsLockupViewModel": {
                            "entityId": "shorts-shelf-item-iiiiiiiiiii",
                            "onTap": { "innertubeCommand": { "reelWatchEndpoint": { "videoId": "iiiiiiiiiii" } } },
                            "overlayMetadata": { "primaryText": { "content": "I" } }
                        } }]
                    } },
                    { "horizontalCardListRenderer": {
                        "header": { "richListHeaderRenderer": {
                            "title": { "runs": [{ "text": "Top live games" }] },
                            "endpoint": { "browseEndpoint": {
                                "browseId": "UCOpNcN46UbXVtpKMrmU4Abg", "params": "GAMES" } }
                        } },
                        "cards": [{ "gameCardRenderer": { "game": { "gameDetailsRenderer": {
                            "title": { "simpleText": "A game" },
                            "boxArt": { "thumbnails": [{ "url": "//yt3.googleusercontent.com/box" }] },
                            "endpoint": { "browseEndpoint": { "browseId": "UCgame" } }
                        } } } }]
                    } }
                ] } }
            ] } } } }
        ] } } });
        let parsed = parse_explore_page(&page);
        let titles: Vec<&str> = parsed
            .shelves
            .iter()
            .map(|shelf| shelf.title.as_str())
            .collect();
        assert_eq!(
            titles,
            ["Trending videos", "Featured Shorts", "Top live games"]
        );
        let trending = &parsed.shelves[0];
        assert_eq!(trending.videos[0].id, "hhhhhhhhhhh");
        assert_eq!(
            trending
                .more
                .as_ref()
                .and_then(|more| more.params.as_deref()),
            Some("TRENDING")
        );
        assert_eq!(parsed.shelves[1].shorts[0].id, "iiiiiiiiiii");
        let games = &parsed.shelves[2];
        assert_eq!(games.games[0].channel_id, "UCgame");
        assert!(
            games.games[0]
                .box_art_url
                .as_deref()
                .is_some_and(|url| url.starts_with("https://yt3."))
        );
        assert!(games.more.is_none());
    }

    fn page_with(title: &str) -> ExplorePage {
        ExplorePage {
            title: None,
            tabs: Vec::new(),
            shelves: vec![ExploreShelf {
                title: title.to_string(),
                videos: Vec::new(),
                playlists: Vec::new(),
                shorts: Vec::new(),
                games: Vec::new(),
                more: None,
            }],
        }
    }

    #[test]
    fn the_music_chart_leads_and_either_source_is_enough() {
        let both = with_chart_first(Ok(page_with("Hits")), Ok(page_with("Trending 20"))).unwrap();
        let titles: Vec<&str> = both
            .shelves
            .iter()
            .map(|shelf| shelf.title.as_str())
            .collect();
        assert_eq!(titles, ["Trending 20", "Hits"]);

        let page_only = with_chart_first(
            Ok(page_with("Hits")),
            Err(AppError::RateLimited("429".into())),
        );
        assert_eq!(page_only.unwrap().shelves[0].title, "Hits");

        let chart_only = with_chart_first(
            Err(AppError::Internal("400".into())),
            Ok(page_with("Trending 20")),
        );
        assert_eq!(chart_only.unwrap().shelves[0].title, "Trending 20");

        let neither = with_chart_first(
            Err(AppError::Internal("400".into())),
            Err(AppError::RateLimited("429".into())),
        );
        assert!(matches!(neither, Err(AppError::RateLimited(_))));
    }

    /// A podcast show or a course as YouTube lays it out: a playlist lockup
    /// whose tap plays its first episode within the list.
    fn show(kind: &str, id: &str) -> Value {
        lockup(
            kind,
            id,
            &json!({ "watchEndpoint": { "videoId": "eeeeeeeeeee", "playlistId": id } }),
        )
    }

    fn section(title: &str, items: Vec<Value>, more: Option<Value>) -> Value {
        let mut shelf = json!({ "title": { "runs": [{ "text": title }] }, "contents": items });
        if let Some(more) = more {
            shelf["endpoint"] = more;
        }
        json!({ "richSectionRenderer": { "content": { "richShelfRenderer": shelf } } })
    }

    fn rich_grid_page(title: &str, contents: Vec<Value>) -> Value {
        json!({
            "header": { "pageHeaderRenderer": { "pageTitle": title } },
            "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
                { "tabRenderer": { "selected": true, "content": { "richGridRenderer": { "contents": contents } } } }
            ] } }
        })
    }

    #[test]
    fn the_podcasts_landing_keeps_every_section_in_order() {
        let podcast = "LOCKUP_CONTENT_TYPE_PODCAST";
        let page = rich_grid_page(
            "Podcasts",
            vec![
                section(
                    "New shows",
                    vec![show(podcast, "PLnew1"), show(podcast, "PLnew2")],
                    None,
                ),
                section(
                    "Popular podcasts",
                    vec![show(podcast, "PLpop1")],
                    Some(json!({ "browseEndpoint": {
                        "browseId": "FEpodcasts_destination", "params": "qgcCCAI%3D"
                    } })),
                ),
                section("Live now", vec![video("lllllllllll")], None),
                section("True crime", vec![show(podcast, "PLcrime")], None),
            ],
        );
        let parsed = parse_explore_page(&page);
        let titles: Vec<&str> = parsed
            .shelves
            .iter()
            .map(|shelf| shelf.title.as_str())
            .collect();
        assert_eq!(
            titles,
            ["New shows", "Popular podcasts", "Live now", "True crime"]
        );
        assert_eq!(parsed.shelves[0].playlists[1].id, "PLnew2");
        assert!(parsed.shelves[0].more.is_none());
        let more = parsed.shelves[1].more.as_ref().unwrap();
        assert_eq!(more.params.as_deref(), Some("qgcCCAI%3D"));
        assert_eq!(parsed.shelves[2].videos[0].id, "lllllllllll");
    }

    #[test]
    fn a_grid_of_shows_reads_as_playlists() {
        let podcast = "LOCKUP_CONTENT_TYPE_PODCAST";
        let grid = parse_explore_grid(&rich_grid_page(
            "Podcasts",
            vec![
                show(podcast, "PLone"),
                show(podcast, "PLtwo"),
                show(podcast, "PLone"),
            ],
        ));
        assert!(grid.videos.is_empty());
        let ids: Vec<&str> = grid
            .playlists
            .iter()
            .map(|playlist| playlist.id.as_str())
            .collect();
        assert_eq!(ids, ["PLone", "PLtwo"]);
    }

    #[test]
    fn courses_read_as_a_shelf_of_courses() {
        let page = rich_grid_page(
            "Courses",
            vec![section(
                "This Month's Course Highlights",
                vec![show("LOCKUP_CONTENT_TYPE_COURSE", "PLphysics")],
                None,
            )],
        );
        let parsed = parse_explore_page(&page);
        assert_eq!(parsed.shelves.len(), 1);
        assert_eq!(parsed.shelves[0].playlists[0].id, "PLphysics");
    }

    #[test]
    fn loose_videos_read_as_one_shelf_under_the_page_title() {
        let page = json!({
            "header": { "pageHeaderRenderer": { "pageTitle": "Podcasts" } },
            "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
                { "tabRenderer": { "selected": true, "content": { "richGridRenderer": { "contents": [
                    video("aaaaaaaaaaa"), video("bbbbbbbbbbb")
                ] } } } }
            ] } }
        });
        let parsed = parse_explore_page(&page);
        assert_eq!(parsed.shelves.len(), 1);
        assert_eq!(parsed.shelves[0].title, "Podcasts");
        assert_eq!(parsed.shelves[0].videos.len(), 2);
    }

    #[test]
    fn shopping_reads_its_picks_and_shorts() {
        let short = json!({ "shortsLockupViewModel": {
            "onTap": { "innertubeCommand": { "reelWatchEndpoint": { "videoId": "sssssssssss" } } },
            "overlayMetadata": { "primaryText": { "content": "A Short" } }
        } });
        let page = json!({ "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
            { "tabRenderer": { "selected": true, "content": { "sectionListRenderer": { "contents": [
                { "itemSectionRenderer": { "contents": [{ "shelfRenderer": {
                    "title": { "runs": [{ "text": "Top picks" }] },
                    "content": { "verticalListRenderer": { "items": [
                        { "videoRenderer": { "videoId": "ppppppppppp", "title": { "runs": [{ "text": "P" }] } } }
                    ] } }
                } }] } },
                { "itemSectionRenderer": { "contents": [{ "reelShelfRenderer": {
                    "title": { "runs": [{ "text": "Shorts" }] }, "items": [short]
                } }] } }
            ] } } } }
        ] } } });
        let parsed = parse_explore_page(&page);
        assert_eq!(parsed.shelves.len(), 2);
        assert_eq!(parsed.shelves[0].title, "Top picks");
        assert_eq!(parsed.shelves[0].videos[0].id, "ppppppppppp");
        assert_eq!(parsed.shelves[1].shorts.len(), 1);
    }

    #[test]
    fn a_channel_shelf_keeps_its_shorts_beside_its_videos() {
        let short = json!({ "shortsLockupViewModel": {
            "onTap": { "innertubeCommand": { "reelWatchEndpoint": { "videoId": "sssssssssss" } } },
            "overlayMetadata": { "primaryText": { "content": "A Short" } }
        } });
        let page = json!({ "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
            { "tabRenderer": { "selected": true, "content": { "sectionListRenderer": { "contents": [
                { "itemSectionRenderer": { "contents": [{ "shelfRenderer": {
                    "title": { "runs": [{ "text": "Life Out Loud" }] },
                    "content": { "horizontalListRenderer": { "items": [
                        { "videoRenderer": { "videoId": "vvvvvvvvvvv", "title": { "runs": [{ "text": "V" }] } } },
                        short
                    ] } }
                } }] } },
                { "itemSectionRenderer": { "contents": [{ "shelfRenderer": {
                    "title": { "runs": [{ "text": "Originals Shorts" }] },
                    "content": { "horizontalListRenderer": { "items": [short] } }
                } }] } }
            ] } } } }
        ] } } });
        let parsed = parse_explore_page(&page);
        assert_eq!(parsed.shelves.len(), 2);
        assert_eq!(parsed.shelves[0].videos.len(), 1);
        assert_eq!(parsed.shelves[0].shorts[0].id, "sssssssssss");
        // A shelf of Shorts alone is still a shelf.
        assert_eq!(parsed.shelves[1].title, "Originals Shorts");
        assert!(parsed.shelves[1].videos.is_empty());
        assert_eq!(parsed.shelves[1].shorts.len(), 1);
    }

    #[test]
    fn a_country_without_the_page_gets_no_shelves() {
        // Where YouTube does not offer Podcasts, Shopping or Courses it answers 200 with no contents.
        let parsed = parse_explore_page(&json!({ "responseContext": {}, "trackingParams": "x" }));
        assert!(parsed.shelves.is_empty());
        assert!(parsed.tabs.is_empty());
        assert!(parsed.title.is_none());
    }

    #[test]
    fn regional_destinations_are_known() {
        assert_eq!(
            destination("podcasts"),
            Some(("FEpodcasts_destination", Some("qgcCCAE%3D")))
        );
        assert_eq!(
            destination("courses"),
            Some(("FEcourses_destination", None))
        );
        assert_eq!(
            destination("shopping").map(|(id, _)| id),
            Some("UCkYQyvc_i9hXEo4xic9Hh2g")
        );
        assert_eq!(
            destination("originals"),
            Some(("UCqVDpXKLmKeBU_yyt_QkItQ", None))
        );
        assert_eq!(destination("movies"), None);
    }

    #[test]
    fn a_section_list_grid_reads_as_a_shelf() {
        let page = json!({ "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
            { "tabRenderer": { "content": { "sectionListRenderer": { "contents": [
                { "itemSectionRenderer": { "contents": [{ "shelfRenderer": {
                    "title": { "runs": [{ "text": "Trending videos" }] },
                    "content": { "gridRenderer": { "items": [
                        { "gridVideoRenderer": { "videoId": "ccccccccccc", "title": { "runs": [{ "text": "C" }] } } }
                    ] } }
                } }] } }
            ] } } } }
        ] } } });
        let parsed = parse_explore_page(&page);
        assert_eq!(parsed.shelves[0].title, "Trending videos");
        assert_eq!(parsed.shelves[0].videos[0].id, "ccccccccccc");
    }

    #[test]
    fn a_see_all_grid_pages_on() {
        let first = json!({ "contents": { "twoColumnBrowseResultsRenderer": { "tabs": [
            { "tabRenderer": { "content": { "richGridRenderer": { "contents": [
                video("ddddddddddd"),
                { "continuationItemRenderer": { "continuationEndpoint": { "continuationCommand": { "token": "PAGE2" } } } }
            ] } } } }
        ] } } });
        let grid = parse_explore_grid(&first);
        assert_eq!(grid.videos.len(), 1);
        assert_eq!(grid.continuation.as_deref(), Some("PAGE2"));

        let next = json!({ "onResponseReceivedActions": [{ "appendContinuationItemsAction": {
            "continuationItems": [video("eeeeeeeeeee")]
        } }] });
        let grid = parse_explore_grid(&next);
        assert_eq!(grid.videos[0].id, "eeeeeeeeeee");
        assert_eq!(grid.continuation, None);
    }
}
