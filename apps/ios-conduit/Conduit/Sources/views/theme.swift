import SwiftUI

enum Palette {
    static let background = Color(red: 0.035, green: 0.043, blue: 0.070)
    static let surface = Color.white.opacity(0.06)
    static let surfaceStrong = Color.white.opacity(0.12)
    static let stroke = Color.white.opacity(0.10)
    static let accent = Color(red: 0.235, green: 0.784, blue: 0.667)
    static let accentAlt = Color(red: 0.322, green: 0.502, blue: 1.0)
    static let danger = Color(red: 1.0, green: 0.373, blue: 0.408)
    static let warning = Color(red: 1.0, green: 0.729, blue: 0.302)
    static let text = Color.white
    static let textSecondary = Color.white.opacity(0.58)
    static let textFaint = Color.white.opacity(0.26)

    static let accentGradient = LinearGradient(colors: [accentAlt, accent],
                                               startPoint: .topLeading,
                                               endPoint: .bottomTrailing)
}

struct BackdropView: View {
    var body: some View {
        ZStack {
            Palette.background
            Circle()
                .fill(Palette.accentAlt.opacity(0.30))
                .frame(width: 420, height: 420)
                .blur(radius: 150)
                .offset(x: -150, y: -280)
            Circle()
                .fill(Palette.accent.opacity(0.22))
                .frame(width: 460, height: 460)
                .blur(radius: 170)
                .offset(x: 170, y: 320)
        }
        .ignoresSafeArea()
    }
}

struct CardBackground: ViewModifier {
    var cornerRadius: CGFloat = 20

    func body(content: Content) -> some View {
        content
            .background(Palette.surface, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .stroke(Palette.stroke, lineWidth: 1)
            )
    }
}

extension View {
    func card(cornerRadius: CGFloat = 20) -> some View {
        modifier(CardBackground(cornerRadius: cornerRadius))
    }

    /// A list that keeps the app's backdrop instead of the system grey.
    func plainListStyling() -> some View {
        scrollContentBackground(.hidden)
            .background(Color.clear)
    }
}

/// Colour for a latency figure — the one place a number becomes a judgement.
func latencyColor(_ milliseconds: Int?) -> Color {
    guard let milliseconds else { return Palette.textFaint }
    switch milliseconds {
    case ..<150: return Palette.accent
    case ..<400: return Palette.warning
    default: return Palette.danger
    }
}

func latencyLabel(_ milliseconds: Int?) -> String {
    guard let milliseconds else { return "—" }
    return "\(milliseconds) ms"
}
