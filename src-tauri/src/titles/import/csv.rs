//! A small RFC 4180 reader for export files: quoted fields, doubled quotes, line breaks inside
//! quotes, and CRLF or LF line ends.

use std::collections::HashMap;

/// Every record of `text`, blank lines dropped.
pub fn records(text: &str) -> Vec<Vec<String>> {
    let mut out = Vec::new();
    let mut record = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if quoted {
            match c {
                '"' if chars.peek() == Some(&'"') => {
                    chars.next();
                    field.push('"');
                }
                '"' => quoted = false,
                _ => field.push(c),
            }
            continue;
        }
        match c {
            '"' if field.is_empty() => quoted = true,
            ',' => record.push(std::mem::take(&mut field)),
            '\r' => {}
            '\n' => {
                record.push(std::mem::take(&mut field));
                if record.iter().any(|f| !f.is_empty()) {
                    out.push(std::mem::take(&mut record));
                } else {
                    record.clear();
                }
            }
            _ => field.push(c),
        }
    }
    record.push(field);
    if record.iter().any(|f| !f.is_empty()) {
        out.push(record);
    }
    out
}

/// A table: its header's columns by name (trimmed, case kept) and its rows.
pub struct Table {
    columns: HashMap<String, usize>,
    pub rows: Vec<Vec<String>>,
}

impl Table {
    /// The table starting at the first record that has every one of `required` columns.
    pub fn find(text: &str, required: &[&str]) -> Option<Self> {
        let all = records(text);
        let start = all.iter().position(|record| {
            required
                .iter()
                .all(|name| record.iter().any(|f| f.trim() == *name))
        })?;
        let columns = all[start]
            .iter()
            .enumerate()
            .map(|(i, name)| (name.trim().to_string(), i))
            .collect();
        Some(Self {
            columns,
            rows: all[start + 1..].to_vec(),
        })
    }

    pub fn has(&self, column: &str) -> bool {
        self.columns.contains_key(column)
    }

    /// A row's value in `column`, trimmed; empty when either is missing.
    pub fn get<'a>(&self, row: &'a [String], column: &str) -> &'a str {
        self.columns
            .get(column)
            .and_then(|i| row.get(*i))
            .map_or("", |v| v.trim())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_commas_and_line_breaks() {
        let text = "Name,Review\r\n\"Fargo, 1996\",\"Line one\nline \"\"two\"\"\"\r\n\r\nBrazil,ok";
        assert_eq!(
            records(text),
            vec![
                vec!["Name".to_string(), "Review".into()],
                vec!["Fargo, 1996".into(), "Line one\nline \"two\"".into()],
                vec!["Brazil".into(), "ok".into()],
            ]
        );
    }

    #[test]
    fn a_table_starts_at_its_header() {
        let text = "Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-01-01,Faves,,u,\n\nPosition,Name,Year,URL,Description\n1,Heat,1995,u,\n";
        let table = Table::find(text, &["Position", "Name", "Year"]).unwrap();
        assert_eq!(table.rows.len(), 1);
        assert_eq!(table.get(&table.rows[0], "Name"), "Heat");
        assert_eq!(table.get(&table.rows[0], "Missing"), "");
    }
}
