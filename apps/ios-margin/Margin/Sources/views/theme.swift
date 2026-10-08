import SwiftUI

/// Every colour in the app, named by role. A journal is mostly a blank page, so
/// the palette stays out of the way and saves its one saturated colour for the
/// only thing that is not yours: text the model wrote.
enum Theme {
    static let background = Color(red: 0.071, green: 0.067, blue: 0.063)
    static let surface = Color(red: 0.118, green: 0.110, blue: 0.102)
    static let surfaceRaised = Color(red: 0.161, green: 0.153, blue: 0.141)
    static let accent = Color(red: 0.549, green: 0.694, blue: 0.612)

    static let text = Color(red: 0.925, green: 0.914, blue: 0.890)
    static let textDim = Color(red: 0.596, green: 0.584, blue: 0.561)
    static let textFaint = Color(red: 0.404, green: 0.396, blue: 0.376)

    /// Anything the model produced is tinted. The user should never have to
    /// wonder which sentences are theirs — in a journal that distinction is the
    /// difference between a record and a fabrication.
    static let generated = Color(red: 0.549, green: 0.694, blue: 0.612)
    static let generatedBackground = Color(red: 0.549, green: 0.694, blue: 0.612).opacity(0.10)

    static let danger = Color(red: 0.878, green: 0.443, blue: 0.396)
    static let warning = Color(red: 0.906, green: 0.729, blue: 0.400)
    static let separator = Color.white.opacity(0.08)
}

extension View {
    func cardBackground() -> some View {
        background(Theme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}
