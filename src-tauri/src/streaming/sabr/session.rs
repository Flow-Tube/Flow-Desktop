//! One SABR session: what the server told it to send back, and the media it has received. Builds
//! requests and applies the parts of an answer, without any I/O.

use std::collections::{HashMap, HashSet};

use tracing::debug;

use super::media::{MediaStore, Part, Plan};
use super::messages::{
    ClientAbrState, ClientInfo, FormatId, FormatInitializationMetadata, MediaHeader,
    NextRequestPolicy, SabrContext, SabrContextSendingPolicy, SabrContextUpdate,
    SabrError as ServerError, SabrRedirect, StreamProtectionStatus, StreamerContext,
    VideoPlaybackAbrRequest,
};
use super::pb::PbReader;
use super::ump::{self, UmpPart};
use super::{ClientProfile, SabrError, SabrResult, SabrSessionDescriptor, decode_b64_loose};

const MAX_REDIRECTS: u32 = 8;

/// A request ready to post.
pub struct Request {
    pub url: String,
    pub body: Vec<u8>,
    pub user_agent: String,
    pub origin: &'static str,
    pub visitor_data: Option<String>,
}

/// A part on its way in, between its `MEDIA_HEADER` and its `MEDIA_END`.
struct Incoming {
    format: usize,
    part: Part,
    bytes: Vec<u8>,
}

/// What one player response opens the session with, and what the server then added to it. A new
/// response replaces all of it.
struct Link {
    url: String,
    redirects: u32,
    request_number: u32,
    playback_cookie: Option<Vec<u8>>,
    backoff_ms: u64,
    contexts: HashMap<i32, Vec<u8>>,
    contexts_to_send: HashSet<i32>,
    ustreamer_config: Vec<u8>,
    po_token: Option<Vec<u8>>,
    visitor_data: Option<String>,
    client: ClientProfile,
}

impl Link {
    fn new(descriptor: &SabrSessionDescriptor) -> Self {
        Self {
            url: descriptor.server_abr_streaming_url.clone(),
            redirects: 0,
            request_number: 0,
            playback_cookie: None,
            backoff_ms: 0,
            contexts: HashMap::new(),
            contexts_to_send: HashSet::new(),
            ustreamer_config: descriptor.ustreamer_config.clone(),
            po_token: descriptor.po_token.as_deref().and_then(decode_b64_loose),
            visitor_data: descriptor.visitor_data.clone(),
            client: descriptor.client_profile.clone(),
        }
    }
}

pub struct SabrSession {
    video_id: String,
    link: Link,
    incoming: HashMap<u32, Incoming>,
    pub media: MediaStore,
}

impl SabrSession {
    #[must_use]
    pub fn new(descriptor: &SabrSessionDescriptor) -> Self {
        Self {
            video_id: descriptor.video_id.clone(),
            link: Link::new(descriptor),
            incoming: HashMap::new(),
            media: MediaStore::new(&descriptor.formats),
        }
    }

    /// Goes on with a new player response, keeping the media and the player's place. False when
    /// that response no longer has the files being played.
    pub fn renew(&mut self, descriptor: &SabrSessionDescriptor) -> bool {
        if !self.media.carries_over(&descriptor.formats) {
            return false;
        }
        self.link = Link::new(descriptor);
        self.incoming.clear();
        self.media.forget_announcements();
        true
    }

    /// The wait the server asked for before the next request, handed out once.
    pub fn take_backoff_ms(&mut self) -> u64 {
        std::mem::take(&mut self.link.backoff_ms)
    }

    pub fn start_request(&mut self, plan: &Plan) -> Request {
        self.incoming.clear();
        self.media.request_started();
        let number = self.link.request_number;
        self.link.request_number += 1;
        let link = &self.link;
        let separator = if link.url.contains('?') { '&' } else { '?' };
        Request {
            url: format!("{}{separator}rn={number}", link.url),
            body: self.build_request(plan).encode(),
            user_agent: link.client.user_agent.clone(),
            origin: link.client.origin,
            visitor_data: link
                .visitor_data
                .clone()
                .filter(|visitor| !visitor.is_empty()),
        }
    }

