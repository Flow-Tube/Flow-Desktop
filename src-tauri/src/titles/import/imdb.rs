//! `IMDb`'s CSV exports: ratings, the watchlist and other lists. Every row has the title's own
//! `tt…` id, which TMDB finds directly, episodes included.

use super::csv::Table;
use super::{Entries, ImportRow, ImportSource, Parsed, RowKind, base_name, date_ms, year_of};
use crate::errors::AppResult;

pub fn recognises(entries: &Entries) -> bool {
    entries.0.iter().any(|(_, text)| {
        Table::find(text, &["Const", "Title"]).is_some_and(|t| t.has("Title Type") || t.has("URL"))
    })
}

/// `IMDb`'s title types, old spellings (`tvSeries`) and new (`TV Series`).
fn kind_of(title_type: &str) -> RowKind {
    let compact: String = title_type
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect();
    match compact.as_str() {
        "tvseries" | "tvminiseries" | "series" | "miniseries" => RowKind::Show,
        "tvepisode" | "episode" => RowKind::Episode,
        _ => RowKind::Movie,
    }
}

fn is_imdb_id(text: &str) -> bool {
    text.len() >= 9
        && text.len() <= 12
        && text.starts_with("tt")
        && text[2..].bytes().all(|b| b.is_ascii_digit())
}

pub fn read(entries: &Entries) -> AppResult<Parsed> {
    let mut rows: Vec<ImportRow> = Vec::new();
    for (path, text) in &entries.0 {
        let Some(table) = Table::find(text, &["Const", "Title"]) else {
            continue;
        };
        let file = base_name(path)
            .trim_end_matches(".csv")
            .trim_end_matches(".CSV")
            .to_string();
        // A ratings file has no positions; the watchlist and other lists do.
        let is_list = table.has("Position");
        let is_watchlist = is_list && file.to_ascii_lowercase().contains("watchlist");
        for record in &table.rows {
            let id = table.get(record, "Const");
            if !is_imdb_id(id) {
                continue;
            }
            let kind = kind_of(table.get(record, "Title Type"));
            let mut row = ImportRow::kind_of(
                kind,
                table.get(record, "Title"),
                year_of(table.get(record, "Year")),
            );
            row.ids.imdb = Some(id.to_string());
            let rating = table.get(record, "Your Rating").parse::<f64>().ok();
            row.rating = rating.and_then(super::rating10);
            if row.rating.is_some() {
                // Rating a title says it was seen, on the day it was rated.
                row.watched = true;
                row.finished_at = date_ms(table.get(record, "Date Rated"));
            }
            if is_watchlist {
                row.watchlist = true;
            } else if is_list {
                row.lists.push(file.clone());
            }
            if let Some(found) = rows.iter_mut().find(|r| r.ids.imdb == row.ids.imdb) {
                found.rating = found.rating.or(row.rating);
                found.watched |= row.watched;
                found.watchlist |= row.watchlist;
                found.finished_at = found.finished_at.or(row.finished_at);
                found.lists.extend(row.lists);
            } else {
                rows.push(row);
            }
        }
    }
    Ok(Parsed {
        source: ImportSource::Imdb,
        rows,
        notes: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ratings_watchlist_and_lists() {
        let entries = Entries(vec![
            (
                "ratings.csv".into(),
                "Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\n\
                 tt0133093,9,2023-02-01,The Matrix,The Matrix,https://www.imdb.com/title/tt0133093,Movie,8.7,136,1999,Action,2000000,1999-03-31,Wachowski\n\
                 tt0959621,10,2023-02-02,Pilot,Pilot,https://www.imdb.com/title/tt0959621,TV Episode,8.2,58,2008,Drama,40000,2008-01-20,\n\
                 tt0903747,8,2023-02-03,Breaking Bad,Breaking Bad,https://www.imdb.com/title/tt0903747,tvSeries,9.5,49,2008,Drama,2000000,2008-01-20,\n".into(),
            ),
            (
                "WATCHLIST.csv".into(),
                "Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated\n\
                 1,tt1160419,2023-01-01,2023-01-01,,Dune,Dune,https://www.imdb.com/title/tt1160419,Movie,8,155,2021,Sci-Fi,800000,2021-10-22,Villeneuve,,\n".into(),
            ),
            (
                "Favourites.csv".into(),
                "Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated\n\
                 1,tt0133093,2023-01-01,2023-01-01,,The Matrix,The Matrix,https://www.imdb.com/title/tt0133093,Movie,8.7,136,1999,Action,2000000,1999-03-31,Wachowski,9,2023-02-01\n".into(),
            ),
        ]);
        assert!(recognises(&entries));
        let parsed = read(&entries).unwrap();
        assert_eq!(parsed.rows.len(), 4);
        let matrix = &parsed.rows[0];
        assert_eq!(matrix.kind, Some(RowKind::Movie));
        assert_eq!(matrix.rating, Some(9));
        assert!(matrix.watched);
        assert_eq!(matrix.lists, ["Favourites"]);
        assert_eq!(parsed.rows[1].kind, Some(RowKind::Episode));
        assert_eq!(parsed.rows[2].kind, Some(RowKind::Show));
        let dune = &parsed.rows[3];
        assert!(dune.watchlist && !dune.watched && dune.rating.is_none());
    }
}
