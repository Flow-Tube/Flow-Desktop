// Siri, Shortcuts, and CarPlay Widget AppIntents for Flow iOS.
//
// Requires iOS 17 (`AudioPlaybackIntent`); guarded with `@available(iOS 17.0, *)` so the app
// keeps its iOS 15.0 deployment target. Every playback intent conforms to `AudioPlaybackIntent`
// so Siri and CarPlay Widgets can start or control audio without unlocking the iPhone.

import AppIntents
import Foundation

#if canImport(AppIntents)

@available(iOS 17.0, *)
public struct FlowChannelEntity: AppEntity, Sendable {
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Channel"
    public static var defaultQuery = FlowChannelQuery()

    public let id: String
    public let name: String
    public let handle: String?

    public init(id: String, name: String, handle: String? = nil) {
        self.id = id
        self.name = name
        self.handle = handle
    }

    public var displayRepresentation: DisplayRepresentation {
        if let handle, !handle.isEmpty {
            return DisplayRepresentation(title: "\(name)", subtitle: "\(handle)")
        }
        return DisplayRepresentation(title: "\(name)")
    }
}

@available(iOS 17.0, *)
public struct FlowChannelQuery: EntityStringQuery {
    public init() {}

    public func entities(for identifiers: [String]) async throws -> [FlowChannelEntity] {
        let subscribed = FlowWidgetStore.readSnapshot().subscribedChannels
        let byID = Dictionary(subscribed.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return identifiers.compactMap { id in
            if let match = byID[id] {
                return FlowChannelEntity(id: match.id, name: match.name, handle: match.handle)
            }
            if id.hasPrefix("search:") {
                let query = String(id.dropFirst("search:".count))
                return FlowChannelEntity(id: id, name: query, handle: nil)
            }
            return nil
        }
    }

    public func entities(matching string: String) async throws -> [FlowChannelEntity] {
        let trimmed = string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return try await suggestedEntities() }

        let needle = trimmed.lowercased()
        let subscribed = FlowWidgetStore.readSnapshot().subscribedChannels
        let matches = subscribed
            .filter { ch in
                ch.name.lowercased().contains(needle)
                    || (ch.handle?.lowercased().contains(needle) ?? false)
            }
            .sorted { a, b in
                let aExact = a.name.lowercased() == needle
                let bExact = b.name.lowercased() == needle
                if aExact != bExact { return aExact }
                let aPrefix = a.name.lowercased().hasPrefix(needle)
                let bPrefix = b.name.lowercased().hasPrefix(needle)
                if aPrefix != bPrefix { return aPrefix }
                return a.name.localizedCaseInsensitiveCompare(b.name) == .orderedAscending
            }
            .prefix(8)
            .map { FlowChannelEntity(id: $0.id, name: $0.name, handle: $0.handle) }

        if !matches.isEmpty {
            return Array(matches)
        }
        // Always accept any spoken channel name (e.g. "Fireship") even if not yet subscribed.
        return [FlowChannelEntity(id: "search:\(trimmed)", name: trimmed, handle: nil)]
    }

    public func suggestedEntities() async throws -> [FlowChannelEntity] {
        FlowWidgetStore.readSnapshot()
            .subscribedChannels
            .prefix(20)
            .map { FlowChannelEntity(id: $0.id, name: $0.name, handle: $0.handle) }
    }
}

// MARK: - Channel & Audio-Only Video Intents

@available(iOS 17.0, *)
public struct PlayLatestChannelVideoIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Play Latest Channel Video"
    public static var description = IntentDescription(
        "Plays the latest video from a YouTube channel in Flow (audio-only by default for CarPlay)."
    )
    public static var openAppWhenRun: Bool = false

    @Parameter(title: "Channel")
    public var channel: FlowChannelEntity

    @Parameter(title: "Audio Only", default: true)
    public var audioOnly: Bool

    public init() {}

    public init(channel: FlowChannelEntity, audioOnly: Bool = true) {
        self.channel = channel
        self.audioOnly = audioOnly
    }

    public static var parameterSummary: some ParameterSummary {
        Summary("Play latest video from \(\.$channel)") {
            \.$audioOnly
        }
    }

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        let resolvedChannelID = channel.id.hasPrefix("search:") ? nil : channel.id
        await FlowWidgetStore.perform(
            FlowWidgetCommandPayload(
                type: "playLatestChannelVideo",
                channelQuery: channel.name,
                channelId: resolvedChannelID,
                audioOnly: audioOnly
            )
        )
        let modeText = audioOnly ? "als Audio" : ""
        return .result(dialog: "Starte das neueste Video von \(channel.name) \(modeText) in Flow.")
    }
}

