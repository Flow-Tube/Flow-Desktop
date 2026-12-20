//! The media one SABR session holds, and what it should ask for next. No I/O: the engine feeds it
//! what arrives and the proxy reads byte ranges out of it, as if each format were a file.

use std::collections::BTreeMap;
use std::sync::Arc;

use super::SabrFormat;
use super::index::{self, Segment};
use super::messages::{BufferedRange, FormatId, TimeRange};

/// How far past the last segment the player took the session fetches.
const READ_AHEAD_MS: i64 = 20_000;
/// The same limit in bytes, which a 4K video reaches first.
const READ_AHEAD_BYTES: u64 = 48 * 1024 * 1024;
/// Segments kept behind the last one taken, for a player that asks twice.
const KEEP_BEHIND: usize = 1;
/// What one answer carries for sure past its player time (16-20 s were measured).
const ANSWER_MS: i64 = 12_000;
/// A read further than this from the running answer is a jump. Anything nearer is the next
/// segments of the same stretch, which an answer left to finish brings or leads up to.
const JUMP_MS: i64 = 30_000;
/// A request names a moment inside the segment it wants: its exact start, cut to whole
/// milliseconds, can fall in the one before.
const INSIDE_SEGMENT_MS: i64 = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Audio,
    Video,
}

/// A piece of a format: its head (init data and index), or the segment at a place in the index.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Part {
    Head,
    Segment(usize),
}

struct FormatMedia {
    format: SabrFormat,
    head: Option<Arc<Vec<u8>>>,
    index: Vec<Segment>,
    held: BTreeMap<usize, Arc<Vec<u8>>>,
    /// The server has described this format in the running session, so it sends no head again.
    announced: bool,
}

impl FormatMedia {
    fn kind(&self) -> Kind {
        if self.format.is_audio {
            Kind::Audio
        } else {
            Kind::Video
        }
    }

    fn part(&self, part: Part) -> Option<&Arc<Vec<u8>>> {
        match part {
            Part::Head => self.head.as_ref(),
            Part::Segment(at) => self.held.get(&at),
        }
    }

    fn first_missing(&self, from: usize) -> usize {
        (from..self.index.len())
            .find(|at| !self.held.contains_key(at))
            .unwrap_or(self.index.len())
    }
}

/// A read the player is waiting on.
#[derive(Debug, Clone, Copy)]
struct Demand {
    id: u64,
    format: usize,
    part: Part,
}

/// One track of a request: the format, and the first moment it is missing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Want {
    pub format: usize,
    pub from_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Plan {
    pub player_time_ms: i64,
    pub audio: Option<Want>,
    pub video: Option<Want>,
}

impl Plan {
    fn want(&self, kind: Kind) -> Option<Want> {
        match kind {
            Kind::Audio => self.audio,
            Kind::Video => self.video,
        }
    }
}

pub struct MediaStore {
    formats: Vec<FormatMedia>,
    demands: Vec<Demand>,
    next_demand: u64,
    /// The last segment the player took of each track, audio then video.
    cursors: [Option<(usize, usize)>; 2],
    /// What the running answer already sent of each track.
    received: [Option<(usize, usize)>; 2],
}

const fn slot(kind: Kind) -> usize {
    match kind {
        Kind::Audio => 0,
        Kind::Video => 1,
    }
}

impl MediaStore {
    #[must_use]
    pub fn new(formats: &[SabrFormat]) -> Self {
        Self {
            formats: formats
                .iter()
                .map(|format| FormatMedia {
                    format: format.clone(),
                    head: None,
                    index: Vec::new(),
                    held: BTreeMap::new(),
                    announced: false,
                })
                .collect(),
            demands: Vec::new(),
            next_demand: 0,
            cursors: [None; 2],
            received: [None; 2],
        }
    }

    #[must_use]
    pub fn format(&self, at: usize) -> Option<&SabrFormat> {
        self.formats.get(at).map(|media| &media.format)
    }

    // --- the player's side ----------------------------------------------------

    /// The part of `format` that holds byte `offset`. Until the head is in, that is the head:
    /// its index is what places the rest.
    #[must_use]
    pub fn part_at(&self, format: usize, offset: u64) -> Option<Part> {
        let media = self.formats.get(format)?;
        if offset < media.format.head_len || media.head.is_none() {
            return Some(Part::Head);
        }
        let at = media.index.partition_point(|segment| segment.end <= offset);
        (at < media.index.len()).then_some(Part::Segment(at))
    }