    fn build_request(&self, plan: &Plan) -> VideoPlaybackAbrRequest {
        let media = &self.media;
        let link = &self.link;
        let client = &link.client;
        let audio = media.audio_format(plan);
        let video = plan.video.map(|want| want.format);

        let mut buffered_ranges = Vec::new();
        match plan.audio {
            Some(want) => buffered_ranges.extend(media.buffered_before(want)),
            // The server has no video-only mode, so the audio is reported as all here.
            None => buffered_ranges.extend(
                audio
                    .filter(|format| media.is_open(*format))
                    .map(|format| media.all_of(format)),
            ),
        }
        buffered_ranges.extend(plan.video.and_then(|want| media.buffered_before(want)));

        let mut client_abr_state = ClientAbrState {
            player_time_ms: plan.player_time_ms,
            enabled_track_types_bitfield: video.is_none().then_some(1),
            ..ClientAbrState::default()
        };
        if let Some(format) = video.and_then(|format| media.format(format)) {
            client_abr_state.client_viewport_width = i32::try_from(format.width).unwrap_or(0);
            client_abr_state.client_viewport_height = i32::try_from(format.height).unwrap_or(0);
        }

        let ids = |format: Option<usize>| -> Vec<FormatId> {
            format.map(|at| media.format_id(at)).into_iter().collect()
        };
        VideoPlaybackAbrRequest {
            client_abr_state,
            selected_format_ids: [video, audio]
                .into_iter()
                .flatten()
                .filter(|format| media.is_open(*format))
                .map(|format| media.format_id(format))
                .collect(),
            buffered_ranges,
            player_time_ms: plan.player_time_ms,
            video_playback_ustreamer_config: link.ustreamer_config.clone(),
            preferred_audio_format_ids: ids(audio),
            preferred_video_format_ids: ids(video),
            streamer_context: StreamerContext {
                client_info: ClientInfo {
                    device_make: client.device_make.clone(),
                    device_model: client.device_model.clone(),
                    client_name: client.client_name_id,
                    client_version: client.client_version.clone(),
                    os_name: client.os_name.clone(),
                    os_version: client.os_version.clone(),
                },
                po_token: link.po_token.clone(),
                playback_cookie: link.playback_cookie.clone(),
                sabr_contexts: link
                    .contexts
                    .iter()
                    .filter(|(kind, _)| link.contexts_to_send.contains(*kind))
                    .map(|(kind, value)| SabrContext {
                        r#type: *kind,
                        value: value.clone(),
                    })
                    .collect(),
                unsent_sabr_contexts: Vec::new(),
            },
        }
    }

    /// Applies one part of an answer. True when it completed a piece of media.
    ///
    /// # Errors
    /// When the server ends the session: an error, a demand for attestation or a reload, or more
    /// redirects than a session has any use for.
    pub fn apply(&mut self, part: &UmpPart) -> SabrResult<bool> {
        let data = &part.data;
        match part.part_type {
            ump::MEDIA_HEADER => self.open_part(&MediaHeader::decode(data)),
            ump::MEDIA => {
                if let Some((id, consumed)) = ump::read_varint(data)
                    && let Some(incoming) = self.incoming.get_mut(&id)
                {
                    incoming.bytes.extend_from_slice(&data[consumed..]);
                }
            }
            ump::MEDIA_END => {
                if let Some((id, _)) = ump::read_varint(data)
                    && let Some(incoming) = self.incoming.remove(&id)
                {
                    return self.finish_part(incoming);
                }
            }
            ump::FORMAT_INITIALIZATION_METADATA => {
                let id = FormatInitializationMetadata::decode(data).format_id;
                if let Some(format) = id.and_then(|id| self.media.find(&id)) {
                    self.media.announce(format);
                }
            }
            ump::NEXT_REQUEST_POLICY => {
                let policy = NextRequestPolicy::decode(data);
                self.link.backoff_ms = u64::try_from(policy.backoff_time_ms).unwrap_or(0);
                if let Some(cookie) = policy.playback_cookie.filter(|cookie| !cookie.is_empty()) {
                    self.link.playback_cookie = Some(cookie);
                }
            }
            ump::SABR_REDIRECT => {
                if let Some(url) = SabrRedirect::decode(data).url.filter(|url| !url.is_empty()) {
                    self.link.redirects += 1;
                    if self.link.redirects > MAX_REDIRECTS {
                        return Err(SabrError::RedirectLoop);
                    }
                    self.link.url = url;
                }
            }
            ump::SABR_ERROR => {
                let error = ServerError::decode(data);
                return Err(SabrError::ServerError {
                    kind: error.r#type.unwrap_or_else(|| "unknown".into()),
                    code: error.code,
                });
            }
            ump::SABR_CONTEXT_UPDATE => self.update_context(SabrContextUpdate::decode(data)),
            ump::SABR_CONTEXT_SENDING_POLICY => {
                self.apply_sending_policy(&SabrContextSendingPolicy::decode(data));
            }
            ump::STREAM_PROTECTION_STATUS => {
                if StreamProtectionStatus::decode(data).status
                    == StreamProtectionStatus::ATTESTATION_REQUIRED
                {
                    return Err(SabrError::AttestationRequired);
                }
            }
            ump::RELOAD_PLAYER_RESPONSE => {
                // The next player request sends the token back to keep this session's state.
                if let Some(token) = reload_token(data) {
                    crate::api::innertube::core::playback_session::store_reload_token(
                        &self.video_id,
                        token,
                    );
                }
                return Err(SabrError::ReloadRequired);
            }
            other => debug!(part = ump::part_name(other), "sabr_ump_part_unhandled"),
        }
        Ok(false)
    }

