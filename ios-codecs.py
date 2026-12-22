#!/usr/bin/env python3
"""VP9 and AV1 on iOS, and what Settings needs from the device (src-tauri/src/ios_device.rs).

AVPlayer plays AV1 as YouTube serves it and VP9 once its WebM is rewritten as fragmented MP4, which
src-tauri/src/ios_vp9.rs does with the Matroska remuxer Movies & TV already has. This teaches that
remuxer VP9, adds the proxy route and the commands, and has the page ask the device which codecs it
decodes instead of assuming all of them.

Run from the repository root, after ios-player-hls.py and ios-liquid-glass.py. Every edit is an
exact-text replacement and the script stops with an error if a snippet is not found.
"""
import sys


def replace(path, old, new, count=1):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    found = text.count(old)
    if found != count:
        sys.exit(f"ios-codecs: {path}: expected {count} match(es), found {found} for:\n{old}")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text.replace(old, new))
    print(f"patched {path}")


# 1. Modules, startup and commands. The playlist and remux modules also build for `cargo test`.
LIB = "src-tauri/src/lib.rs"
replace(
    LIB,
    '#[cfg(target_os = "ios")]\nmod ios_hls;\n',
    '#[cfg(any(target_os = "ios", test))]\nmod ios_hls;\n'
    '#[cfg(any(target_os = "ios", test))]\nmod ios_vp9;\n'
    '#[cfg(target_os = "ios")]\nmod ios_device;\n'
    "mod ios_discovery;\n"
    "mod ios_translate;\n",
)
replace(
    LIB,
    "        .setup(move |app| {\n",
    "        .setup(move |app| {\n"
    '            #[cfg(target_os = "ios")]\n'
    "            ios_device::start(app.handle());\n",
)
replace(
    LIB,
    "            ios_player::native_player_open,\n",
    "            ios_player::native_player_open,\n"
    "            ios_player::native_player_replace,\n"
    "            ios_player::native_player_set_fit,\n"
    "            ios_hls::native_codec_playlist,\n"
    "            ios_device::native_supported_video_codecs,\n"
    "            ios_device::ios_network_kind,\n"
    "            ios_device::ios_device_info,\n"
    "            ios_device::ios_privacy_configure,\n"
    "            ios_device::ios_privacy_authenticate,\n"
    "            ios_device::ios_set_haptics,\n"
    "            ios_device::ios_haptic,\n"
    "            ios_device::ios_open_notification_settings,\n"
    "            ios_device::ios_schedule_bedtime,\n"
    "            ios_device::ios_share_text,\n"
    "            ios_device::ios_get_app_icon,\n"
    "            ios_device::ios_set_app_icon,\n"
    "            ios_translate::translate_text,\n",
)
replace(
    "src-tauri/build.rs",
    '            .file("ios/FlowMenusGlass.m")\n',
    '            .file("ios/FlowMenusGlass.m")\n            .file("ios/FlowDevice.m")\n',
)
replace(
    "src-tauri/build.rs",
    '            .compile("flow_player_glass");\n',
    '            .compile("flow_player_glass");\n'
    '        for framework in ["LocalAuthentication", "Network", "UserNotifications", "VideoToolbox"] {\n'
    '            println!("cargo:rustc-link-lib=framework={framework}");\n'
    "        }\n",
)

# 2. The proxy route for the rewritten VP9.
PROXY = "src-tauri/src/streaming/proxy.rs"
replace(
    PROXY,
    '    if let Some(token) = path.strip_prefix("/img/") {\n',
    '    #[cfg(target_os = "ios")]\n'
    "    if crate::ios_vp9::is_segment(&path) && !head_only {\n"
    "        return write_vp9_segment(&mut socket, &path).await;\n"
    "    }\n"
    '    #[cfg(target_os = "ios")]\n'
    "    if path.starts_with(crate::ios_vp9::ROUTE) {\n"
    "        return match crate::ios_vp9::part(&path).await {\n"
    "            Ok((content_type, body)) => {\n"
    '                write_full_body(&mut socket, content_type, "no-store", &body, head_only).await\n'
    "            }\n"
    "            Err((status, why)) => {\n"
    '                warn!(%path, status, %why, "a VP9 part could not be served");\n'
    '                write_status_only(&mut socket, status, "Unavailable", &why).await\n'
    "            }\n"
    "        };\n"
    "    }\n\n"
    '    if let Some(token) = path.strip_prefix("/img/") {\n',
)

