// What the native video player needs beside AVPlayer itself (src/ios_player.rs): Picture in Picture on
// request, the sound going on behind a locked screen, the reason a video stopped, and AirPlay.
// Everything here must be called on the main thread.
#import <AVKit/AVKit.h>

/// Follows `controller` and its player until `flow_playback_detach`.
void flow_playback_attach(AVPlayerViewController *controller);
void flow_playback_detach(void);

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

/// Sets the audio session up for a video and makes it the active one. False when iOS refused.
BOOL flow_playback_activate_session(void);

/// Keeps the app awake while it leaves the screen and asks `step` every 150 ms, until it returns YES or
/// `seconds` are over. iOS would otherwise put the app to sleep before its sound goes on.
void flow_playback_while_leaving(double seconds, BOOL (*step)(void));

/// Opens the AirPlay menu. False when iOS offers no button for it.
BOOL flow_airplay_show(void);
