// Shared backend data contract for Flow's iOS CarPlay / Home Screen Widget Extension
// and Siri AppIntents.
//
// Add this file (along with FlowAppIntents.swift) to BOTH the main iOS app target
// and the WidgetKit Extension target so the SwiftUI widget frontend can:
//   1. Read live playback state via `FlowWidgetStore.readSnapshot()`
//   2. Load offline-cached cover art via `FlowWidgetStore.loadArtworkImage(for:)`
//   3. Trigger actions directly via `Button(intent: TogglePlayPauseIntent())` and the other
//      intents of FlowAppIntents.swift.

import CoreFoundation
import Foundation
import UIKit
import WidgetKit

public enum FlowCarPlayConstants {
    public static let darwinCommandNotification = "dev.redshark.flow.carplay.command"
    public static let snapshotFileName = "snapshot.json"
    public static let commandsFileName = "commands.json"
    public static let artworkDirectoryName = "artwork"
    /// Holds the id of the last command the app carried out.
    public static let handledFileName = "handled.txt"
    public static let defaultAppGroupID = "group.dev.redshark.flow"
}

public enum FlowMediaKind: String, Codable, Sendable {
    case music
    case video
    case audioVideo
    case none
}

public struct FlowQuickPick: Codable, Sendable, Identifiable, Equatable {
    public let id: String
    /// Matches one of: "playDailyMix", "playLikedSongs", "playDownloads", "resumePlayback"
    public let action: String
    public let title: String
    public let subtitle: String?
    public let sfSymbol: String

    public init(id: String, action: String, title: String, subtitle: String?, sfSymbol: String) {
        self.id = id
        self.action = action
        self.title = title
        self.subtitle = subtitle
        self.sfSymbol = sfSymbol
    }
}

/// A video the "Videos" widget offers to listen to.
public struct FlowVideoPick: Codable, Sendable, Identifiable, Equatable {
    /// "continue" (started, not finished) or "latest" (newest upload of a subscribed channel).
    public let role: String
    public let videoId: String
    public let title: String
    public let channelName: String
    public let progressFraction: Double
    public let artworkFilename: String?

    public var id: String { role + videoId }
}

public struct FlowChannelSummary: Codable, Sendable, Identifiable, Equatable {
    public let id: String
    public let name: String
    public let handle: String?

    public init(id: String, name: String, handle: String? = nil) {
        self.id = id
        self.name = name
        self.handle = handle
    }
}

public struct FlowWidgetSnapshot: Codable, Sendable, Equatable {
    public let version: Int
    public let kind: FlowMediaKind
    public let itemId: String?
    public let title: String
    public let subtitle: String
    public let album: String?
    public let isPlaying: Bool
    public let audioOnly: Bool
    public let isLiked: Bool
    public let shuffleEnabled: Bool
    public let canGoNext: Bool
    public let canGoPrevious: Bool
    public let elapsedSeconds: Double
    public let durationSeconds: Double
    public let updatedAtMs: Int64
    public let artworkFilename: String?
    public let quickPicks: [FlowQuickPick]
    public let subscribedChannels: [FlowChannelSummary]
    // Optional, so that a snapshot an older build wrote still decodes.
    public let videoPicks: [FlowVideoPick]?
    public let playbackRate: Double?
    public let isLoading: Bool?
    /// Why the last command started nothing: "empty" (its list is) or "failed".
    public let notice: String?

    public var progressFraction: Double {
        guard durationSeconds > 0 else { return 0 }
        return min(1.0, max(0.0, elapsedSeconds / durationSeconds))
    }

    public static let defaultQuickPicks: [FlowQuickPick] = [
        FlowQuickPick(id: "daily_mix", action: "playDailyMix", title: "Daily Mix", subtitle: "Flow Music", sfSymbol: "waveform"),
        FlowQuickPick(id: "likes", action: "playLikedSongs", title: "Favoriten", subtitle: "Gelikte Songs", sfSymbol: "heart.fill"),
        FlowQuickPick(id: "downloads", action: "playDownloads", title: "Downloads", subtitle: "Offline", sfSymbol: "arrow.down.circle.fill"),
        FlowQuickPick(id: "resume", action: "resumePlayback", title: "Fortsetzen", subtitle: "Weiterhören", sfSymbol: "play.fill"),
    ]