# Chunked, so that a segment that can't be finished ends as a broken transfer, which the player retries.
replace(
    PROXY,
    "async fn write_cached_response(\n",
    '#[cfg(target_os = "ios")]\n'
    "async fn write_chunk(socket: &mut TcpStream, bytes: &[u8]) -> std::io::Result<()> {\n"
    '    socket.write_all(format!("{:x}\\r\\n", bytes.len()).as_bytes()).await?;\n'
    "    socket.write_all(bytes).await?;\n"
    '    socket.write_all(b"\\r\\n").await\n'
    "}\n\n"
    "/// Opens the answer at once and sends the frames when they are there (see `SEGMENT_START`).\n"
    '#[cfg(target_os = "ios")]\n'
    "async fn write_vp9_segment(socket: &mut TcpStream, path: &str) -> std::io::Result<()> {\n"
    "    let headers = format!(\n"
    '        "HTTP/1.1 200 OK\\r\\nContent-Type: video/mp4\\r\\nTransfer-Encoding: chunked\\r\\n{CORS_HEADERS}Cache-Control: no-store\\r\\nConnection: close\\r\\n\\r\\n"\n'
    "    );\n"
    "    socket.write_all(headers.as_bytes()).await?;\n"
    "    write_chunk(socket, &crate::ios_vp9::SEGMENT_START).await?;\n"
    "    let served = tokio::select! {\n"
    "        served = crate::ios_vp9::part(path) => served,\n"
    "        () = closed(socket) => return Ok(()),\n"
    "    };\n"
    "    match served {\n"
    "        Ok((_, body)) => {\n"
    "            write_chunk(socket, &body).await?;\n"
    '            socket.write_all(b"0\\r\\n\\r\\n").await\n'
    "        }\n"
    "        Err((status, why)) => {\n"
    '            warn!(%path, status, %why, "a VP9 segment could not be served");\n'
    "            Ok(())\n"
    "        }\n"
    "    }\n"
    "}\n\n"
    "async fn write_cached_response(\n",
)

# 3. VP9 in the Matroska remuxer. Movies & TV keeps refusing it: only ios_vp9.rs asks for it.
MKV = "src-tauri/src/media_ext/playback/mkv/mod.rs"
CODECS = "src-tauri/src/media_ext/playback/mkv/codecs.rs"
replace(CODECS, "pub enum Codec {\n    Avc,\n    Hevc,\n", "pub enum Codec {\n    Avc,\n    Hevc,\n    Vp9,\n")
replace(
    CODECS,
    '            "V_MPEGH/ISO/HEVC" => Some(Self::Hevc),\n',
    '            "V_MPEGH/ISO/HEVC" => Some(Self::Hevc),\n            "V_VP9" => Some(Self::Vp9),\n',
)
replace(CODECS, "matches!(self, Self::Avc | Self::Hevc)", "matches!(self, Self::Avc | Self::Hevc | Self::Vp9)")
replace(
    CODECS,
    "pub fn aac_entry(config: &[u8], channels: u16, rate: u32) -> Vec<u8> {\n",
    "/// `private` holds the whole `vpcC` payload: WebM has none of its own, so ios_vp9.rs writes it.\n"
    "pub fn vp9_entry(track: &Track) -> Vec<u8> {\n"
    "    visual_entry(\n"
    '        *b"vp09",\n'
    "        track.width,\n"
    "        track.height,\n"
    '        *b"vpcC",\n'
    "        &track.private,\n"
    "    )\n"
    "}\n\n"
    "pub fn aac_entry(config: &[u8], channels: u16, rate: u32) -> Vec<u8> {\n",
)
replace(MKV, "    pub hevc: bool,\n", "    pub hevc: bool,\n    pub vp9: bool,\n")
replace(
    MKV,
    "        Some(Codec::Hevc) => wants.hevc,\n",
    "        Some(Codec::Hevc) => wants.hevc,\n        Some(Codec::Vp9) => wants.vp9,\n",
)
replace(
    MKV,
    "            Some(Codec::Hevc) => codecs::hevc_entry(video),\n",
    "            Some(Codec::Hevc) => codecs::hevc_entry(video),\n"
    "            Some(Codec::Vp9) => codecs::vp9_entry(video),\n",
)
replace(
    MKV,
    "        Ok(Self {\n            init: fmp4::init(&tracks, duration_ms),\n"
    "            reorder_ns: frame_ns.saturating_mul(REORDER_FRAMES).min(MAX_REORDER_NS),\n",
    "        // VP9 is stored in the order it is shown, so its timeline needs no room for reordering.\n"
    "        let reorder_ns = if Codec::of(video) == Some(Codec::Vp9) {\n"
    "            0\n"
    "        } else {\n"
    "            frame_ns.saturating_mul(REORDER_FRAMES).min(MAX_REORDER_NS)\n"
    "        };\n"
    "        Ok(Self {\n            init: fmp4::init(&tracks, duration_ms),\n"
    "            reorder_ns,\n",
)
for path, wants, count in [
    ("src-tauri/src/media_ext/playback/remux.rs", "hevc: true,\n", 1),
    ("src-tauri/src/media_ext/playback/saved.rs", "hevc: true,\n", 2),
    ("src-tauri/src/media_ext/resolve/check.rs", "hevc: decoders.hevc,\n        ac3", 1),
]:
    first, rest = wants.split("\n", 1)
    replace(path, wants, f"{first}\nvp9: false,\n{rest}", count)