    /// The bytes of `part` from `offset` on, as the part and how much of it to skip.
    pub fn take(
        &mut self,
        format: usize,
        part: Part,
        offset: u64,
    ) -> Option<(Arc<Vec<u8>>, usize)> {
        let media = self.formats.get(format)?;
        let bytes = media.part(part)?.clone();
        let start = match part {
            Part::Head => 0,
            Part::Segment(at) => media.index.get(at)?.start,
        };
        let skip = usize::try_from(offset.checked_sub(start)?).ok()?;
        if skip >= bytes.len() {
            return None;
        }
        if let Part::Segment(at) = part {
            self.cursors[slot(media.kind())] = Some((format, at));
            self.evict();
        }
        Some((bytes, skip))
    }

    pub fn demand(&mut self, format: usize, part: Part) -> u64 {
        self.next_demand += 1;
        self.demands.push(Demand {
            id: self.next_demand,
            format,
            part,
        });
        self.next_demand
    }

    /// Points a waiting read at another part of its format, keeping its turn.
    pub fn redirect(&mut self, id: u64, part: Part) {
        if let Some(demand) = self.demands.iter_mut().find(|demand| demand.id == id) {
            demand.part = part;
        }
    }

    pub fn withdraw(&mut self, id: u64) {
        self.demands.retain(|demand| demand.id != id);
    }

    // --- the server's side ----------------------------------------------------

    /// The format a server message is about. Dubs of one language set share an itag and differ
    /// only in `xtags`.
    #[must_use]
    pub fn find(&self, id: &FormatId) -> Option<usize> {
        let xtags = |tags: &Option<String>| tags.clone().unwrap_or_default();
        self.formats.iter().position(|media| {
            media.format.itag == id.itag
                && xtags(&media.format.xtags) == xtags(&id.xtags)
                && (id.last_modified == 0 || media.format.last_modified == id.last_modified)
        })
    }

    pub fn announce(&mut self, format: usize) {
        if let Some(media) = self.formats.get_mut(format) {
            media.announced = true;
        }
    }

    /// A new session describes its formats, and sends their heads, again.
    pub fn forget_announcements(&mut self) {
        for media in &mut self.formats {
            media.announced = false;
        }
    }

    /// Whether `formats` still has the files the player is reading.
    #[must_use]
    pub fn carries_over(&self, formats: &[SabrFormat]) -> bool {
        self.cursors
            .iter()
            .flatten()
            .map(|(format, _)| *format)
            .chain(self.demands.iter().map(|demand| demand.format))
            .all(|format| {
                let playing = &self.formats[format].format;
                formats.iter().any(|candidate| candidate.same_file(playing))
            })
    }

    /// The segment of `format` that starts at byte `start`.
    #[must_use]
    pub fn segment_at(&self, format: usize, start: u64) -> Option<usize> {
        self.formats
            .get(format)?
            .index
            .binary_search_by_key(&start, |segment| segment.start)
            .ok()
    }

    /// Keeps a part that arrived whole. False when its bytes aren't what the format promised.
    pub fn store(&mut self, format: usize, part: Part, bytes: Vec<u8>) -> bool {
        let Some(media) = self.formats.get_mut(format) else {
            return false;
        };
        match part {
            Part::Head => {
                if bytes.len() as u64 != media.format.head_len {
                    return false;
                }
                let duration = i64::try_from(media.format.approx_duration_ms).unwrap_or(0);
                let Some(index) = index::parse(&bytes, media.format.content_length, duration)
                else {
                    return false;
                };
                media.index = index;
                media.head = Some(Arc::new(bytes));
            }
            Part::Segment(at) => {
                let expected = media
                    .index
                    .get(at)
                    .map(|segment| segment.end - segment.start);
                if expected != Some(bytes.len() as u64) {
                    return false;
                }
                media.held.insert(at, Arc::new(bytes));
                self.received[slot(media.kind())] = Some((format, at));
            }
        }
        true
    }