@available(iOS 17.0, *)
public struct PlayVideoAudioOnlyIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Play Video Audio Only"
    public static var description = IntentDescription(
        "Searches YouTube and plays the top matching video as audio-only in Flow."
    )
    public static var openAppWhenRun: Bool = false

    @Parameter(title: "Search Query")
    public var query: String

    public init() {}

    public init(query: String) {
        self.query = query
    }

    public static var parameterSummary: some ParameterSummary {
        Summary("Play \(\.$query) audio only")
    }

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(
            FlowWidgetCommandPayload(
                type: "playSearchVideoAudio",
                query: query,
                audioOnly: true
            )
        )
        return .result(dialog: "Spiele \(query) als Audio in Flow.")
    }
}

@available(iOS 17.0, *)
public struct SwitchToAudioOnlyIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Switch to Audio Only"
    public static var description = IntentDescription(
        "Continues the currently playing video in Flow as audio-only."
    )
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "switchCurrentToAudioOnly"))
        return .result(dialog: "Wechsle in den Nur-Audio-Modus.")
    }
}

// MARK: - Listening to Videos

@available(iOS 17.0, *)
public struct PlaySubscriptionsIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Play New Subscription Videos"
    public static var description = IntentDescription("Plays the newest videos of your subscriptions as audio, one after another.")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "playSubscriptions"))
        return .result(dialog: "Spiele die neuesten Videos deiner Abos in Flow.")
    }
}

@available(iOS 17.0, *)
public struct PlayWatchLaterIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Play Watch Later"
    public static var description = IntentDescription("Plays your Watch Later list as audio.")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "playWatchLater"))
        return .result(dialog: "Spiele deine Liste Später ansehen in Flow.")
    }
}

/// The two rows of the "Videos" widget. Goes on where the video was left.
@available(iOS 17.0, *)
public struct ListenToVideoIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Listen to Video"
    public static var openAppWhenRun: Bool = false
    public static var isDiscoverable: Bool = false

    @Parameter(title: "Video ID")
    public var videoId: String
    @Parameter(title: "Title")
    public var videoTitle: String
    @Parameter(title: "Channel")
    public var channelName: String

    public init() {}

    public init(pick: FlowVideoPick) {
        videoId = pick.videoId
        videoTitle = pick.title
        channelName = pick.channelName
    }

    public func perform() async throws -> some IntentResult {
        await FlowWidgetStore.perform(
            FlowWidgetCommandPayload(type: "listenToVideo", channelQuery: channelName, videoId: videoId, title: videoTitle)
        )
        return .result()
    }
}

@available(iOS 17.0, *)
public struct SkipSecondsIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Skip"
    public static var openAppWhenRun: Bool = false
    public static var isDiscoverable: Bool = false

    /// Negative goes back.
    @Parameter(title: "Seconds")
    public var seconds: Int

    public init() {}

    public init(seconds: Int) {
        self.seconds = seconds
    }

    public func perform() async throws -> some IntentResult {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "skipBy", seconds: Double(seconds)))
        return .result()
    }
}

// MARK: - Music & Library Quick-Launch Intents

@available(iOS 17.0, *)
public struct PlayDailyMixIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Play Daily Mix"
    public static var description = IntentDescription("Starts your personalized MusicBrain Daily Mix in Flow.")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "playDailyMix"))
        return .result(dialog: "Starte deinen Daily Mix in Flow.")
    }
}

@available(iOS 17.0, *)
public struct PlayLikedSongsIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Play Liked Songs"
    public static var description = IntentDescription("Plays your liked songs in Flow.")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "playLikedSongs"))
        return .result(dialog: "Spiele deine Favoriten in Flow.")
    }
}

@available(iOS 17.0, *)
public struct PlayDownloadsIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Play Downloads"
    public static var description = IntentDescription("Plays your downloaded offline audio in Flow.")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "playDownloads"))
        return .result(dialog: "Spiele deine Downloads in Flow.")
    }
}

@available(iOS 17.0, *)
public struct ResumePlaybackIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Continue Playback"
    public static var description = IntentDescription("Resumes the last active music queue or video in Flow.")
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "resumePlayback"))
        return .result(dialog: "Setze die Wiedergabe in Flow fort.")
    }
}

