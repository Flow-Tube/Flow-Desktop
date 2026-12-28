// Flow's widgets for CarPlay, the Home Screen and StandBy. All three are `systemSmall`, the one size
// CarPlay shows. The data comes from FlowCarPlayShared.swift, the buttons from FlowAppIntents.swift.

import SwiftUI
import WidgetKit

@main
struct FlowWidgetBundle: WidgetBundle {
    var body: some Widget {
        PlaybackWidget()
        QuickStartWidget()
        VideosWidget()
        FlowDownloadLiveActivity()
    }
}

struct FlowEntry: TimelineEntry {
    let date: Date
    let snapshot: FlowWidgetSnapshot
    var artwork: UIImage?
    var pickArtwork: [String: UIImage] = [:]
    /// The track must have ended by now, and the app has not said what came after it.
    var ranOut = false

    var isPlaying: Bool { snapshot.isPlaying && !ranOut }
}

/// Every widget shows the snapshot the app wrote last; the app reloads them when it changes.
struct FlowProvider: TimelineProvider {
    func placeholder(in context: Context) -> FlowEntry {
        FlowEntry(date: .now, snapshot: .sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (FlowEntry) -> Void) {
        let entry = currentEntry()
        let empty = entry.snapshot.kind == .none && (entry.snapshot.videoPicks ?? []).isEmpty
        completion(context.isPreview && empty ? placeholder(in: context) : entry)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FlowEntry>) -> Void) {
        let entry = currentEntry()
        var entries = [entry]
        if entry.isPlaying, let end = entry.snapshot.playbackInterval?.upperBound, end > entry.date {
            entries.append(
                FlowEntry(date: end, snapshot: entry.snapshot, artwork: entry.artwork, pickArtwork: entry.pickArtwork, ranOut: true)
            )
        }
        completion(Timeline(entries: entries, policy: .never))
    }

    private func currentEntry() -> FlowEntry {
        let snapshot = FlowWidgetStore.readSnapshot()
        var pickArtwork: [String: UIImage] = [:]
        for pick in snapshot.videoPicks ?? [] {
            pickArtwork[pick.id] = FlowWidgetStore.loadArtworkImage(named: pick.artworkFilename)
        }
        let ended = snapshot.playbackInterval.map { $0.upperBound <= .now } ?? false
        return FlowEntry(
            date: .now,
            snapshot: snapshot,
            artwork: FlowWidgetStore.loadArtworkImage(named: snapshot.artworkFilename),
            pickArtwork: pickArtwork,
            ranOut: ended
        )
    }
}

extension FlowWidgetSnapshot {
    /// From when to when the track plays if nobody stops it; the progress bar runs along it by itself.
    var playbackInterval: ClosedRange<Date>? {
        guard isPlaying, durationSeconds > 0 else { return nil }
        let rate = max(playbackRate ?? 1, 0.25)
        let start = Date(timeIntervalSince1970: Double(updatedAtMs) / 1000 - elapsedSeconds / rate)
        return start...start.addingTimeInterval(durationSeconds / rate)
    }

    /// For the widget gallery, before anything was played.
    static let sample = FlowWidgetSnapshot(
        version: 1,
        kind: .audioVideo,
        itemId: nil,
        title: flowText(de: "Dein Video", en: "Your video"),
        subtitle: flowText(de: "Kanal", en: "Channel"),
        album: nil,
        isPlaying: false,
        audioOnly: true,
        isLiked: false,
        shuffleEnabled: false,
        canGoNext: true,
        canGoPrevious: true,
        elapsedSeconds: 60,
        durationSeconds: 100,
        updatedAtMs: 0,
        artworkFilename: nil,
        quickPicks: [],
        subscribedChannels: [],
        videoPicks: [
            FlowVideoPick(
                role: "continue", videoId: "sample-1", title: flowText(de: "Angefangenes Video", en: "Unfinished video"),
                channelName: "", progressFraction: 0.6, artworkFilename: nil
            ),
            FlowVideoPick(
                role: "latest", videoId: "sample-2", title: flowText(de: "Neues Video", en: "New video"),
                channelName: "", progressFraction: 0, artworkFilename: nil
            ),
        ],
        playbackRate: 1,
        isLoading: false,
        notice: nil
    )
}

/// The widgets speak German or English, like the intents do.
func flowText(de german: String, en english: String) -> String {
    Locale.preferredLanguages.first?.hasPrefix("de") == true ? german : english
}