    /// Forgets what the player has passed and what it no longer plays.
    fn evict(&mut self) {
        let in_use = |format: usize| {
            self.cursors
                .iter()
                .flatten()
                .any(|(used, _)| *used == format)
                || self
                    .received
                    .iter()
                    .flatten()
                    .any(|(used, _)| *used == format)
                || self.demands.iter().any(|demand| demand.format == format)
        };
        let keep: Vec<bool> = (0..self.formats.len()).map(in_use).collect();
        for (at, media) in self.formats.iter_mut().enumerate() {
            if !keep[at] {
                media.held.clear();
                continue;
            }
            let Some((_, cursor)) =
                self.cursors[slot(media.kind())].filter(|(used, _)| *used == at)
            else {
                continue;
            };
            let horizon = media.index[cursor].end_ms + 3 * READ_AHEAD_MS;
            let first = cursor.saturating_sub(KEEP_BEHIND);
            let index = &media.index;
            media
                .held
                .retain(|segment, _| *segment >= first && index[*segment].start_ms <= horizon);
        }
    }

    // --- what to ask for ------------------------------------------------------

    /// The oldest read of a track that is still waiting.
    fn waiting(&self, kind: Kind) -> Option<Demand> {
        self.demands
            .iter()
            .find(|demand| {
                let media = &self.formats[demand.format];
                media.kind() == kind && media.part(demand.part).is_none()
            })
            .copied()
    }

    /// Where the player is in a track: the end of the last segment it took, or of the other
    /// track's while this one has none.
    fn position_ms(&self, kind: Kind) -> i64 {
        let end = |cursor: Option<(usize, usize)>| {
            cursor.and_then(|(format, at)| Some(self.formats[format].index.get(at)?.end_ms))
        };
        end(self.cursors[slot(kind)])
            .or_else(|| end(self.cursors[1 - slot(kind)]))
            .unwrap_or(0)
    }

    /// What a track needs, and whether the player is waiting on it.
    fn need(&self, kind: Kind) -> Option<(Want, bool)> {
        if let Some(demand) = self.waiting(kind) {
            let from_ms = match demand.part {
                Part::Head => self.position_ms(kind),
                Part::Segment(at) => self.formats[demand.format].index[at].start_ms,
            };
            let format = demand.format;
            return Some((Want { format, from_ms }, true));
        }
        let (format, at) = self.cursors[slot(kind)]?;
        let media = &self.formats[format];
        let missing = media.first_missing(at + 1);
        let next = media.index.get(missing)?;
        let ahead_bytes = next.start - media.index[at].end;
        let ahead_ms = next.start_ms - media.index[at].end_ms;
        (ahead_ms < READ_AHEAD_MS && ahead_bytes < READ_AHEAD_BYTES).then_some((
            Want {
                format,
                from_ms: next.start_ms,
            },
            false,
        ))
    }

    /// The next request, or `None` while the player has all it needs. Both tracks share one
    /// player time, so tracks too far apart for one answer are asked for in turn.
    #[must_use]
    pub fn plan(&self) -> Option<Plan> {
        let audio = self.need(Kind::Audio);
        let video = self.need(Kind::Video);
        let (audio, video) = match (audio, video) {
            (Some((a, a_waits)), Some((v, v_waits)))
                if (a.from_ms - v.from_ms).abs() > ANSWER_MS =>
            {
                let audio_first = if a_waits == v_waits {
                    a.from_ms < v.from_ms
                } else {
                    a_waits
                };
                if audio_first {
                    (Some(a), None)
                } else {
                    (None, Some(v))
                }
            }
            (a, v) => (a.map(|need| need.0), v.map(|need| need.0)),
        };
        let from_ms = [audio, video]
            .iter()
            .flatten()
            .map(|want| want.from_ms)
            .min()?;
        Some(Plan {
            player_time_ms: from_ms + INSIDE_SEGMENT_MS,
            audio,
            video,
        })
    }

    pub fn request_started(&mut self) {
        self.received = [None; 2];
    }

    /// Whether the player now waits on something the running answer to `plan` won't bring.
    #[must_use]
    pub fn outruns(&self, plan: &Plan) -> bool {
        let waiting: Vec<Demand> = [Kind::Audio, Kind::Video]
            .into_iter()
            .filter_map(|kind| self.waiting(kind))
            .collect();
        let covered = |demand: &Demand| {
            let media = &self.formats[demand.format];
            let Some(want) = plan.want(media.kind()) else {
                return false;
            };
            if want.format != demand.format {
                return false;
            }
            let Part::Segment(at) = demand.part else {
                return true;
            };
            let passed = self.received[slot(media.kind())]
                .is_some_and(|(format, sent)| format == demand.format && sent >= at);
            let start_ms = media.index[at].start_ms;
            !passed && start_ms >= want.from_ms && start_ms <= plan.player_time_ms + JUMP_MS
        };
        // A track the answer leaves out waits its turn while the other one is being served.
        let mine = |demand: &&Demand| plan.want(self.formats[demand.format].kind()).is_some();
        if waiting.iter().any(|demand| mine(&demand)) {
            waiting.iter().filter(mine).any(|demand| !covered(demand))
        } else {
            !waiting.is_empty()
        }
    }

