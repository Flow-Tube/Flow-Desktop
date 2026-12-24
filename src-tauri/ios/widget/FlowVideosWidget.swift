// Two videos to listen to: the one left last and the newest of the subscriptions.

import SwiftUI
import WidgetKit

struct VideosWidget: Widget {
    var body: some WidgetConfiguration {
        // src/lib/iosCarPlayBridge.ts looks for this kind before it reads the videos.
        StaticConfiguration(kind: "FlowVideosWidget", provider: FlowProvider()) { entry in
            VideosView(entry: entry).flowContainer()
        }
        .configurationDisplayName(flowText(de: "Videos hören", en: "Listen to Videos"))
        .description(
            flowText(de: "Dein angefangenes Video und das neueste aus deinen Abos.", en: "Your unfinished video and the newest of your subscriptions.")
        )
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}

private struct VideosView: View {
    let entry: FlowEntry

    var body: some View {
        let picks = entry.snapshot.videoPicks ?? []
        VStack(spacing: 6) {
            ForEach(picks) { pick in
                VideoRow(pick: pick, artwork: entry.pickArtwork[pick.id])
            }
            // Fewer than two videos to offer: the free rows start a list instead.
            if picks.count < 2 {
                TileButton(
                    intent: PlayWatchLaterIntent(), symbol: "clock.fill",
                    title: flowText(de: "Später ansehen", en: "Watch Later"), fill: .quiet
                )
            }
            if picks.isEmpty {
                TileButton(
                    intent: PlaySubscriptionsIntent(), symbol: "play.rectangle.on.rectangle.fill",
                    title: flowText(de: "Neue Videos", en: "New videos"), fill: .red
                )
            }
        }
        .padding(10)
    }
}

private struct VideoRow: View {
    let pick: FlowVideoPick
    let artwork: UIImage?

    private var isUnfinished: Bool { pick.role == "continue" }

    var body: some View {
        Button(intent: ListenToVideoIntent(pick: pick)) {
            HStack(spacing: 7) {
                Artwork(image: artwork, symbol: "play.fill", size: 38)
                    .overlay(alignment: .bottomLeading) {
                        if isUnfinished {
                            Color.flowRed.frame(width: 38 * pick.progressFraction, height: 3)
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                VStack(alignment: .leading, spacing: 1) {
                    Text(isUnfinished ? flowText(de: "Weiterhören", en: "Continue") : flowText(de: "Neu im Abo", en: "New"))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.primary.opacity(0.75))
                        .lineLimit(1)
                    Text(pick.title)
                        .font(.system(size: 12.5, weight: .semibold))
                        .lineLimit(2)
                }
                Spacer(minLength: 0)
            }
            .padding(6)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .flowSurface(.quiet, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
        }
        .buttonStyle(.plain)
    }
}
