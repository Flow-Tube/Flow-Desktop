// Lock Screen & Dynamic Island Live Activity displaying live download progress.

import ActivityKit
import SwiftUI
import WidgetKit

struct FlowDownloadLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FlowDownloadAttributes.self) { context in
            DownloadLockScreenView(state: context.state)
                .activityBackgroundTint(Color.black.opacity(0.84))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    DownloadStatusGlyph(status: context.state.status, size: 18)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if context.state.percent >= 0 && context.state.status == "downloading" {
                        Text("\(context.state.percent)%")
                            .font(.system(.subheadline, design: .monospaced).weight(.bold))
                            .foregroundStyle(.white)
                    } else if context.state.activeCount > 1 {
                        Text("+\(context.state.activeCount - 1)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                    }
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(context.state.title)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                        .foregroundStyle(.white)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 6) {
                        DownloadProgressBar(state: context.state)
                        Text(context.state.detail)
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    .padding(.top, 2)
                }
            } compactLeading: {
                DownloadStatusGlyph(status: context.state.status, size: 14)
            } compactTrailing: {
                if context.state.percent >= 0 && context.state.status == "downloading" {
                    Text("\(context.state.percent)%")
                        .font(.caption2.monospacedDigit().weight(.semibold))
                        .foregroundStyle(.white)
                } else {
                    DownloadStatusGlyph(status: context.state.status, size: 12)
                }
            } minimal: {
                DownloadStatusGlyph(status: context.state.status, size: 13)
            }
        }
    }
}

private struct DownloadLockScreenView: View {
    let state: FlowDownloadAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                DownloadStatusGlyph(status: state.status, size: 22)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(state.title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        if state.activeCount > 1 {
                            Text("+\(state.activeCount - 1)")
                                .font(.caption2.weight(.semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 1)
                                .background(Color.white.opacity(0.16), in: Capsule())
                                .foregroundStyle(.white)
                        }
                    }
                    Text(state.detail)
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.white.opacity(0.72))
                        .lineLimit(1)
                }
                Spacer(minLength: 4)
                if state.percent >= 0 && state.status == "downloading" {
                    Text("\(state.percent)%")
                        .font(.system(.subheadline, design: .monospaced).weight(.bold))
                        .foregroundStyle(.white)
                }
            }
            DownloadProgressBar(state: state)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
    }
}

private struct DownloadProgressBar: View {
    let state: FlowDownloadAttributes.ContentState

    var body: some View {
        let clamped = max(0, min(1, state.status == "completed" || state.status == "muxing" ? 1 : state.fraction))
        if state.fraction >= 0 || state.status == "completed" || state.status == "muxing" {
            ProgressView(value: clamped)
                .tint(tintColor)
        } else {
            ProgressView()
                .progressViewStyle(.linear)
                .tint(tintColor)
        }
    }

    private var tintColor: Color {
        switch state.status {
        case "completed": return .green
        case "failed": return .red
        case "paused", "waitingForNetwork": return .orange
        default: return .red
        }
    }
}

private struct DownloadStatusGlyph: View {
    let status: String
    let size: CGFloat

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: size, weight: .semibold))
            .foregroundStyle(color)
    }

    private var symbol: String {
        switch status {
        case "completed": return "checkmark.circle.fill"
        case "failed": return "exclamationmark.triangle.fill"
        case "paused": return "pause.circle.fill"
        case "waitingForNetwork": return "wifi.slash"
        default: return "arrow.down.circle.fill"
        }
    }

    private var color: Color {
        switch status {
        case "completed": return .green
        case "failed": return .red
        case "paused", "waitingForNetwork": return .orange
        default: return .red
        }
    }
}
