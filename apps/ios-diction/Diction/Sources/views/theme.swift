import SwiftUI

/// Every colour in the app, named by role.
///
/// Two roles carry the whole idea: `spoken` marks the word being read right now,
/// and `substituted` marks text the model decided to read differently. Both are
/// drawn over the user's original text, never over the rewritten version — so
/// the palette has to keep them distinguishable when they overlap, which they
/// do every time the voice reaches a substitution.
enum Theme {
    static let background = Color(red: 0.063, green: 0.071, blue: 0.086)
    static let surface = Color(red: 0.110, green: 0.118, blue: 0.137)
    static let surfaceRaised = Color(red: 0.153, green: 0.161, blue: 0.184)
    static let accent = Color(red: 0.478, green: 0.686, blue: 0.937)

    static let text = Color(red: 0.918, green: 0.925, blue: 0.941)
    static let textDim = Color(red: 0.576, green: 0.596, blue: 0.639)
    static let textFaint = Color(red: 0.396, green: 0.412, blue: 0.451)

    /// The word being spoken. Solid, because it moves several times a second.
    static let spoken = Color(red: 0.478, green: 0.686, blue: 0.937)
    static let spokenText = Color(red: 0.043, green: 0.063, blue: 0.094)
    /// Text the model rewrote. An underline tint, not a fill, so the spoken
    /// highlight still reads clearly when the voice arrives at one.
    static let substituted = Color(red: 0.949, green: 0.741, blue: 0.427)
    static let substitutedBackground = Color(red: 0.949, green: 0.741, blue: 0.427).opacity(0.16)

    static let danger = Color(red: 0.898, green: 0.451, blue: 0.427)
    static let separator = Color.white.opacity(0.08)
}

extension View {
    func cardBackground() -> some View {
        background(Theme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}