// MARK: - Transport & Library Control Intents (also usable by WidgetKit Button(intent:))

@available(iOS 17.0, *)
public struct TogglePlayPauseIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Play or Pause"
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "togglePlayPause"))
        return .result()
    }
}

@available(iOS 17.0, *)
public struct NextTrackIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Next Track"
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "nextTrack"))
        return .result()
    }
}

@available(iOS 17.0, *)
public struct PreviousTrackIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Previous Track"
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "previousTrack"))
        return .result()
    }
}

@available(iOS 17.0, *)
public struct ToggleShuffleIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Toggle Shuffle"
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "toggleShuffle"))
        return .result()
    }
}

@available(iOS 17.0, *)
public struct LikeCurrentItemIntent: AudioPlaybackIntent {
    public static var title: LocalizedStringResource = "Like Current Track"
    public static var openAppWhenRun: Bool = false

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        await FlowWidgetStore.perform(FlowWidgetCommandPayload(type: "toggleLike"))
        return .result(dialog: "Als Favorit in Flow markiert.")
    }
}

// MARK: - Siri App Shortcuts (max 10 per Apple's AppShortcutsProvider limit)

// Only the app itself may offer App Shortcuts, not its widget extension.
#if !FLOW_WIDGET_EXTENSION
@available(iOS 17.0, *)
public struct FlowAppShortcuts: AppShortcutsProvider {
    public static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: PlayLatestChannelVideoIntent(),
            phrases: [
                "Spiele das neueste Video von \(\.$channel) in \(.applicationName)",
                "Neuestes Video von \(\.$channel) in \(.applicationName)",
                "Play the latest video from \(\.$channel) in \(.applicationName)",
                "Play \(\.$channel) in \(.applicationName)",
            ],
            shortTitle: "Neuestes Video",
            systemImageName: "play.rectangle.on.rectangle"
        )
        AppShortcut(
            intent: PlayDailyMixIntent(),
            phrases: [
                "Starte meinen Mix in \(.applicationName)",
                "Spiele meinen Daily Mix in \(.applicationName)",
                "Play my mix in \(.applicationName)",
            ],
            shortTitle: "Daily Mix",
            systemImageName: "waveform"
        )
        AppShortcut(
            intent: PlayLikedSongsIntent(),
            phrases: [
                "Spiele meine Favoriten in \(.applicationName)",
                "Play my liked songs in \(.applicationName)",
            ],
            shortTitle: "Favoriten",
            systemImageName: "heart.fill"
        )
        AppShortcut(
            intent: PlayDownloadsIntent(),
            phrases: [
                "Spiele Downloads in \(.applicationName)",
                "Play downloads in \(.applicationName)",
            ],
            shortTitle: "Downloads",
            systemImageName: "arrow.down.circle.fill"
        )
        AppShortcut(
            intent: ResumePlaybackIntent(),
            phrases: [
                "Weiterhören in \(.applicationName)",
                "Fortsetzen in \(.applicationName)",
                "Continue in \(.applicationName)",
            ],
            shortTitle: "Weiterhören",
            systemImageName: "play.fill"
        )
        AppShortcut(
            intent: SwitchToAudioOnlyIntent(),
            phrases: [
                "Nur Audio in \(.applicationName)",
                "Audio only in \(.applicationName)",
            ],
            shortTitle: "Nur Audio",
            systemImageName: "headphones"
        )
        AppShortcut(
            intent: TogglePlayPauseIntent(),
            phrases: [
                "Pause in \(.applicationName)",
                "Play Pause in \(.applicationName)",
            ],
            shortTitle: "Play / Pause",
            systemImageName: "playpause.fill"
        )
        AppShortcut(
            intent: NextTrackIntent(),
            phrases: [
                "Nächster Song in \(.applicationName)",
                "Next track in \(.applicationName)",
            ],
            shortTitle: "Nächster Track",
            systemImageName: "forward.end.fill"
        )
        AppShortcut(
            intent: PreviousTrackIntent(),
            phrases: [
                "Vorheriger Song in \(.applicationName)",
                "Previous track in \(.applicationName)",
            ],
            shortTitle: "Vorheriger Track",
            systemImageName: "backward.end.fill"
        )
        AppShortcut(
            intent: LikeCurrentItemIntent(),
            phrases: [
                "Like diesen Song in \(.applicationName)",
                "Like this in \(.applicationName)",
            ],
            shortTitle: "Favorit",
            systemImageName: "heart"
        )
    }
}

#endif

#endif
