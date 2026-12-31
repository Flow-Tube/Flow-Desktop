// Shared iOS CarPlay, Widget backend, Siri AppIntents IPC, headless Audio-Only AVPlayer,
// and its Now Playing / Remote Command bridge.
#import <Foundation/Foundation.h>

typedef void (*FlowCarPlayCallback)(const char *json);

/// Registers the Rust callback that receives CarPlay / Widget / RemoteCommand / AudioSession events.
void flow_carplay_set_callback(FlowCarPlayCallback callback);

/// Emits a JSON dictionary to Rust (and from there to the Tauri webview).
void FlowCarPlayEmit(NSDictionary *event);

/// Emits a remote transport command string ("play", "pause", "toggle", "next", "previous", "seek")
/// from Objective-C or Rust (`ios_player.rs`).
void flow_carplay_emit_remote_command(const char *command);

/// Starts listening for Darwin notifications posted by the Widget Extension or Siri AppIntents.
void flow_carplay_start_observing(void);

/// YES while the app was launched in the background (e.g. from a Widget or Siri AppIntent) and
/// has not yet been active on screen. WKWebView audio cannot reliably start in that state.
BOOL flow_carplay_is_cold_background(void);

/// Writes the full widget snapshot JSON into the shared App Group container and reloads WidgetKit timelines.
void flow_carplay_write_snapshot(const char *json);

/// Downloads, downscales (max 300px) and caches artwork in the shared App Group container for WidgetKit.
void flow_carplay_cache_artwork(const char *url, const char *item_id);

/// Atomically drains pending commands written by Widget buttons or Siri AppIntents.
/// Returns a newly allocated UTF-8 JSON array string; caller must free with `flow_carplay_free_string`.
char *flow_carplay_drain_commands(void);

/// Keeps the app and its page running in the background until something plays or the command is handled, at
/// most a minute. `will_play`: sound is to follow, so iOS may be given (silent) sound right away.
void flow_carplay_stay_awake(BOOL will_play);

/// Keeps the app and WebView awake in the background for up to `seconds` during a WebKit music track
/// transition, radio refill, or stall recovery without touching AVAudioSession. Pass `seconds <= 0` to release.
void flow_carplay_keep_music_awake(double seconds);

/// Tells the waiting intent that its command is carried out (`FlowWidgetStore.perform`), and lets the app rest
/// again. `playing`: something is playing now. An empty id only lets it rest.
void flow_carplay_mark_command_handled(const char *command_id, BOOL playing);

/// Whether a car plays this app's sound over CarPlay. Each change is emitted as `carPlayChanged`.
BOOL flow_carplay_car_connected(void);
void flow_carplay_handle_route_change(void);
/// Whether this copy of the app still has its widgets, which some sideloading tools remove.
BOOL flow_carplay_has_widgets(void);
/// Whether the widgets can read what the app writes, which takes an app group in the signature.
BOOL flow_carplay_shares_with_widgets(void);

/// Emits `widgetsInstalled` with the kinds of the widgets the person has added.
void flow_carplay_request_installed_widgets(void);

/// Frees a C string allocated by `flow_carplay_*`.
void flow_carplay_free_string(char *ptr);

/// Headless native AVPlayer for Audio-Only Video playback (works in background / CarPlay without a view).
BOOL flow_carplay_audio_open(
    const char *url,
    double start_seconds,
    double rate,
    const char *title,
    const char *artist,
    const char *artwork_url,
    BOOL can_next,
    BOOL can_prev
);
void flow_carplay_audio_play(void);
void flow_carplay_audio_pause(void);
void flow_carplay_audio_seek(double seconds);
void flow_carplay_audio_set_rate(double rate);
/// Which of the buttons beside Play the car and the lock screen offer, once the queue has changed.
void flow_carplay_audio_set_navigation(BOOL can_next, BOOL can_prev);
/// SponsorBlock's segments of the open video, a JSON array of `{uuid, start, end, action}` in seconds, where
/// `action` is "skip", "skip_once" or "mute". Emits `audioOnlySegment` for each that is acted on.
void flow_carplay_audio_set_segments(const char *json);
/// How far playback jumps back when it goes on after a pause of at least `min_pause`, in seconds; 0 for never.
void flow_carplay_audio_set_resume_rewind(double seconds, double min_pause);
/// Pauses what is listened to in `seconds`, whichever video that is then; a negative number takes it back.
void flow_carplay_audio_set_sleep(double seconds);
void flow_carplay_audio_close(void);
/// Carries out "togglePlayPause" or "skipBy" on the audio-only player at once, without the page, which can take
/// seconds in the background, and updates the widgets. NO when the page has to do it. Main thread.
BOOL flow_carplay_steer_audio(const char *type, double seconds);
/// Returns JSON `{active, playing, waiting, ready, time, duration, rate, ended, error}`. Caller frees.
char *flow_carplay_audio_state_json(void);

/// Internal hooks called by FlowPlayback.m on AVAudioSession interruption / route loss.
void flow_carplay_audio_handle_interruption(BOOL began, BOOL should_resume);
void flow_carplay_audio_handle_route_lost(void);

/// Releases MPRemoteCommandCenter targets owned by audio-only playback when the native video player takes over.
void flow_carplay_release_remote_commands(void);