    public static let empty = FlowWidgetSnapshot(
        version: 1,
        kind: .none,
        itemId: nil,
        title: "Flow",
        subtitle: "",
        album: nil,
        isPlaying: false,
        audioOnly: false,
        isLiked: false,
        shuffleEnabled: false,
        canGoNext: false,
        canGoPrevious: false,
        elapsedSeconds: 0,
        durationSeconds: 0,
        updatedAtMs: 0,
        artworkFilename: nil,
        quickPicks: defaultQuickPicks,
        subscribedChannels: [],
        videoPicks: nil,
        playbackRate: nil,
        isLoading: nil,
        notice: nil
    )
}

public struct FlowWidgetCommandPayload: Codable, Sendable, Equatable {
    public let id: String
    public let type: String
    public let channelQuery: String?
    public let channelId: String?
    public let query: String?
    public let audioOnly: Bool?
    public let videoId: String?
    public let title: String?
    public let seconds: Double?
    public let createdAtMs: Int64

    public init(
        type: String,
        channelQuery: String? = nil,
        channelId: String? = nil,
        query: String? = nil,
        audioOnly: Bool? = nil,
        videoId: String? = nil,
        title: String? = nil,
        seconds: Double? = nil
    ) {
        self.id = UUID().uuidString
        self.type = type
        self.channelQuery = channelQuery
        self.channelId = channelId
        self.query = query
        self.audioOnly = audioOnly
        self.videoId = videoId
        self.title = title
        self.seconds = seconds
        self.createdAtMs = Int64(Date().timeIntervalSince1970 * 1000)
    }
}

extension FlowWidgetCommandPayload {
    /// Whether sound follows, so that silence may play until it does. The rest must not stop another app's sound.
    var startsPlayback: Bool {
        !["pause", "skipBy", "nextTrack", "previousTrack", "toggleShuffle", "toggleLike"].contains(type)
    }
}

#if !FLOW_WIDGET_EXTENSION
/// In FlowCarPlayBridge.m, which is linked into the app only.
@_silgen_name("flow_carplay_stay_awake")
private func flowStayAwake(willPlay: ObjCBool)

@_silgen_name("flow_carplay_steer_audio")
private func flowSteerAudio(_ type: UnsafePointer<CChar>, _ seconds: Double) -> ObjCBool
#endif

public enum FlowWidgetStore {
    private static let baseAppGroupID =
        (Bundle.main.object(forInfoDictionaryKey: "FlowAppGroup") as? String) ?? FlowCarPlayConstants.defaultAppGroupID

    /// The groups this copy may be signed for. AltStore and SideStore append the team to the group and list
    /// it in `ALTAppGroups`; iLoader makes one of its own that only the provisioning profile names.
    private static func appGroupCandidates() -> [String] {
        let listed = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
        let signed = provisionedAppGroups()
        let ours = (listed + signed).filter { $0.hasPrefix(baseAppGroupID) }
        return ours + [baseAppGroupID] + signed
    }

    /// The app groups in the profile the app was signed with: a property list inside a signed envelope.
    private static func provisionedAppGroups() -> [String] {
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let data = try? Data(contentsOf: url),
              let start = data.range(of: Data("<?xml".utf8)),
              let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
              let plist = try? PropertyListSerialization.propertyList(
                  from: data.subdata(in: start.lowerBound..<end.upperBound), format: nil
              ) as? [String: Any],
              let entitlements = plist["Entitlements"] as? [String: Any]
        else { return [] }
        return entitlements["com.apple.security.application-groups"] as? [String] ?? []
    }