    // --- how a request describes it -------------------------------------------

    #[must_use]
    pub fn format_id(&self, format: usize) -> FormatId {
        let format = &self.formats[format].format;
        FormatId::new(format.itag, format.last_modified, format.xtags.clone())
    }

    /// Whether the server may leave the head out: it described the format, and the head is here.
    #[must_use]
    pub fn is_open(&self, format: usize) -> bool {
        let media = &self.formats[format];
        media.announced && media.head.is_some()
    }

    /// The audio format a request names: the one wanted, the last one played or the default.
    #[must_use]
    pub fn audio_format(&self, plan: &Plan) -> Option<usize> {
        plan.audio
            .map(|want| want.format)
            .or(self.cursors[slot(Kind::Audio)].map(|(format, _)| format))
            .or_else(|| {
                let audio = |media: &&FormatMedia| media.format.is_audio;
                self.formats
                    .iter()
                    .position(|media| media.format.is_audio && media.format.audio_is_default)
                    .or_else(|| self.formats.iter().position(|media| audio(&media)))
            })
    }

    /// The media held right before `want`, which the server then doesn't send again.
    #[must_use]
    pub fn buffered_before(&self, want: Want) -> Option<BufferedRange> {
        let media = &self.formats[want.format];
        let next = media
            .index
            .partition_point(|segment| segment.start_ms < want.from_ms);
        let held = (0..next)
            .rev()
            .take_while(|at| media.held.contains_key(at))
            .count();
        let (first, last) = (next - held, next.checked_sub(1)?);
        if held == 0 {
            return None;
        }
        let start_ms = media.index[first].start_ms;
        Some(range(
            self.format_id(want.format),
            start_ms,
            media.index[last].end_ms - start_ms,
            i32::try_from(first + 1).ok()?,
            i32::try_from(last + 1).ok()?,
        ))
    }

    /// Claims all of a track, which keeps it out of the answer.
    #[must_use]
    pub fn all_of(&self, format: usize) -> BufferedRange {
        range(self.format_id(format), 0, i64::from(i32::MAX), 0, i32::MAX)
    }

    #[cfg(test)]
    fn held(&self, format: usize) -> Vec<usize> {
        self.formats[format].held.keys().copied().collect()
    }
}

fn range(
    format_id: FormatId,
    start_ms: i64,
    duration_ms: i64,
    first: i32,
    last: i32,
) -> BufferedRange {
    BufferedRange {
        format_id,
        start_time_ms: start_ms,
        duration_ms,
        start_segment_index: first,
        end_segment_index: last,
        time_range: Some(TimeRange {
            start_ticks: start_ms,
            duration_ticks: duration_ms,
            timescale: 1000,
        }),
    }
}

#[cfg(test)]
pub mod tests {
    use super::super::index::tests::mp4_head;
    use super::*;

    const SEGMENTS: usize = 40;
    const SEGMENT_BYTES: usize = 100;
    const SEGMENT_MS: i64 = 5000;

    pub fn head() -> Vec<u8> {
        mp4_head(&[(100, 5000); SEGMENTS])
    }

    fn format(itag: i32, is_audio: bool, xtags: Option<&str>) -> SabrFormat {
        let head_len = head().len() as u64;
        SabrFormat {
            itag,
            last_modified: 7,
            xtags: xtags.map(ToOwned::to_owned),
            is_audio,
            audio_is_default: is_audio && xtags.is_none(),
            approx_duration_ms: 200_000,
            head_len,
            content_length: head_len + (SEGMENTS * SEGMENT_BYTES) as u64,
            ..SabrFormat::default()
        }
    }

    pub const VIDEO: usize = 0;
    pub const VIDEO_HIGH: usize = 1;
    pub const AUDIO: usize = 2;
    pub const DUB: usize = 3;

    pub fn formats() -> Vec<SabrFormat> {
        vec![
            format(135, false, None),
            format(137, false, None),
            format(140, true, None),
            format(140, true, Some("dub")),
        ]
    }

    pub fn offset(segment: usize) -> u64 {
        (head().len() + segment * SEGMENT_BYTES) as u64
    }