# 4. The downloads muxer already reads VP9's settings out of a mime type; share that.
MUXER = "src-tauri/src/commands/downloads/muxer/mod.rs"
VP9 = "src-tauri/src/commands/downloads/muxer/vp9.rs"
replace(MUXER, "mod vp9;\n", "pub(crate) mod vp9;\n")
replace(VP9, "pub(super) struct Vp9Config {", "pub(crate) struct Vp9Config {")
replace(
    VP9,
    "    pub(super) fn resolve(mime_type: &str, first_keyframe: Option<&[u8]>) -> Self {\n",
    "    pub(crate) fn resolve(mime_type: &str, first_keyframe: Option<&[u8]>) -> Self {\n",
)
replace(
    VP9,
    "fn codecs_string(mime_type: &str) -> Option<&str> {\n",
    "impl Vp9Config {\n"
    "    /// The `vpcC` box's payload: version 1, no flags, then the fields.\n"
    "    pub(crate) fn box_payload(self) -> Vec<u8> {\n"
    "        let mut payload = Payload::new();\n"
    "        payload\n"
    "            .u8(1)\n"
    "            .zeros(3)\n"
    "            .u8(self.profile)\n"
    "            .u8(self.level)\n"
    "            .u8((self.bit_depth << 4)\n"
    "                | (self.chroma_subsampling << 1)\n"
    "                | u8::from(self.full_range))\n"
    "            .u8(self.colour_primaries)\n"
    "            .u8(self.transfer_characteristics)\n"
    "            .u8(self.matrix_coefficients)\n"
    "            .u16(0);\n"
    "        payload.finish()\n"
    "    }\n"
    "}\n\n"
    "fn codecs_string(mime_type: &str) -> Option<&str> {\n",
)
replace(
    VP9,
    "    let mut vpcc = Payload::new();\n"
    "    vpcc.u8(config.profile)\n"
    "        .u8(config.level)\n"
    "        .u8((config.bit_depth << 4)\n"
    "            | (config.chroma_subsampling << 1)\n"
    "            | u8::from(config.full_range))\n"
    "        .u8(config.colour_primaries)\n"
    "        .u8(config.transfer_characteristics)\n"
    "        .u8(config.matrix_coefficients)\n"
    "        .u16(0);\n"
    '    let vpcc = full_box(b"vpcC", 1, 0, &vpcc.finish());\n',
    '    let vpcc = mp4_box(b"vpcC", &config.box_payload());\n',
)
replace(VP9, "use super::boxes::{Payload, full_box, mp4_box};\n", "use super::boxes::{Payload, mp4_box};\n")

# 5. AVPlayer takes AAC, not Opus in WebM. The extractor keeps one stream per language, the one with the
#    highest bitrate, which is Opus; on iOS it keeps the AAC one YouTube always sends beside it.
replace(
    "src-tauri/src/api/innertube/extractors/player.rs",
    "        .max_by_key(|track| track.bitrate.unwrap_or(0))\n        .map(container);\n",
    "        .max_by_key(|track| track.bitrate.unwrap_or(0))\n        .map(container);\n"
    '    #[cfg(target_os = "ios")]\n'
    '    let preferred_container = preferred_container.map(|_| "audio/mp4".to_string());\n',
)
