//! Letterboxd's export ZIP: watched, diary, ratings, reviews and watchlist CSVs, plus one CSV per
//! list under `lists/`. Films only, and no TMDB or `IMDb` ids: rows carry name and year.

use super::csv::Table;
use super::{
    Entries, ImportRow, ImportSource, Parsed, RowKind, Watch, base_name, date_ms, merge_into,
    rating10, year_of,
};
use crate::errors::AppResult;

const FILM: [&str; 3] = ["Name", "Year", "Letterboxd URI"];

/// The same film across the export's files: diary rows link to the diary entry, not the film, so
/// the name and year are the key.
fn key(row: &ImportRow) -> String {
    format!(
        "{}|{}",
        super::super::catalog::normalized(&row.title),
        row.year.unwrap_or(0)
    )
}

pub fn recognises(entries: &Entries) -> bool {
    entries.0.iter().any(|(_, text)| {
        text.lines()
            .next()
            .is_some_and(|l| l.contains("Letterboxd URI"))
    }) || entries
        .0
        .iter()
        .any(|(_, text)| text.starts_with("Letterboxd list export"))
}

/// Letterboxd's 0.5 to 5 stars as 1 to 10.
fn stars(text: &str) -> Option<u8> {
    text.parse::<f64>().ok().and_then(|s| rating10(s * 2.0))
}

fn film(table: &Table, record: &[String]) -> Option<ImportRow> {
    let name = table.get(record, "Name");
    (!name.is_empty())
        .then(|| ImportRow::kind_of(RowKind::Movie, name, year_of(table.get(record, "Year"))))
}

pub fn read(entries: &Entries) -> AppResult<Parsed> {
    let mut rows: Vec<ImportRow> = Vec::new();
    let mut add = |row: ImportRow| merge_into(&mut rows, key, row);
    for (path, text) in &entries.0 {
        let name = base_name(path).to_ascii_lowercase();
        let in_lists = path.contains("lists/") || text.starts_with("Letterboxd list export");
        if in_lists {
            let list_name = list_name(path, text);
            let Some(table) = Table::find(text, &["Position", "Name", "Year"]) else {
                continue;
            };
            for record in &table.rows {
                if let Some(mut row) = film(&table, record) {
                    row.lists.push(list_name.clone());
                    add(row);
                }
            }
            continue;
        }
        let Some(table) = Table::find(text, &FILM) else {
            continue;
        };
        for record in &table.rows {
            let Some(mut row) = film(&table, record) else {
                continue;
            };
            match name.as_str() {
                "watched.csv" => row.watched = true,
                "watchlist.csv" => row.watchlist = true,
                "ratings.csv" => {
                    row.rating = stars(table.get(record, "Rating"));
                    row.watched = true;
                }
                "diary.csv" | "reviews.csv" => {
                    let rating = stars(table.get(record, "Rating"));
                    let review = table.get(record, "Review");
                    let watched_on = table.get(record, "Watched Date");
                    let at = date_ms(watched_on).or_else(|| date_ms(table.get(record, "Date")));
                    row.watches.push(Watch {
                        at,
                        rewatch: table.get(record, "Rewatch").eq_ignore_ascii_case("yes"),
                        rating,
                        note: (!review.is_empty()).then(|| review.to_string()),
                    });
                    row.rating = rating;
                }
                _ => continue,
            }
            add(row);
        }
    }
    // A review is also in the diary: the same day twice is one watch, keeping the review.
    for row in &mut rows {
        row.watches.sort_by_key(|w| (w.at, w.note.is_none()));
        row.watches
            .dedup_by(|later, kept| later.at == kept.at && later.at.is_some());
    }
    Ok(Parsed {
        source: ImportSource::Letterboxd,
        rows,
        notes: Vec::new(),
    })
}

/// A list's name: from its own header row when there is one, else the file name.
fn list_name(path: &str, text: &str) -> String {
    Table::find(text, &["Date", "Name", "URL"])
        .and_then(|table| table.rows.first().map(|r| table.get(r, "Name").to_string()))
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| base_name(path).trim_end_matches(".csv").replace('-', " "))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn export() -> Entries {
        Entries(vec![
            (
                "watched.csv".into(),
                "Date,Name,Year,Letterboxd URI\n2020-01-01,Heat,1995,https://boxd.it/a\n2020-01-02,Amélie,2001,https://boxd.it/b\n".into(),
            ),
            (
                "diary.csv".into(),
                "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2021-03-04,Heat,1995,https://boxd.it/x,4.5,,,2021-03-03\n2022-03-04,Heat,1995,https://boxd.it/y,5,Yes,,2022-03-04\n".into(),
            ),
            (
                "reviews.csv".into(),
                "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2022-03-04,Heat,1995,https://boxd.it/y,5,Yes,\"So good, again\",,2022-03-04\n".into(),
            ),
            (
                "ratings.csv".into(),
                "Date,Name,Year,Letterboxd URI,Rating\n2020-01-02,Amélie,2001,https://boxd.it/b,3.5\n".into(),
            ),
            (
                "watchlist.csv".into(),
                "Date,Name,Year,Letterboxd URI\n2024-01-01,Dune: Part Two,2024,https://boxd.it/c\n".into(),
            ),
            (
                "lists/sunday-films.csv".into(),
                "Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-01-01,Sunday films,,https://boxd.it/l,\n\nPosition,Name,Year,URL,Description\n1,Heat,1995,https://boxd.it/a,\n".into(),
            ),
        ])
    }

    #[test]
    fn every_file_folds_into_one_row_per_film() {
        assert!(recognises(&export()));
        let parsed = read(&export()).unwrap();
        assert_eq!(parsed.rows.len(), 3);
        let heat = parsed.rows.iter().find(|r| r.title == "Heat").unwrap();
        assert!(heat.watched);
        assert_eq!(heat.year, Some(1995));
        assert_eq!(heat.lists, ["Sunday films"]);
        assert_eq!(
            heat.watches.len(),
            2,
            "the review is the same watch as its diary line"
        );
        assert_eq!(heat.watches[0].rating, Some(9));
        assert!(heat.watches[1].rewatch);
        assert_eq!(heat.watches[1].note.as_deref(), Some("So good, again"));
        let amelie = parsed.rows.iter().find(|r| r.title == "Amélie").unwrap();
        assert_eq!(amelie.rating, Some(7));
        let dune = parsed.rows.iter().find(|r| r.year == Some(2024)).unwrap();
        assert!(dune.watchlist && !dune.watched);
    }
}