    fn opened() -> MediaStore {
        let mut store = MediaStore::new(&formats());
        for at in 0..4 {
            store.announce(at);
            assert!(store.store(at, Part::Head, head()));
        }
        store
    }

    fn fill(store: &mut MediaStore, format: usize, segments: std::ops::Range<usize>) {
        for at in segments {
            assert!(store.store(format, Part::Segment(at), vec![0; SEGMENT_BYTES]));
        }
    }

    fn play(store: &mut MediaStore, format: usize, segment: usize) {
        fill(store, format, segment..segment + 1);
        let taken = store.take(format, Part::Segment(segment), offset(segment));
        assert!(taken.is_some());
    }

    fn want(format: usize, segment: i64) -> Want {
        Want {
            format,
            from_ms: segment * SEGMENT_MS,
        }
    }

    #[test]
    fn nothing_is_asked_for_until_the_player_reads() {
        assert_eq!(MediaStore::new(&formats()).plan(), None);
    }

    #[test]
    fn a_byte_offset_names_the_head_until_the_index_is_known() {
        let mut store = MediaStore::new(&formats());
        assert_eq!(store.part_at(VIDEO, offset(3)), Some(Part::Head));
        assert!(store.store(VIDEO, Part::Head, head()));
        assert_eq!(store.part_at(VIDEO, 0), Some(Part::Head));
        assert_eq!(store.part_at(VIDEO, offset(0)), Some(Part::Segment(0)));
        assert_eq!(store.part_at(VIDEO, offset(3) + 99), Some(Part::Segment(3)));
        assert_eq!(store.part_at(VIDEO, offset(SEGMENTS)), None);
        assert_eq!(store.part_at(99, 0), None);
    }

    #[test]
    fn the_first_request_opens_both_tracks_at_the_start() {
        let mut store = MediaStore::new(&formats());
        store.demand(VIDEO, Part::Head);
        store.demand(AUDIO, Part::Head);
        assert_eq!(
            store.plan(),
            Some(Plan {
                player_time_ms: INSIDE_SEGMENT_MS,
                audio: Some(want(AUDIO, 0)),
                video: Some(want(VIDEO, 0)),
            })
        );
    }

    #[test]
    fn a_video_seek_moves_the_request() {
        let mut store = opened();
        play(&mut store, VIDEO, 0);
        play(&mut store, AUDIO, 0);
        let before = store.plan().unwrap();
        store.demand(VIDEO, Part::Segment(30));
        store.demand(AUDIO, Part::Segment(30));
        assert!(store.outruns(&before));
        let plan = store.plan().unwrap();
        assert_eq!(plan.video, Some(want(VIDEO, 30)));
        assert_eq!(plan.audio, Some(want(AUDIO, 30)));
        assert_eq!(plan.player_time_ms, 150_000 + INSIDE_SEGMENT_MS);
        assert!(!store.outruns(&plan));
    }

    #[test]
    fn a_segment_that_was_dropped_is_asked_for_again() {
        let mut store = opened();
        fill(&mut store, VIDEO, 0..8);
        for at in 0..8 {
            store
                .take(VIDEO, Part::Segment(at), offset(at))
                .expect("held");
        }
        assert_eq!(store.held(VIDEO), [6, 7]);
        store.demand(VIDEO, Part::Segment(2));
        assert_eq!(store.plan().unwrap().video, Some(want(VIDEO, 2)));
    }

    #[test]
    fn reads_ahead_to_the_limit_and_then_rests() {
        let mut store = opened();
        play(&mut store, VIDEO, 0);
        play(&mut store, AUDIO, 0);
        assert_eq!(store.plan().unwrap().video, Some(want(VIDEO, 1)));
        fill(&mut store, VIDEO, 1..5);
        fill(&mut store, AUDIO, 1..3);
        let plan = store.plan().unwrap();
        assert_eq!(plan.video, None, "20 s ahead is enough");
        assert_eq!(plan.audio, Some(want(AUDIO, 3)));
        fill(&mut store, AUDIO, 3..5);
        assert_eq!(store.plan(), None);
    }

    #[test]
    fn rests_at_the_end_of_the_video() {
        let mut store = opened();
        play(&mut store, VIDEO, SEGMENTS - 1);
        play(&mut store, AUDIO, SEGMENTS - 1);
        assert_eq!(store.plan(), None);
    }

