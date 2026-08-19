import SwiftUI

/// Reading speed.
///
/// The range goes to 4.5× because that is the bar this class of app is judged
/// against, and hitting it is a property of the architecture rather than the UI:
/// the rendered engine stretches time under marks written at 1×, so nothing is
/// re-synthesised and nothing is invalidated. The live engine cannot do that,
/// and the footer says so instead of pretending the two are equivalent.
struct SpeedSheet: View {
    let controller: ReaderController

    @Environment(\.dismiss) private var dismiss

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 10), count: 4)

    var body: some View {
        NavigationStack {
            ZStack {
                Theme.background.ignoresSafeArea()

                VStack(spacing: 18) {
                    LazyVGrid(columns: columns, spacing: 10) {
                        ForEach(Speed.choices, id: \.self) { rate in
                            let isSelected = rate == controller.rate
                            Button {
                                controller.setRate(rate)
                                dismiss()
                            } label: {
                                Text(Speed.label(rate))
                                    .font(.callout.weight(isSelected ? .bold : .regular))
                                    .monospacedDigit()
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 14)
                                    .background(
                                        isSelected ? Theme.accent : Theme.surfaceRaised,
                                        in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    )
                                    .foregroundStyle(isSelected ? Theme.wordHighlightText : Theme.text)
                            }
                            .accessibilityLabel("\(Speed.label(rate)) speed")
                        }
                    }

                    Text(footer)
                        .font(.caption)
                        .foregroundStyle(Theme.textFaint)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)

                    Spacer(minLength: 0)
                }
                .padding(20)
            }
            .navigationTitle("Speed")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }.tint(Theme.accent)
                }
            }
        }
        .presentationDetents([.height(380)])
        .preferredColorScheme(.dark)
    }

    private var footer: String {
        controller.canSeek
            ? "Time is stretched under the audio and the pitch is held, so changing speed costs nothing and never re-renders."
            : "The live engine has no audio to stretch, so a change of speed restarts the current sentence."
    }
}
