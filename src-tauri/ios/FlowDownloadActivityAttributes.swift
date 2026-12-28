// Shared Live Activity attributes for iOS download progress (Lock Screen & Dynamic Island)
// plus the main-app bridge called from Objective-C (`FlowNotifications.m`).
// Compiled into both the app target (iOS 15+, ActivityKit weak-linked) and FlowWidgetExtension (iOS 17+).

import Foundation
#if canImport(ActivityKit)
import ActivityKit

@available(iOS 16.2, *)
public struct FlowDownloadAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var title: String
        public var subtitle: String
        public var status: String
        public var fraction: Double
        public var percent: Int
        public var detail: String
        public var activeCount: Int

        public init(
            title: String,
            subtitle: String,
            status: String,
            fraction: Double,
            percent: Int,
            detail: String,
            activeCount: Int
        ) {
            self.title = title
            self.subtitle = subtitle
            self.status = status
            self.fraction = fraction
            self.percent = percent
            self.detail = detail
            self.activeCount = activeCount
        }
    }

    public let downloadId: String

    public init(downloadId: String) {
        self.downloadId = downloadId
    }
}

#if !FLOW_WIDGET_EXTENSION
@objc(FlowDownloadLiveActivityBridge)
public final class FlowDownloadLiveActivityBridge: NSObject {
    /// Updates or starts the active download Live Activity from a JSON payload.
    /// Returns `true` when ActivityKit handled the update (caller may skip local progress fallback).
    @objc public static func update(_ json: String) -> Bool {
        guard #available(iOS 16.2, *) else { return false }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        guard let data = json.data(using: .utf8),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let downloadId = dict["id"] as? String, !downloadId.isEmpty
        else { return false }

        let status = (dict["status"] as? String) ?? "downloading"
        let terminal = (dict["terminal"] as? Bool) ?? false
        let state = FlowDownloadAttributes.ContentState(
            title: (dict["title"] as? String) ?? "Flow",
            subtitle: (dict["subtitle"] as? String) ?? "",
            status: status,
            fraction: (dict["fraction"] as? Double) ?? -1,
            percent: (dict["percent"] as? Int) ?? -1,
            detail: (dict["detail"] as? String) ?? "",
            activeCount: max(1, (dict["activeCount"] as? Int) ?? 1)
        )

        let existing = Activity<FlowDownloadAttributes>.activities.first
        if terminal {
            guard let existing else { return true }
            let policy: ActivityUIDismissalPolicy = status == "cancelled"
                ? .immediate
                : .after(.now.addingTimeInterval(4))
            Task {
                await existing.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: policy)
            }
            return true
        }

        let content = ActivityContent(state: state, staleDate: .now.addingTimeInterval(300))
        if let existing {
            Task { await existing.update(content) }
            return true
        }
        do {
            _ = try Activity.request(
                attributes: FlowDownloadAttributes(downloadId: downloadId),
                content: content,
                pushType: nil
            )
            return true
        } catch {
            NSLog("Flow: download Live Activity failed: %@", error.localizedDescription)
            return false
        }
    }
}
#endif
#endif
