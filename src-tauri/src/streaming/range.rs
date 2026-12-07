//! HTTP byte ranges, read the same way by the proxy and by downloads.

/// `bytes START-END/TOTAL` as (start, end inclusive, total), with no total for `*`.
pub fn parse_content_range(value: &str) -> Option<(u64, u64, Option<u64>)> {
    let value = value.strip_prefix("bytes ")?;
    let (range, total) = value.split_once('/')?;
    let (start, end) = range.split_once('-')?;
    Some((
        start.parse().ok()?,
        end.parse().ok()?,
        (total != "*").then(|| total.parse().ok()).flatten(),
    ))
}

#[cfg(test)]
mod tests {
    use super::parse_content_range;

    #[test]
    fn parses_and_validates_http_content_ranges() {
        assert_eq!(
            parse_content_range("bytes 1048576-2097151/8388608"),
            Some((1_048_576, 2_097_151, Some(8_388_608)))
        );
        assert_eq!(parse_content_range("bytes 0-99/*"), Some((0, 99, None)));
        assert_eq!(parse_content_range("garbage"), None);
    }
}
