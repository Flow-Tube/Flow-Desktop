//! Which `AniList` entry (one cour) holds an episode of a `TheTVDB` season, from the bundled
//! Anime-IDs snapshot (G17). Anime sites list each cour as its own entry, numbered from 1.

use std::collections::HashMap;
use std::sync::LazyLock;

/// (season, episodes before this entry in that season, `AniList` id).
type Entries = Vec<(u32, u32, u64)>;

/// Per `TheTVDB` show.
static MAP: LazyLock<HashMap<u64, Entries>> = LazyLock::new(|| {
    let mut map: HashMap<u64, Entries> = HashMap::new();
    for line in include_str!("anime_map.tsv").lines() {
        if line.starts_with('#') {
            continue;
        }
        let mut fields = line.split('\t').map(str::parse::<u64>);
        if let (Some(Ok(tvdb)), Some(Ok(season)), Some(Ok(offset)), Some(Ok(anilist))) =
            (fields.next(), fields.next(), fields.next(), fields.next())
            && let (Ok(season), Ok(offset)) = (u32::try_from(season), u32::try_from(offset))
        {
            map.entry(tvdb).or_default().push((season, offset, anilist));
        }
    }
    map
});

/// The `TheTVDB` show an `AniList` entry belongs to, for matching a source's anime to TMDB.
pub fn tvdb_for_anilist(anilist: u64) -> Option<u64> {
    static BY_ANILIST: LazyLock<HashMap<u64, u64>> = LazyLock::new(|| {
        MAP.iter()
            .flat_map(|(tvdb, rows)| rows.iter().map(move |(_, _, anilist)| (*anilist, *tvdb)))
            .collect()
    });
    BY_ANILIST.get(&anilist).copied()
}

/// Where an `AniList` entry sits in `TheTVDB`: the show, the season and how many of that season's
/// episodes come before it. `None` for specials (season 0) and entries the snapshot doesn't hold.
pub fn anilist_position(anilist: u64) -> Option<(u64, u32, u32)> {
    MAP.iter().find_map(|(tvdb, rows)| {
        rows.iter()
            .find(|(season, _, id)| *id == anilist && *season > 0)
            .map(|(season, offset, _)| (*tvdb, *season, *offset))
    })
}

/// The `AniList` entry a show starts with (its first regular season's first cour), which stands
/// for the whole show on its page.
pub fn first_anilist(tvdb: u64) -> Option<u64> {
    MAP.get(&tvdb)?
        .iter()
        .filter(|(season, ..)| *season > 0)
        .min_by_key(|(season, offset, _)| (*season, *offset))
        .map(|(.., anilist)| *anilist)
}

/// The `AniList` entry and the episode's number inside it, or `None` when the snapshot doesn't
/// know the season or can't tell its entries apart (several specials starting at 0).
pub fn anilist_episode(tvdb: u64, season: u32, episode: u32) -> Option<(u64, u32)> {
    let rows = MAP.get(&tvdb)?;
    let offset = rows
        .iter()
        .filter(|(s, offset, _)| *s == season && *offset < episode)
        .map(|(_, offset, _)| *offset)
        .max()?;
    let mut matches = rows.iter().filter(|(s, o, _)| *s == season && *o == offset);
    let (_, _, anilist) = matches.next()?;
    matches
        .next()
        .is_none()
        .then_some((*anilist, episode - offset))
}

#[cfg(test)]
mod tests {
    use super::{anilist_episode, first_anilist, tvdb_for_anilist};

    #[test]
    fn episodes_land_in_their_cour() {
        // Attack on Titan: TVDB season 3 is two AniList entries, the second starting after 12.
        assert_eq!(anilist_episode(267_440, 3, 5), Some((99_147, 5)));
        assert_eq!(anilist_episode(267_440, 3, 13), Some((104_578, 1)));
        assert_eq!(super::anilist_position(104_578), Some((267_440, 3, 12)));
        assert_eq!(anilist_episode(267_440, 4, 30), Some((146_984, 2)));
        // Several specials all start at 0, so none can be picked.
        assert_eq!(anilist_episode(267_440, 0, 1), None);
        assert_eq!(anilist_episode(1, 1, 1), None);
        assert_eq!(tvdb_for_anilist(104_578), Some(267_440));
        assert_eq!(tvdb_for_anilist(999_999_999), None);
        // Season 1's entry stands for the show, never a special.
        assert_eq!(first_anilist(267_440), Some(16_498));
        assert_eq!(first_anilist(1), None);
    }
}
