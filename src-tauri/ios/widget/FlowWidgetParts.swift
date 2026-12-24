// What the widgets share. Fills are plain and opaque enough to read at a glance: in CarPlay the system
// removes the background and puts its own glass behind the widget.

import AppIntents
import SwiftUI
import WidgetKit

extension Color {
    static let flowRed = Color(red: 0.85, green: 0, blue: 0)
}

enum FlowFill {
    /// Red marks videos and the main button, `quiet` everything else.
    case red, quiet
}

/// A button's surface. Tinted Home Screens paint every opaque colour alike, so red becomes a stronger
/// see-through fill there, or its symbol would vanish.
private struct FlowSurface<S: InsettableShape>: ViewModifier {
    @Environment(\.widgetRenderingMode) private var renderingMode
    let fill: FlowFill
    let shape: S

    func body(content: Content) -> some View {
        let red = fill == .red && renderingMode == .fullColor
        content
            .foregroundStyle(red ? AnyShapeStyle(.white) : AnyShapeStyle(.primary))
            .background(red ? AnyShapeStyle(Color.flowRed) : AnyShapeStyle(.primary.opacity(fill == .red ? 0.3 : 0.14)), in: shape)
    }
}

extension View {
    func flowSurface(_ fill: FlowFill, in shape: some InsettableShape) -> some View {
        modifier(FlowSurface(fill: fill, shape: shape))
    }

    func flowContainer() -> some View {
        containerBackground(for: .widget) { Color(uiColor: .secondarySystemGroupedBackground) }
    }
}

struct RoundButton<I: AppIntent>: View {
    let intent: I
    let symbol: String
    let label: String
    var fill = FlowFill.quiet
    var size: CGFloat = 40

    var body: some View {
        Button(intent: intent) {
            Image(systemName: symbol)
                .font(.system(size: size * 0.45, weight: .semibold))
                .frame(width: size, height: size)
                .flowSurface(fill, in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

struct TileButton<I: AppIntent>: View {
    let intent: I
    let symbol: String
    let title: String
    let fill: FlowFill

    var body: some View {
        Button(intent: intent) {
            VStack(spacing: 5) {
                Image(systemName: symbol)
                    .font(.system(size: 24, weight: .semibold))
                    .frame(height: 28)
                Text(title)
                    .font(.system(size: 12.5, weight: .semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .padding(.horizontal, 4)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .flowSurface(fill, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
        }
        .buttonStyle(.plain)
    }
}

/// A square cut from the middle of the picture; video thumbnails are 16:9.
struct Artwork: View {
    let image: UIImage?
    let symbol: String
    let size: CGFloat

    var body: some View {
        Group {
            if let image {
                fullColor(Image(uiImage: image).resizable())
                    .aspectRatio(contentMode: .fill)
            } else {
                Image(systemName: symbol)
                    .font(.system(size: size * 0.42, weight: .semibold))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.primary.opacity(0.14))
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .accessibilityHidden(true)
    }

    /// Keeps the picture's own colours on a tinted Home Screen.
    @ViewBuilder
    private func fullColor(_ image: Image) -> some View {
        if #available(iOS 18.0, *) {
            image.widgetAccentedRenderingMode(.fullColor)
        } else {
            image
        }
    }
}
