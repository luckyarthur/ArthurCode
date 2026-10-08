import SwiftUI
import UIKit

/// What the app says when there is no model.
///
/// Diction degrades better than most Foundation Models apps: without the model
/// the passage is still spoken, just with the synthesiser's own normalisation
/// doing the work. So this view explains a difference in quality, not a missing
/// feature, and the copy in `ModelAvailability.Status.detail` says so.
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