    fn open_part(&mut self, header: &MediaHeader) {
        let id = header
            .format_id
            .clone()
            .unwrap_or_else(|| FormatId::new(header.itag, header.lmt, None));
        let Some(format) = self.media.find(&id) else {
            return;
        };
        let part = if header.is_init_seg {
            Some(Part::Head)
        } else {
            u64::try_from(header.start_range)
                .ok()
                .and_then(|start| self.media.segment_at(format, start))
                .map(Part::Segment)
        };
        if let Some(part) = part {
            self.incoming.insert(
                header.header_id,
                Incoming {
                    format,
                    part,
                    bytes: Vec::with_capacity(usize::try_from(header.content_length).unwrap_or(0)),
                },
            );
        }
    }

    fn finish_part(&mut self, incoming: Incoming) -> SabrResult<bool> {
        let Incoming {
            format,
            part,
            bytes,
        } = incoming;
        let length = bytes.len();
        let stored = self.media.store(format, part, bytes);
        debug!(format, ?part, length, stored, "sabr_part_received");
        // Nothing of a format can be placed without its index, so asking again won't help.
        if !stored && part == Part::Head {
            return Err(SabrError::UmpDecode("unreadable format index".into()));
        }
        Ok(stored)
    }

    fn update_context(&mut self, update: SabrContextUpdate) {
        const KEEP_EXISTING: i32 = 2;
        let kind = update.r#type;
        if let Some(value) = update.value
            && !(update.write_policy == KEEP_EXISTING && self.link.contexts.contains_key(&kind))
        {
            self.link.contexts.insert(kind, value);
        }
        if update.send_by_default {
            self.link.contexts_to_send.insert(kind);
        }
    }

    fn apply_sending_policy(&mut self, policy: &SabrContextSendingPolicy) {
        self.link.contexts_to_send.extend(&policy.start_policy);
        for kind in policy.stop_policy.iter().chain(&policy.discard_policy) {
            self.link.contexts_to_send.remove(kind);
        }
        for kind in &policy.discard_policy {
            self.link.contexts.remove(kind);
        }
    }
}

/// The token in `ReloadPlayerResponse { 1: ReloadPlaybackParams { 1: token } }`.
fn reload_token(data: &[u8]) -> Option<String> {
    let mut reader = PbReader::new(data);
    while let Some(field) = reader.next_field() {
        if field.number == 1 && field.wire_type == 2 {
            let mut params = PbReader::new(field.bytes);
            while let Some(param) = params.next_field() {
                if param.number == 1 {
                    return param.as_str().map(ToOwned::to_owned);
                }
            }
        }
    }
    None
}

#[cfg(test)]
pub mod tests {
    use super::super::media::tests::{AUDIO, DUB, VIDEO, formats, head, offset};
    use super::super::pb::PbWriter;
    use super::*;

    pub fn descriptor() -> SabrSessionDescriptor {
        SabrSessionDescriptor {
            video_id: "video".into(),
            server_abr_streaming_url: "https://rr1.googlevideo.com/videoplayback?expire=9999999999"
                .into(),
            visitor_data: None,
            po_token: Some("CQk=".into()),
            ustreamer_config: vec![1, 2, 3],
            client_profile: ClientProfile::web(),
            formats: formats(),
            variants: Vec::new(),
            audio_tracks: Vec::new(),
        }
    }

    fn part(part_type: u32, data: Vec<u8>) -> UmpPart {
        UmpPart { part_type, data }
    }

    fn header(session: &SabrSession, format: usize, segment: Option<usize>) -> UmpPart {
        let mut writer = PbWriter::new();
        writer.write_int32(1, 3);
        if let Some(segment) = segment {
            writer.write_int64(6, i64::try_from(offset(segment)).unwrap());
        } else {
            writer.write_bool(8, true);
        }
        writer.write_message(13, &session.media.format_id(format).encode());
        part(ump::MEDIA_HEADER, writer.into_bytes())
    }

