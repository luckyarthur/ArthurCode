import SwiftUI

/// Every colour in the app, named by role. Reading is the whole point here, so
/// the palette is warm and low-contrast around the text, and saves saturation
/// for the two things that must be found instantly: the word being spoken and
/// the play button.
enum Theme {
    static let background = Color(red: 0.059, green: 0.067, blue: 0.078)
    static let surface = Color(red: 0.106, green: 0.114, blue: 0.129)
    static let surfaceRaised = Color(red: 0.145, green: 0.157, blue: 0.176)
    static let accent = Color(red: 0.976, green: 0.686, blue: 0.290)

    static let text = Color(red: 0.925, green: 0.918, blue: 0.898)
    static let textDim = Color(red: 0.596, green: 0.596, blue: 0.612)
    static let textFaint = Color(red: 0.404, green: 0.412, blue: 0.435)

    /// The word being spoken. Solid, not a tint — at 4× it is on screen for
    /// under a tenth of a second and has to register in peripheral vision.
    static let wordHighlight = Color(red: 0.976, green: 0.686, blue: 0.290)
    static let wordHighlightText = Color(red: 0.075, green: 0.067, blue: 0.055)
    /// The sentence around it, so the eye can find its place after looking away.
    static let sentenceHighlight = Color(red: 0.976, green: 0.686, blue: 0.290).opacity(0.13)

    static let danger = Color(red: 0.902, green: 0.376, blue: 0.353)
    static let separator = Color.white.opacity(0.08)
}

extension View {
    func cardBackground() -> some View {
        background(Theme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}
