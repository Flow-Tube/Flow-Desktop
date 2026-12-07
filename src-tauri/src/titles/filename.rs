//! Reading a movie or an episode out of a video file's name and folders. Pure: no disk and no
//! network. Only the cleaned name and year it returns are ever sent to TMDB (Q10).

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Part {
    /// No episode marker: a movie.
    Whole,
    Episode {
        season: u32,
        episode: u32,
    },
    /// Numbered across the whole show, as anime releases are ("[Group] Show - 27").
    Absolute(u32),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedName {
    pub title: String,
    pub year: Option<u16>,
    pub part: Part,
    /// The show's or movie's folder name, cleaned, when it differs from `title`: the second name
    /// tried.
    pub folder_title: Option<String>,
}

/// Tags that end a title: nothing after the first of them is part of the name.
const TAGS: &[&str] = &[
    "2160p",
    "1440p",
    "1080p",
    "1080i",
    "720p",
    "576p",
    "480p",
    "4k",
    "uhd",
    "hdr",
    "hdr10",
    "dv",
    "bluray",
    "blu-ray",
    "bdrip",
    "brrip",
    "bdremux",
    "remux",
    "web",
    "web-dl",
    "webdl",
    "webrip",
    "hdtv",
    "hdrip",
    "dvdrip",
    "dvd",
    "x264",
    "x265",
    "h264",
    "h265",
    "h.264",
    "h.265",
    "hevc",
    "avc",
    "av1",
    "aac",
    "ac3",
    "eac3",
    "dts",
    "ddp5",
    "dd5",
    "10bit",
    "8bit",
    "proper",
    "repack",
    "extended",
    "unrated",
    "remastered",
    "imax",
    "multi",
    "dubbed",
    "subbed",
    "internal",
    "limited",
    "complete",
];

/// Folders that hold the files without naming the title.
const SKIPPED_FOLDERS: &[&str] = &[
    "specials",
    "extras",
    "featurettes",
    "bonus",
    "movies",
    "films",
    "shows",
    "tv",
    "tv shows",
    "series",
    "anime",
    "videos",
    "downloads",
    "media",
];

/// Names ending in these are never a movie or an episode ("Arrival-sample", "Movie.Trailer").
const UNWANTED: &[&str] = &["sample", "trailer"];

fn number(text: &str, max_digits: usize) -> Option<u32> {
    (!text.is_empty() && text.len() <= max_digits && text.bytes().all(|b| b.is_ascii_digit()))
        .then(|| text.parse().ok())
        .flatten()
}

fn year(text: &str) -> Option<u16> {
    let text = text.trim_matches(|c| c == '(' || c == ')');
    number(text, 4)
        .filter(|y| text.len() == 4 && (1900..=2099).contains(y))
        .and_then(|y| u16::try_from(y).ok())
}

/// `S01E02`, `s1e2`, `S01E02E03` (the first), `1x02`.
fn season_episode(token: &str) -> Option<(u32, u32)> {
    let lower = token.to_ascii_lowercase();
    if let Some(rest) = lower.strip_prefix('s')
        && let Some((season, episode)) = rest.split_once('e')
    {
        let episode: String = episode.chars().take_while(char::is_ascii_digit).collect();
        return Some((number(season, 2)?, number(&episode, 3)?));
    }
    let (season, episode) = lower.split_once('x')?;
    Some((number(season, 2)?, number(episode, 3)?))
}

/// `E12`, `EP12`, `12v2` after a dash.
fn bare_episode(token: &str) -> Option<u32> {
    let lower = token.to_ascii_lowercase();
    let digits = lower
        .strip_prefix("ep")
        .or_else(|| lower.strip_prefix('e'))?;
    number(digits, 4)
}

fn absolute(token: &str) -> Option<u32> {
    let lower = token.to_ascii_lowercase();
    let digits = lower
        .split_once('v')
        .map_or(lower.as_str(), |(n, version)| {
            if number(version, 1).is_some() { n } else { "" }
        });
    number(digits, 4).filter(|n| year(digits).is_none() || *n < 1900)
}

fn is_tag(token: &str) -> bool {
    let lower = token.to_ascii_lowercase();
    TAGS.contains(&lower.as_str())
        || lower.starts_with("ddp")
        || lower.starts_with("dts-")
        || lower.ends_with("ch") && lower.len() <= 4 && lower[..lower.len() - 2].contains('.')
}

/// The name with bracketed groups taken out and dots and underscores read as spaces.
fn tokens(name: &str) -> (Vec<String>, bool) {
    let mut cleaned = String::new();
    let mut depth = 0u32;
    let mut grouped = false;
    for c in name.chars() {
        match c {
            '[' | '{' => {
                depth += 1;
                grouped |= cleaned.trim().is_empty();
            }
            ']' | '}' => depth = depth.saturating_sub(1),
            _ if depth > 0 => {}
            '.' | '_' | '(' | ')' => cleaned.push(' '),
            _ => cleaned.push(c),
        }
    }
    let words = cleaned.split_whitespace().map(str::to_string).collect();
    (words, grouped)
}

fn joined(words: &[String]) -> String {
    let title = words.join(" ");
    title
        .trim_matches(|c: char| c == '-' || c == ',' || c == ':' || c.is_whitespace())
        .to_string()
}

/// "Season 2", "Season 02", "S02", "Staffel 2".
fn folder_season(folder: &str) -> Option<u32> {
    let lower = folder.trim().to_ascii_lowercase();
    let rest = lower
        .strip_prefix("season")
        .or_else(|| lower.strip_prefix("staffel"))
        .or_else(|| lower.strip_prefix("saison"))
        .or_else(|| lower.strip_prefix("temporada"))
        .or_else(|| lower.strip_prefix('s'))?;
    number(rest.trim(), 2)
}

/// The title and year a folder names, or `None` for a season or a generic folder.
fn folder_name(folder: &str) -> Option<(String, Option<u16>)> {
    if folder_season(folder).is_some()
        || SKIPPED_FOLDERS.contains(&folder.trim().to_ascii_lowercase().as_str())
    {
        return None;
    }
    let (words, _) = tokens(folder);
    let mut end = words.len();
    let mut found_year = None;
    for (i, word) in words.iter().enumerate() {
        if i > 0
            && let Some(y) = year(word)
        {
            found_year = Some(y);
            end = i;
            break;
        }
        if is_tag(word) || season_episode(word).is_some() {
            end = i;
            break;
        }
    }
    let title = joined(&words[..end]);
    (!title.is_empty()).then_some((title, found_year))
}

/// Where the title ends and what follows it.
struct Marker {
    at: usize,
    part: Option<Part>,
    year: Option<u16>,
}

/// An episode marker at `i`; a year before it ends the title there instead ("Doctor Who 2005 S01E01").
fn at_episode(i: usize, part: Part, year_at: Option<(usize, u16)>) -> Marker {
    Marker {
        at: year_at.map_or(i, |(at, _)| at),
        part: Some(part),
        year: year_at.map(|(_, y)| y),
    }
}

fn marker(words: &[String], grouped: bool) -> Marker {
    let mut year_at = None;
    for (i, word) in words.iter().enumerate() {
        if let Some((season, episode)) = season_episode(word) {
            return at_episode(i, Part::Episode { season, episode }, year_at);
        }
        let lower = word.to_ascii_lowercase();
        // "Season 1 Episode 2", or "S01 E02" split by a space.
        let next = words.get(i + 1).map(|w| w.to_ascii_lowercase());
        if lower == "season"
            && let (Some(s), Some("episode"), Some(e)) = (
                next.as_deref().and_then(|n| number(n, 2)),
                words.get(i + 2).map(|w| w.to_ascii_lowercase()).as_deref(),
                words.get(i + 3).and_then(|w| number(w, 3)),
            )
        {
            return at_episode(
                i,
                Part::Episode {
                    season: s,
                    episode: e,
                },
                year_at,
            );
        }
        if let (Some(season), Some(episode)) = (
            lower.strip_prefix('s').and_then(|s| number(s, 2)),
            next.as_deref().and_then(bare_episode),
        ) {
            return at_episode(i, Part::Episode { season, episode }, year_at);
        }
        if i > 0
            && (lower == "episode" || lower == "ep")
            && let Some(n) = next.as_deref().and_then(|n| number(n, 4))
        {
            return at_episode(i, Part::Absolute(n), year_at);
        }
        if i > 0
            && let Some(n) = bare_episode(word)
        {
            return at_episode(i, Part::Absolute(n), year_at);
        }
        if i > 0
            && word == "-"
            && let Some(n) = next.as_deref().and_then(absolute)
        {
            return at_episode(i, Part::Absolute(n), year_at);
        }
        // An anime release often ends in the bare number: "[Group] Show 12".
        if grouped
            && i > 0
            && i + 1 == words.len()
            && let Some(n) = absolute(word)
        {
            return at_episode(i, Part::Absolute(n), year_at);
        }
        if i > 0
            && year_at.is_none()
            && let Some(y) = year(word)
        {
            year_at = Some((i, y));
        }
        if is_tag(word) {
            let (at, year) = year_at.map_or((i, None), |(at, y)| (at, Some(y)));
            return Marker {
                at,
                part: None,
                year,
            };
        }
    }
    // Past a year: "2001 A Space Odyssey 1968" keeps the first token and stops at the last year.
    let last_year = words
        .iter()
        .enumerate()
        .skip(1)
        .filter_map(|(i, w)| year(w).map(|y| (i, y)))
        .next_back();
    match last_year {
        Some((at, y)) => Marker {
            at,
            part: None,
            year: Some(y),
        },
        None => Marker {
            at: words.len(),
            part: None,
            year: None,
        },
    }
}

/// Reads a file name (without its extension) and the folders above it, nearest first.
pub fn parse(stem: &str, folders: &[&str]) -> Option<ParsedName> {
    let lower = stem.to_ascii_lowercase();
    if UNWANTED.iter().any(|w| lower.ends_with(w))
        || lower.contains("behind the scenes")
        || lower.contains("featurette")
        || folders.iter().take(2).any(|f| {
            ["extras", "featurettes", "samples", "trailers"]
                .contains(&f.trim().to_ascii_lowercase().as_str())
        })
    {
        return None;
    }
    let (words, grouped) = tokens(stem);
    let found = marker(&words, grouped);
    let season_folder = folders.iter().find_map(|f| folder_season(f));
    let named_folder = folders.iter().take(3).find_map(|f| folder_name(f));
    let mut title = joined(&words[..found.at.min(words.len())]);
    let mut year = found.year;
    let mut part = found.part.unwrap_or(Part::Whole);
    // "Season 2/Episode 05.mkv", "Show/S01/05.mkv": the folder has the name.
    if let (Part::Absolute(episode), Some(season)) = (part, season_folder) {
        part = Part::Episode { season, episode };
    }
    if part == Part::Whole
        && season_folder.is_some()
        && let Some(n) = words.first().and_then(|w| number(w, 3))
    {
        part = Part::Episode {
            season: season_folder.unwrap_or(1),
            episode: n,
        };
        title.clear();
    }
    let mut folder_title = None;
    if let Some((name, folder_year)) = named_folder {
        if title.is_empty() || title.chars().all(|c| c.is_ascii_digit()) {
            title = name;
            year = year.or(folder_year);
        } else if super::catalog::normalized(&name) != super::catalog::normalized(&title) {
            folder_title = Some(name);
            if part != Part::Whole {
                year = year.or(folder_year);
            }
        } else {
            year = year.or(folder_year);
        }
    }
    (!title.is_empty()).then_some(ParsedName {
        title,
        year,
        part,
        folder_title,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(path: &str) -> Option<(String, Option<u16>, Part)> {
        let mut parts: Vec<&str> = path.split('/').collect();
        let file = parts.pop().unwrap();
        let stem = file.rsplit_once('.').map_or(file, |(s, _)| s);
        parts.reverse();
        parse(stem, &parts).map(|p| (p.title, p.year, p.part))
    }

    fn movie(title: &str, year: Option<u16>) -> (String, Option<u16>, Part) {
        (title.into(), year, Part::Whole)
    }

    fn episode(
        title: &str,
        year: Option<u16>,
        season: u32,
        episode: u32,
    ) -> (String, Option<u16>, Part) {
        (title.into(), year, Part::Episode { season, episode })
    }

    #[test]
    fn movie_names() {
        let cases = [
            ("Movies/Arrival (2016).mkv", movie("Arrival", Some(2016))),
            (
                "Arrival.2016.1080p.BluRay.x264-GROUP.mkv",
                movie("Arrival", Some(2016)),
            ),
            (
                "The.Matrix.1999.REMASTERED.2160p.UHD.mkv",
                movie("The Matrix", Some(1999)),
            ),
            (
                "2001.A.Space.Odyssey.1968.1080p.mkv",
                movie("2001 A Space Odyssey", Some(1968)),
            ),
            (
                "Blade Runner 2049 (2017) [1080p].mp4",
                movie("Blade Runner 2049", Some(2017)),
            ),
            ("arrival.mkv", movie("arrival", None)),
            (
                "Dune Part Two 2024 WEB-DL 2160p.mkv",
                movie("Dune Part Two", Some(2024)),
            ),
            ("Amélie (2001)/Amélie.mkv", movie("Amélie", Some(2001))),
            (
                "Movies/Heat (1995)/heat.1995.1080p.mkv",
                movie("heat", Some(1995)),
            ),
            ("1917.2019.1080p.mkv", movie("1917", Some(2019))),
            (
                "Spider-Man.Into.the.Spider-Verse.2018.mkv",
                movie("Spider-Man Into the Spider-Verse", Some(2018)),
            ),
            (
                "Mad_Max_Fury_Road_2015_x265.mkv",
                movie("Mad Max Fury Road", Some(2015)),
            ),
        ];
        for (path, want) in cases {
            assert_eq!(read(path), Some(want), "{path}");
        }
    }

    #[test]
    fn episode_names() {
        let cases = [
            (
                "Breaking.Bad.S01E02.720p.mkv",
                episode("Breaking Bad", None, 1, 2),
            ),
            (
                "Shows/Breaking Bad/Season 01/S01E02.mkv",
                episode("Breaking Bad", None, 1, 2),
            ),
            (
                "Shows/Breaking Bad (2008)/Season 1/Breaking Bad - S01E03 - ...And the Bag's in the River.mkv",
                episode("Breaking Bad", Some(2008), 1, 3),
            ),
            (
                "the.office.us.s02e01.mkv",
                episode("the office us", None, 2, 1),
            ),
            (
                "Doctor.Who.2005.S01E01.Rose.mkv",
                episode("Doctor Who", Some(2005), 1, 1),
            ),
            ("Seinfeld 3x05.avi", episode("Seinfeld", None, 3, 5)),
            (
                "Show Name - Season 2 Episode 4.mp4",
                episode("Show Name", None, 2, 4),
            ),
            ("Fargo S03 E07.mkv", episode("Fargo", None, 3, 7)),
            (
                "Shows/Severance/S02/05.mkv",
                episode("Severance", None, 2, 5),
            ),
            ("Lost.S01E01E02.mkv", episode("Lost", None, 1, 1)),
            (
                "Shows/The Bear/Season 3/The.Bear.E04.mkv",
                episode("The Bear", None, 3, 4),
            ),
        ];
        for (path, want) in cases {
            assert_eq!(read(path), Some(want), "{path}");
        }
    }

    #[test]
    fn anime_names() {
        let absolute = |title: &str, n| (String::from(title), None, Part::Absolute(n));
        let cases = [
            (
                "[SubsPlease] Frieren - 12 (1080p) [ABCDEF12].mkv",
                absolute("Frieren", 12),
            ),
            (
                "[Erai-raws] One Piece - 1100 [1080p][Multiple Subtitle].mkv",
                absolute("One Piece", 1100),
            ),
            (
                "[Group] Mushishi - 03v2 [BD 1080p].mkv",
                absolute("Mushishi", 3),
            ),
            (
                "[Group] Cowboy Bebop 05 [DVD].mkv",
                absolute("Cowboy Bebop", 5),
            ),
            (
                "Attack on Titan Episode 25.mp4",
                absolute("Attack on Titan", 25),
            ),
            ("Anime/Frieren/Frieren EP07.mkv", absolute("Frieren", 7)),
            (
                "[Group] Show Title - 07 [720p].mkv",
                absolute("Show Title", 7),
            ),
        ];
        for (path, want) in cases {
            assert_eq!(read(path), Some(want), "{path}");
        }
    }

    #[test]
    fn extras_and_empty_names_are_skipped() {
        assert_eq!(read("Arrival (2016)/Arrival-sample.mkv"), None);
        assert_eq!(
            read("Trailer.Park.Boys.S01E01.mkv"),
            Some(episode("Trailer Park Boys", None, 1, 1))
        );
        assert_eq!(read("Heat (1995)/Extras/Making of.mkv"), None);
        assert_eq!(read("Movie.Trailer.mkv"), None);
        assert_eq!(read("[Group].mkv"), None);
    }

    #[test]
    fn the_folder_is_kept_as_a_second_name() {
        let parsed = parse("arrival.1080p", &["Arrival (2016)"]).unwrap();
        assert_eq!(parsed.title, "arrival");
        assert_eq!(parsed.folder_title, None);
        assert_eq!(parsed.year, Some(2016));
        let parsed = parse("tdk.2008.1080p", &["The Dark Knight (2008)"]).unwrap();
        assert_eq!(parsed.title, "tdk");
        assert_eq!(parsed.folder_title.as_deref(), Some("The Dark Knight"));
    }
}
