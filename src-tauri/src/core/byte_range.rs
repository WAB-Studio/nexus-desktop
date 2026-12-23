//! The part of a sound its player asks for, so it can go to any point of it (RF-28, RF-35).

/// The bytes a `Range` header asks of `size`, the end not included; all of them without one, `None` when there are none
/// such. `bytes=a-b` or `bytes=a-`; a suffix range (`bytes=-n`) isn't asked for by the webview's player.
pub fn asked(range: Option<&str>, size: u64) -> Option<(u64, u64)> {
    let Some(range) = range else {
        return (size > 0).then_some((0, size));
    };
    let (first, last) = range.strip_prefix("bytes=")?.split_once('-')?;
    let start = first.trim().parse().ok()?;
    let end = last
        .trim()
        .parse()
        .map_or(size, |last: u64| last.saturating_add(1));
    // `bytes=100-50`: an end before the start would underflow the reads (an abort in release).
    let end = end.min(size);
    (start < end).then_some((start, end))
}
