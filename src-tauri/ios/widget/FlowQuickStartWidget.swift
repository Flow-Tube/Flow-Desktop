// Four starting points: videos in red on top, music below.

import SwiftUI
import WidgetKit

struct QuickStartWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FlowQuickStartWidget", provider: FlowProvider()) { _ in
            QuickStartView().flowContainer()
        }
        .configurationDisplayName(flowText(de: "Schnellstart", en: "Quick Start"))
        .description(flowText(de: "Startet Videos als Audio und deine Musik.", en: "Starts videos as audio, and your music."))
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}

private struct QuickStartView: View {
    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 6) {
                TileButton(
                    intent: PlaySubscriptionsIntent(), symbol: "play.rectangle.on.rectangle.fill",
                    title: flowText(de: "Abos", en: "New"), fill: .red
                )
                TileButton(
                    intent: PlayWatchLaterIntent(), symbol: "clock.fill",
                    title: flowText(de: "Später", en: "Later"), fill: .red
                )
            }
            HStack(spacing: 6) {
                TileButton(intent: PlayDailyMixIntent(), symbol: "waveform", title: "Daily Mix", fill: .quiet)
                TileButton(
                    intent: PlayLikedSongsIntent(), symbol: "heart.fill",
                    title: flowText(de: "Favoriten", en: "Liked"), fill: .quiet
                )
            }
        }
        .padding(10)
    }
}