    /// Resolved once: the signature cannot change while the process runs.
    private static let groupContainer: URL? = {
        for group in appGroupCandidates() {
            if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) { return url }
        }
        return nil
    }()

    private static let container: URL? = {
        if let groupContainer { return groupContainer }
        // Signed without any app group: Siri still works, because its intents run in the app itself.
        let fm = FileManager.default
        guard let url = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("FlowCarPlayShared", isDirectory: true)
        else { return nil }
        try? fm.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    public static func sharedContainerURL() -> URL? { container }

    public static var sharesWithWidgets: Bool { groupContainer != nil }

    public static func readSnapshot() -> FlowWidgetSnapshot {
        guard let dir = sharedContainerURL() else { return .empty }
        let fileURL = dir.appendingPathComponent(FlowCarPlayConstants.snapshotFileName)
        guard FileManager.default.fileExists(atPath: fileURL.path) else { return .empty }

        var loaded: FlowWidgetSnapshot?
        let coordinator = NSFileCoordinator(filePresenter: nil)
        var coordError: NSError?
        coordinator.coordinate(readingItemAt: fileURL, options: [], error: &coordError) { url in
            if let data = try? Data(contentsOf: url) {
                loaded = try? JSONDecoder().decode(FlowWidgetSnapshot.self, from: data)
            }
        }
        return loaded ?? .empty
    }

    public static func loadArtworkImage(for snapshot: FlowWidgetSnapshot) -> UIImage? {
        loadArtworkImage(named: snapshot.artworkFilename)
    }

    public static func loadArtworkImage(named filename: String?) -> UIImage? {
        guard let filename,
              !filename.isEmpty,
              let dir = sharedContainerURL()
        else { return nil }
        let fileURL = dir
            .appendingPathComponent(FlowCarPlayConstants.artworkDirectoryName, isDirectory: true)
            .appendingPathComponent(filename)
        guard let data = try? Data(contentsOf: fileURL) else { return nil }
        return UIImage(data: data)
    }

    public static func enqueueCommand(_ command: FlowWidgetCommandPayload) {
        guard let dir = sharedContainerURL() else { return }
        let fileURL = dir.appendingPathComponent(FlowCarPlayConstants.commandsFileName)
        let coordinator = NSFileCoordinator(filePresenter: nil)
        var coordError: NSError?
        coordinator.coordinate(writingItemAt: fileURL, options: .forReplacing, error: &coordError) { url in
            var queue: [FlowWidgetCommandPayload] = []
            if let existing = try? Data(contentsOf: url),
               let decoded = try? JSONDecoder().decode([FlowWidgetCommandPayload].self, from: existing)
            {
                queue = decoded
            }
            // Keep only recent unprocessed commands to bound queue size if app was never opened.
            let cutoff = command.createdAtMs - 120_000
            queue.removeAll { $0.createdAtMs < cutoff }
            queue.append(command)
            if let encoded = try? JSONEncoder().encode(queue) {
                try? encoded.write(to: url, options: .atomic)
            }
        }
        postDarwinCommandNotification()
    }

    /// Hands the command to the app and waits until it is carried out. The wait keeps an app that iOS
    /// started only for this intent alive, and WidgetKit redraws the widget right after it returns.
    public static func perform(_ command: FlowWidgetCommandPayload, timeout: TimeInterval = 20) async {
        #if !FLOW_WIDGET_EXTENSION
        if await MainActor.run(body: { flowSteerAudio(command.type, command.seconds ?? 0).boolValue }) { return }
        flowStayAwake(willPlay: ObjCBool(command.startsPlayback))
        #endif
        enqueueCommand(command)
        guard Bundle.main.bundleURL.pathExtension != "appex",
              let handled = sharedContainerURL()?.appendingPathComponent(FlowCarPlayConstants.handledFileName)
        else { return }
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if (try? String(contentsOf: handled, encoding: .utf8)) == command.id { return }
            try? await Task.sleep(nanoseconds: 150_000_000)
        }
    }

    public static func postDarwinCommandNotification() {
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let name = CFNotificationName(FlowCarPlayConstants.darwinCommandNotification as CFString)
        CFNotificationCenterPostNotification(center, name, nil, nil, true)
    }
}

/// What `FlowCarPlayBridge.m` needs from Swift, found with `NSClassFromString` so no header is shared.
@objc(FlowWidgetReloader)
public final class FlowWidgetReloader: NSObject {
    @objc public static func reloadAll() {
        WidgetCenter.shared.reloadAllTimelines()
    }

    @objc public static func sharedContainerPath() -> String? {
        FlowWidgetStore.sharedContainerURL()?.path
    }

    @objc public static func sharesWithWidgets() -> Bool {
        FlowWidgetStore.sharesWithWidgets
    }

    /// The kinds of the widgets the person has added.
    @objc public static func installedKinds(_ completion: @escaping ([String]) -> Void) {
        WidgetCenter.shared.getCurrentConfigurations { result in
            completion((try? result.get())?.map(\.kind) ?? [])
        }
    }
}