    fn send(session: &mut SabrSession, format: usize, segment: Option<usize>, bytes: &[u8]) {
        let opening = header(session, format, segment);
        session.apply(&opening).unwrap();
        for chunk in bytes.chunks(60) {
            let body = [&[3], chunk].concat();
            session.apply(&part(ump::MEDIA, body)).unwrap();
        }
        assert!(session.apply(&part(ump::MEDIA_END, vec![3])).unwrap());
    }

    fn announce(session: &mut SabrSession, format: usize) {
        let mut writer = PbWriter::new();
        writer.write_message(2, &session.media.format_id(format).encode());
        let data = writer.into_bytes();
        session
            .apply(&part(ump::FORMAT_INITIALIZATION_METADATA, data))
            .unwrap();
    }

    fn open(session: &mut SabrSession, format: usize) {
        announce(session, format);
        send(session, format, None, &head());
    }

    #[test]
    fn the_opening_request_names_both_formats_and_claims_nothing() {
        let mut session = SabrSession::new(&descriptor());
        session.media.demand(VIDEO, Part::Head);
        session.media.demand(AUDIO, Part::Head);
        let request = session.build_request(&session.media.plan().unwrap());
        assert_eq!(
            request.preferred_video_format_ids,
            [session.media.format_id(VIDEO)]
        );
        assert_eq!(
            request.preferred_audio_format_ids,
            [session.media.format_id(AUDIO)]
        );
        assert!(request.selected_format_ids.is_empty());
        assert!(request.buffered_ranges.is_empty());
        assert_eq!(request.client_abr_state.enabled_track_types_bitfield, None);
        assert_eq!(request.streamer_context.po_token, Some(vec![9, 9]));
    }

    #[test]
    fn media_is_read_back_as_byte_ranges() {
        let mut session = SabrSession::new(&descriptor());
        open(&mut session, VIDEO);
        send(&mut session, VIDEO, Some(4), &[7; 100]);
        let (bytes, skip) = session
            .media
            .take(VIDEO, Part::Segment(4), offset(4) + 30)
            .unwrap();
        assert_eq!((bytes.len(), skip), (100, 30));
    }

    #[test]
    fn one_track_at_a_time_silences_the_other() {
        let mut session = SabrSession::new(&descriptor());
        open(&mut session, VIDEO);
        open(&mut session, AUDIO);
        session.media.demand(VIDEO, Part::Segment(2));
        let request = session.build_request(&session.media.plan().unwrap());
        assert_eq!(request.client_abr_state.enabled_track_types_bitfield, None);
        assert_eq!(request.selected_format_ids.len(), 2);
        assert_eq!(request.buffered_ranges.len(), 1);
        assert_eq!(
            request.buffered_ranges[0].format_id,
            session.media.format_id(AUDIO)
        );
        assert_eq!(request.buffered_ranges[0].end_segment_index, i32::MAX);

        let mut session = SabrSession::new(&descriptor());
        open(&mut session, DUB);
        session.media.demand(DUB, Part::Segment(2));
        let request = session.build_request(&session.media.plan().unwrap());
        assert_eq!(
            request.client_abr_state.enabled_track_types_bitfield,
            Some(1)
        );
        assert!(request.preferred_video_format_ids.is_empty());
        assert_eq!(
            request.preferred_audio_format_ids[0].xtags.as_deref(),
            Some("dub")
        );
    }

    #[test]
    fn a_format_the_server_described_without_its_head_is_not_claimed() {
        let mut session = SabrSession::new(&descriptor());
        announce(&mut session, VIDEO);
        session.media.demand(VIDEO, Part::Head);
        let request = session.build_request(&session.media.plan().unwrap());
        assert!(request.selected_format_ids.is_empty());
    }

    #[test]
    fn media_of_an_unknown_format_is_skipped() {
        let mut session = SabrSession::new(&descriptor());
        let mut writer = PbWriter::new();
        writer.write_int32(1, 3);
        writer.write_int32(3, 999);
        writer.write_bool(8, true);
        session
            .apply(&part(ump::MEDIA_HEADER, writer.into_bytes()))
            .unwrap();
        session.apply(&part(ump::MEDIA, vec![3, 1])).unwrap();
        assert!(!session.apply(&part(ump::MEDIA_END, vec![3])).unwrap());
    }

