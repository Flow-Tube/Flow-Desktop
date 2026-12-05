//! Dean Edwards P.A.C.K.E.R., decoded as a string transform; the packed code never runs (G9).
//!
//! A hand scanner for the extension repo's locator regex
//! `}\s*(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])((?:\\.|(?!\5).)*)\5.split(\s*['"]|['"]\s*)`
//! (dot matches newlines), so a huge page can't hit a regex backtracking limit.

use std::sync::LazyLock;

use regex::Regex;

const DIGITS: &str = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/// Every packed blob in `text`, unpacked and joined with newlines; `""` when there is none.
pub fn unpack(text: &str) -> String {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(offset) = text.get(from..).and_then(|rest| rest.find('}')) {
        let start = from + offset;
        match blob_at(text, start) {
            Some(blob) => {
                out.push(decode(&blob));
                from = blob.end;
            }
            None => from = start + 1,
        }
    }
    out.join("\n")
}

struct Blob<'a> {
    payload: &'a str,
    radix: &'a str,
    words: &'a str,
    end: usize,
}

struct Cursor<'a> {
    text: &'a str,
    pos: usize,
}

impl<'a> Cursor<'a> {
    fn peek(&self) -> Option<char> {
        self.text.get(self.pos..)?.chars().next()
    }

    fn bump(&mut self) -> Option<char> {
        let c = self.peek()?;
        self.pos += c.len_utf8();
        Some(c)
    }

    fn eat(&mut self, wanted: char) -> Option<()> {
        (self.peek()? == wanted).then(|| {
            self.pos += wanted.len_utf8();
        })
    }

    fn eat_str(&mut self, wanted: &str) -> Option<()> {
        self.text.get(self.pos..)?.starts_with(wanted).then(|| {
            self.pos += wanted.len();
        })
    }

    fn spaces(&mut self) {
        while self
            .peek()
            .is_some_and(|c| c.is_whitespace() || c == '\u{feff}')
        {
            self.bump();
        }
    }

    fn quote(&mut self) -> Option<char> {
        let c = self.peek()?;
        matches!(c, '\'' | '"').then(|| {
            self.bump();
            c
        })
    }

    /// Body of a string opened with `quote`, up to (not including) its closing quote.
    fn quoted(&mut self, quote: char) -> Option<&'a str> {
        let start = self.pos;
        loop {
            match self.peek()? {
                '\\' => {
                    self.bump();
                    self.bump()?;
                }
                c if c == quote => {
                    let body = self.text.get(start..self.pos)?;
                    self.bump();
                    return Some(body);
                }
                _ => {
                    self.bump();
                }
            }
        }
    }

    fn digits(&mut self) -> Option<&'a str> {
        let start = self.pos;
        while self.peek().is_some_and(|c| c.is_ascii_digit()) {
            self.bump();
        }
        (self.pos > start)
            .then(|| self.text.get(start..self.pos))
            .flatten()
    }
}

fn blob_at(text: &str, start: usize) -> Option<Blob<'_>> {
    let mut c = Cursor { text, pos: start };
    c.eat('}')?;
    c.spaces();
    c.eat('(')?;
    c.spaces();
    let q = c.quote()?;
    let payload = c.quoted(q)?;
    c.spaces();
    c.eat(',')?;
    c.spaces();
    let radix = c.digits()?;
    c.spaces();
    c.eat(',')?;
    c.spaces();
    c.digits()?;
    c.spaces();
    c.eat(',')?;
    c.spaces();
    let q = c.quote()?;
    let words = c.quoted(q)?;
    c.eat_str(".split(")?;
    c.spaces();
    c.quote()?;
    c.eat('|')?;
    c.quote()?;
    c.spaces();
    c.eat(')')?;
    Some(Blob {
        payload,
        radix,
        words,
        end: c.pos,
    })
}

static UNESCAPE: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r#"\\(['"\\])"#).ok());
static WORD: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"[A-Za-z0-9_]+").ok());

fn decode(blob: &Blob<'_>) -> String {
    let (Some(unescape), Some(word)) = (UNESCAPE.as_ref(), WORD.as_ref()) else {
        return String::new();
    };
    let radix: u64 = blob.radix.parse().unwrap_or(0);
    let words: Vec<&str> = blob.words.split('|').collect();
    let payload = unescape.replace_all(blob.payload, "$1");
    word.replace_all(&payload, |caps: &regex::Captures<'_>| {
        let w = caps.get(0).map_or("", |m| m.as_str());
        from_base(w, radix)
            .and_then(|i| usize::try_from(i).ok())
            .and_then(|i| words.get(i))
            .filter(|replacement| !replacement.is_empty())
            .map_or_else(|| w.to_string(), |replacement| (*replacement).to_string())
    })
    .into_owned()
}

fn from_base(word: &str, radix: u64) -> Option<u64> {
    word.chars().try_fold(0u64, |n, ch| {
        let digit = DIGITS.find(ch)? as u64;
        (digit < radix).then_some(())?;
        n.checked_mul(radix)?.checked_add(digit)
    })
}

#[cfg(test)]
mod tests {
    use super::unpack;

    const PACKED: &str = r"<script>eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\b'+c.toString(a)+'\\b','g'),k[c]);return p}('0 1=\'2://3.4/5.6\';',7,7,'var|file|https|cdn|tld|master|m3u8'.split('|'),0,{}))</script>";

    #[test]
    fn unpacks_a_page_blob() {
        assert_eq!(unpack(PACKED), "var file='https://cdn.tld/master.m3u8';");
    }

    #[test]
    fn joins_every_blob_and_returns_empty_without_one() {
        let two = format!("{PACKED}<p>}}</p>{PACKED}");
        assert_eq!(
            unpack(&two),
            "var file='https://cdn.tld/master.m3u8';\nvar file='https://cdn.tld/master.m3u8';"
        );
        assert_eq!(unpack("<html>no packer here } ( 'x'</html>"), "");
    }

    #[test]
    fn keeps_words_outside_the_radix_or_with_empty_entries() {
        let text = "}('0 1 z _',2,2,'|b'.split('|'))";
        assert_eq!(unpack(text), "0 b z _");
    }
}
