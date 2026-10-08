import SwiftUI
import UIKit

/// What the app looks like when there is no model.
///
/// This is not an error screen. On an ineligible device it is a permanent part
/// of the app, seen by everyone holding an iPhone older than the 15 Pro, and it
/// has to read as an explanation of a boundary rather than as a failure. The
/// journal behind it works completely.
struct UnavailableView: View {
    let status: ModelAvailability.Status
    var compact = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(status.headline, systemImage: symbol)
                .font(compact ? .subheadline.weight(.semibold) : .headline)
                .foregroundStyle(Theme.text)

            Text(status.detail)
                .font(compact ? .caption : .subheadline)
                .foregroundStyle(Theme.textDim)
                .fixedSize(horizontal: false, vertical: true)

            if status.offersSettings, let url = URL(string: UIApplication.openSettingsURLString) {
                Link("Open Settings", destination: url)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.accent)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(compact ? 14 : 20)
        .cardBackground()
    }

    private var symbol: String {
        switch status {
        case .available: "checkmark.circle"
        case .deviceNotEligible: "iphone.slash"
        case .notEnabled: "gearshape"
        case .notReady: "arrow.down.circle"
        case .unknown: "questionmark.circle"
        }
    }
}
