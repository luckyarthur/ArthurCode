import SwiftUI

enum Palette {
    static let background = Color(red: 0.043, green: 0.027, blue: 0.075)
    static let surface = Color.white.opacity(0.06)
    static let surfaceStrong = Color.white.opacity(0.12)
    static let stroke = Color.white.opacity(0.10)
    static let accent = Color(red: 1.0, green: 0.373, blue: 0.635)
    static let accentAlt = Color(red: 0.486, green: 0.361, blue: 1.0)
    static let text = Color.white
    static let textSecondary = Color.white.opacity(0.58)
    static let textFaint = Color.white.opacity(0.26)

    static let accentGradient = LinearGradient(colors: [accentAlt, accent],
                                               startPoint: .topLeading,
                                               endPoint: .bottomTrailing)
}

/// The dark gradient backdrop shared by every screen.
struct BackdropView: View {
    var body: some View {
        ZStack {
            Palette.background
            Circle()
                .fill(Palette.accentAlt.opacity(0.35))
                .frame(width: 420, height: 420)
                .blur(radius: 140)
                .offset(x: -140, y: -260)
            Circle()
                .fill(Palette.accent.opacity(0.28))
                .frame(width: 460, height: 460)
                .blur(radius: 160)
                .offset(x: 160, y: 300)
        }
        .ignoresSafeArea()
    }
}

/// A soft translucent panel — the app's one container style.
struct CardBackground: ViewModifier {
    var cornerRadius: CGFloat = 22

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
    func card(cornerRadius: CGFloat = 22) -> some View {
        modifier(CardBackground(cornerRadius: cornerRadius))
    }
}

func clockLabel(_ seconds: Double) -> String {
    guard seconds.isFinite, seconds >= 0 else { return "0:00" }
    let total = Int(seconds.rounded())
    return String(format: "%d:%02d", total / 60, total % 60)
}