    #[test]
    fn the_backoff_and_the_request_number_advance() {
        let mut session = SabrSession::new(&descriptor());
        let mut writer = PbWriter::new();
        writer.write_int32(4, 4800);
        session
            .apply(&part(ump::NEXT_REQUEST_POLICY, writer.into_bytes()))
            .unwrap();
        assert_eq!(session.take_backoff_ms(), 4800);
        assert_eq!(session.take_backoff_ms(), 0);
        session.media.demand(VIDEO, Part::Head);
        let plan = session.media.plan().unwrap();
        assert!(session.start_request(&plan).url.ends_with("&rn=0"));
        assert!(session.start_request(&plan).url.ends_with("&rn=1"));
    }

    #[test]
    fn a_renewal_replaces_the_link_and_keeps_the_media() {
        let mut session = SabrSession::new(&descriptor());
        open(&mut session, VIDEO);
        send(&mut session, VIDEO, Some(0), &[7; 100]);
        session.media.demand(VIDEO, Part::Segment(1));
        let plan = session.media.plan().unwrap();
        session.start_request(&plan);
        let mut cookie = PbWriter::new();
        cookie.write_bytes(7, &[1]);
        session
            .apply(&part(ump::NEXT_REQUEST_POLICY, cookie.into_bytes()))
            .unwrap();

        let mut fresh = descriptor();
        fresh.po_token = Some("CAg=".into());
        fresh.visitor_data = Some("new visitor".into());
        fresh.server_abr_streaming_url = "https://rr9.googlevideo.com/videoplayback".into();
        assert!(session.renew(&fresh));
        let context = session.build_request(&plan).streamer_context;
        assert_eq!(context.po_token, Some(vec![8, 8]));
        assert_eq!(context.playback_cookie, None);
        assert!(
            !session.media.is_open(VIDEO),
            "the new session describes it"
        );
        let request = session.start_request(&plan);
        assert_eq!(
            request.url,
            "https://rr9.googlevideo.com/videoplayback?rn=0"
        );
        assert_eq!(request.visitor_data.as_deref(), Some("new visitor"));
        assert!(
            session
                .media
                .take(VIDEO, Part::Segment(0), offset(0))
                .is_some()
        );
    }

    #[test]
    fn a_renewal_without_the_playing_format_is_refused() {
        let mut session = SabrSession::new(&descriptor());
        session.media.demand(DUB, Part::Head);
        let mut fresh = descriptor();
        fresh.formats.remove(VIDEO);
        assert!(session.renew(&fresh), "the video isn't being played");
        fresh.formats.pop();
        assert!(!session.renew(&fresh));
    }

    #[test]
    fn contexts_follow_the_servers_policy() {
        let mut session = SabrSession::new(&descriptor());
        let update = |policy: i32, value: u8| SabrContextUpdate {
            r#type: 5,
            value: Some(vec![value]),
            send_by_default: true,
            write_policy: policy,
            ..SabrContextUpdate::default()
        };
        session.update_context(update(1, 1));
        session.update_context(update(2, 9));
        session.media.demand(VIDEO, Part::Head);
        let plan = session.media.plan().unwrap();
        let sent = |session: &SabrSession| {
            let contexts = session.build_request(&plan).streamer_context.sabr_contexts;
            contexts.iter().map(|c| c.value.clone()).collect::<Vec<_>>()
        };
        assert_eq!(sent(&session), [[1]]);
        session.apply_sending_policy(&SabrContextSendingPolicy {
            stop_policy: vec![5],
            ..SabrContextSendingPolicy::default()
        });
        assert!(sent(&session).is_empty());
    }

    #[test]
    fn redirects_move_the_session_and_stop_at_a_limit() {
        let mut session = SabrSession::new(&descriptor());
        let mut writer = PbWriter::new();
        writer.write_string(1, "https://rr2.googlevideo.com/videoplayback");
        let redirect = part(ump::SABR_REDIRECT, writer.into_bytes());
        for _ in 0..MAX_REDIRECTS {
            session.apply(&redirect).unwrap();
        }
        assert!(session.link.url.starts_with("https://rr2."));
        assert!(matches!(
            session.apply(&redirect),
            Err(SabrError::RedirectLoop)
        ));
    }

    #[test]
    fn the_reload_token_is_read_from_the_part() {
        let mut params = PbWriter::new();
        params.write_string(1, "reload-token");
        let mut message = PbWriter::new();
        message.write_message(1, &params.into_bytes());
        assert_eq!(
            reload_token(&message.into_bytes()).as_deref(),
            Some("reload-token")
        );
        assert_eq!(reload_token(&[]), None);
    }
}
