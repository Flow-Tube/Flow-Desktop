// What the native video player needs beside AVPlayer itself (src/ios_player.rs): Picture in Picture on
// request, the sound going on behind a locked screen, the reason a video stopped, and AirPlay.
// Everything here must be called on the main thread.
#import <AVKit/AVKit.h>

/// Follows `controller` and its player until `flow_playback_detach`.
void flow_playback_attach(AVPlayerViewController *controller);
void flow_playback_detach(void);
/// Sets optional callbacks fired on the main thread when Picture in Picture is about to start
/// or fails to start.
void flow_playback_set_pip_callbacks(void (*will_start)(void), void (*failed)(void));
/// Loops the current item natively (including in Picture in Picture and behind a locked screen).
void flow_playback_set_loop(BOOL enabled, float rate);

/// What went wrong with an item, together.
enum {
    /// It stopped before its end for good.
    FlowProblemFailed = 1,
    /// The server refused its media (401, 403).
    FlowProblemRefused = 2,
    /// Some request failed, which it may have got over.
    FlowProblemLogged = 4,
};

/// The problems of `item`, or 0. `reason` gets a short text for the log.
int flow_playback_problem(AVPlayerItem *item, char *reason, size_t size);

/// Whether the video floats, or is about to.
BOOL flow_playback_floats(void);
/// Floats the video, or brings it back when it floats. False when this device or video can't.
BOOL flow_playback_toggle_pip(void);
/// The app is in front again: a video that floated because the app was left goes back into its place. One
/// floated with the button stays where it is.
void flow_playback_return_from_pip(void);

/// Sets the audio session up for a video and makes it the active one. False when iOS refused.
BOOL flow_playback_activate_session(void);
/// Sets the audio session up for a video that is only listened to. Never for music: that plays in the page, and
/// WebKit's own session would be interrupted by this one.
BOOL flow_playback_activate_audio_session(void);
/// The same for silence, which neither interrupts other sound nor is interrupted by it.
BOOL flow_playback_activate_silent_session(void);
/// Whether the native video player plays, with its picture or floating.
BOOL flow_playback_video_plays(void);
/// The video was paused on purpose, so the end of an interruption does not start it again.
void flow_playback_forget_interruption(void);
/// Starts observing AVAudioSession interruptions (calls, Siri, navi) and route changes (CarPlay unplug).
void flow_playback_start_audio_observers(void);

/// Keeps the app awake while it leaves the screen and asks `step` every 150 ms, until it returns YES or
/// `seconds` are over. iOS would otherwise put the app to sleep before its sound goes on.
void flow_playback_while_leaving(double seconds, BOOL (*step)(void));

/// Opens the AirPlay menu. False when iOS offers no button for it.
BOOL flow_airplay_show(void);