    #[test]
    fn a_quality_change_asks_for_the_new_head_where_the_player_is() {
        let mut store = MediaStore::new(&formats());
        for at in [VIDEO, AUDIO] {
            store.announce(at);
            assert!(store.store(at, Part::Head, head()));
        }
        play(&mut store, VIDEO, 9);
        play(&mut store, AUDIO, 9);
        let before = store.plan().unwrap();
        store.demand(VIDEO_HIGH, Part::Head);
        assert!(store.outruns(&before));
        let plan = store.plan().unwrap();
        assert_eq!(plan.video, Some(want(VIDEO_HIGH, 10)));
        assert!(!store.is_open(VIDEO_HIGH));
    }

    #[test]
    fn the_old_quality_is_dropped_once_the_new_one_plays() {
        let mut store = opened();
        play(&mut store, VIDEO, 9);
        fill(&mut store, VIDEO, 10..13);
        store.request_started();
        play(&mut store, VIDEO_HIGH, 10);
        assert!(store.held(VIDEO).is_empty());
        assert_eq!(store.held(VIDEO_HIGH), [10]);
    }

    #[test]
    fn tracks_far_apart_take_turns_with_the_waiting_one_first() {
        let mut store = opened();
        play(&mut store, AUDIO, 2);
        store.demand(VIDEO, Part::Segment(30));
        let plan = store.plan().unwrap();
        assert_eq!((plan.audio, plan.video), (None, Some(want(VIDEO, 30))));
        store.demand(AUDIO, Part::Segment(5));
        let plan = store.plan().unwrap();
        assert_eq!((plan.audio, plan.video), (Some(want(AUDIO, 5)), None));
        assert!(!store.outruns(&plan), "the video waits its turn");
    }

    #[test]
    fn an_answer_that_passed_a_segment_by_is_cut_short() {
        let mut store = opened();
        store.demand(VIDEO, Part::Segment(4));
        let plan = store.plan().unwrap();
        store.request_started();
        assert!(!store.outruns(&plan));
        fill(&mut store, VIDEO, 5..6);
        assert!(store.outruns(&plan));
    }

    #[test]
    fn the_next_segments_of_a_stretch_do_not_cut_an_answer_short() {
        let mut store = opened();
        store.demand(VIDEO, Part::Segment(0));
        let plan = store.plan().unwrap();
        fill(&mut store, VIDEO, 0..4);
        store.demand(VIDEO, Part::Segment(4));
        assert!(!store.outruns(&plan));
    }

    #[test]
    fn an_abandoned_read_is_forgotten() {
        let mut store = opened();
        let id = store.demand(VIDEO, Part::Segment(30));
        assert!(store.plan().is_some());
        store.withdraw(id);
        assert_eq!(store.plan(), None);
    }

    #[test]
    fn dubs_that_share_an_itag_are_told_apart() {
        let store = opened();
        let id = |xtags: Option<&str>| FormatId::new(140, 7, xtags.map(ToOwned::to_owned));
        assert_eq!(store.find(&id(None)), Some(AUDIO));
        assert_eq!(store.find(&id(Some(""))), Some(AUDIO));
        assert_eq!(store.find(&id(Some("dub"))), Some(DUB));
        assert_eq!(store.find(&id(Some("other"))), None);
    }

    #[test]
    fn bytes_that_do_not_match_the_index_are_refused() {
        let mut store = MediaStore::new(&formats());
        assert!(!store.store(VIDEO, Part::Head, vec![0; 10]));
        assert!(!store.store(VIDEO, Part::Segment(0), vec![0; SEGMENT_BYTES]));
        assert!(store.store(VIDEO, Part::Head, head()));
        assert!(!store.store(VIDEO, Part::Segment(0), vec![0; 99]));
        assert_eq!(store.segment_at(VIDEO, offset(2)), Some(2));
        assert_eq!(store.segment_at(VIDEO, offset(2) + 1), None);
    }

    #[test]
    fn held_media_is_reported_up_to_what_is_wanted() {
        let mut store = opened();
        fill(&mut store, VIDEO, 2..5);
        let range = store.buffered_before(want(VIDEO, 5)).unwrap();
        assert_eq!((range.start_time_ms, range.duration_ms), (10_000, 15_000));
        assert_eq!((range.start_segment_index, range.end_segment_index), (3, 5));
        assert!(store.buffered_before(want(VIDEO, 2)).is_none());
        assert!(store.buffered_before(want(VIDEO, 0)).is_none());
    }
}
