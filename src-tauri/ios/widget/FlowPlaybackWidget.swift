// What plays now. Videos skip by seconds, music by track; the buttons keep their places either way.

import AppIntents
import SwiftUI
import WidgetKit

struct PlaybackWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FlowPlaybackWidget", provider: FlowProvider()) { entry in
            PlaybackView(entry: entry).flowContainer()
        }
        .configurationDisplayName(flowText(de: "Wiedergabe", en: "Now Playing"))
        .description(flowText(de: "Steuert, was gerade in Flow läuft.", en: "Controls what is playing in Flow."))
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}

private struct PlaybackView: View {
    let entry: FlowEntry
    private var snapshot: FlowWidgetSnapshot { entry.snapshot }
    private var isVideo: Bool { snapshot.kind != .music }

    var body: some View {
        Group {
            if snapshot.kind == .none {
                idle
            } else {
                playing
                    .widgetURL(URL(string: "flow://now-playing"))
            }
        }
        .padding(13)
    }

    private var playing: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Artwork(image: entry.artwork, symbol: isVideo ? "play.rectangle.fill" : "music.note", size: 34)
                Spacer(minLength: 6)
                corner
            }
            Spacer(minLength: 4)
            if let notice {
                Text(notice)
                    .font(.system(size: 14, weight: .semibold))
                    .lineLimit(2)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    Text(snapshot.title)
                        .font(.system(size: 17, weight: .semibold))
                    Text(snapshot.isLoading == true ? loading : snapshot.subtitle)
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(.primary.opacity(0.75))
                }
                .lineLimit(1)
            }
            // One height for both kinds of bar, or the text above moves with every pause.
            progress
                .frame(height: 4)
                .padding(.top, 5)
                .padding(.bottom, 7)
            controls
        }
    }

    private var loading: String { flowText(de: "Lädt …", en: "Loading …") }

    private var notice: String? {
        switch snapshot.notice {
        case "empty": flowText(de: "Hier gibt es noch nichts", en: "Nothing to play here yet")
        case nil: nil
        default: flowText(de: "Abspielen nicht möglich", en: "Could not play")
        }
    }

    /// Music can be liked. A video with its picture can go on as audio, and one that already does says so.
    @ViewBuilder
    private var corner: some View {
        switch snapshot.kind {
        case .music:
            RoundButton(
                intent: LikeCurrentItemIntent(),
                symbol: snapshot.isLiked ? "heart.fill" : "heart",
                label: snapshot.isLiked ? flowText(de: "Favorit entfernen", en: "Unlike") : flowText(de: "Favorit", en: "Like"),
                size: 34
            )
        case .video:
            Button(intent: SwitchToAudioOnlyIntent()) {
                audioLabel
                    .padding(.horizontal, 10)
                    .frame(height: 34)
                    .flowSurface(.quiet, in: Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(flowText(de: "Nur Audio", en: "Audio only"))
        case .audioVideo, .none:
            audioLabel
                .foregroundStyle(.primary.opacity(0.75))
                .accessibilityLabel(flowText(de: "Nur Audio", en: "Audio only"))
        }
    }

    private var audioLabel: some View {
        HStack(spacing: 5) {
            Image(systemName: "headphones")
            Text("Audio")
        }
        .font(.system(size: 13, weight: .semibold))
    }

    @ViewBuilder
    private var progress: some View {
        if entry.isPlaying, let interval = snapshot.playbackInterval {
            ProgressView(timerInterval: interval, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                .progressViewStyle(.linear)
                .tint(.primary)
        } else {
            ProgressView(value: entry.ranOut ? 1 : snapshot.progressFraction)
                .progressViewStyle(.linear)
                .tint(.primary)
        }
    }

    private var controls: some View {
        HStack {
            if isVideo {
                RoundButton(
                    intent: SkipSecondsIntent(seconds: -15), symbol: "gobackward.15",
                    label: flowText(de: "15 Sekunden zurück", en: "Back 15 seconds")
                )
            } else {
                RoundButton(intent: PreviousTrackIntent(), symbol: "backward.end.fill", label: flowText(de: "Zurück", en: "Previous"))
                    .disabled(!snapshot.canGoPrevious)
                    .opacity(snapshot.canGoPrevious ? 1 : 0.4)
            }
            Spacer(minLength: 0)
            RoundButton(
                intent: TogglePlayPauseIntent(),
                symbol: entry.isPlaying ? "pause.fill" : "play.fill",
                label: entry.isPlaying ? flowText(de: "Pause", en: "Pause") : flowText(de: "Wiedergabe", en: "Play"),
                fill: .red
            )
            // A new button rather than a morphing symbol, which can stop halfway and show the old state.
            .id(entry.isPlaying)
            .transition(.identity)
            Spacer(minLength: 0)
            if isVideo {
                RoundButton(
                    intent: SkipSecondsIntent(seconds: 30), symbol: "goforward.30",
                    label: flowText(de: "30 Sekunden vor", en: "Forward 30 seconds")
                )
            } else {
                RoundButton(intent: NextTrackIntent(), symbol: "forward.end.fill", label: flowText(de: "Weiter", en: "Next"))
                    .disabled(!snapshot.canGoNext)
                    .opacity(snapshot.canGoNext ? 1 : 0.4)
            }
        }
    }

    private var idle: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(notice ?? (snapshot.isLoading == true ? loading : flowText(de: "Bereit", en: "Ready")))
                .font(.system(size: notice == nil ? 17 : 13, weight: .semibold))
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            start(PlaySubscriptionsIntent(), "play.rectangle.on.rectangle.fill", flowText(de: "Neue Videos", en: "New videos"), .red)
            start(PlayDailyMixIntent(), "waveform", "Daily Mix", .quiet)
        }
    }

    private func start(_ intent: some AppIntent, _ symbol: String, _ title: String, _ fill: FlowFill) -> some View {
        Button(intent: intent) {
            HStack(spacing: 6) {
                Image(systemName: symbol).frame(width: 22)
                Text(title).lineLimit(1).minimumScaleFactor(0.9)
            }
            .font(.system(size: 13, weight: .semibold))
            .padding(.horizontal, 10)
            .frame(maxWidth: .infinity, minHeight: 42, alignment: .leading)
            .flowSurface(fill, in: Capsule())
        }
        .buttonStyle(.plain)
    }
}
