import SwiftUI

/// Every decision the model made, listed.
///
/// Showing the working is not a debug affordance here — it is the product. The
/// user is being told that their text will be read as something other than what
/// it says, and the only honest way to do that is to show each substitution in
/// full and let them disagree.
///
/// The discarded count at the bottom is the hallucination filter made visible:
/// proposals whose written form does not occur in the passage, dropped by
/// `AlignmentBuilder` before they could affect anything.
struct SubstitutionInspector: View {
    let passage: Passage

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(passage.substitutions, id: \.self) { form in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(form.written)
                                .font(.callout.monospaced())
                                .foregroundStyle(Theme.text)
                            HStack(spacing: 6) {
                                Image(systemName: "arrow.turn.down.right")
                                    .font(.caption2)
                                    .foregroundStyle(Theme.textFaint)
                                Text(form.spoken)
                                    .font(.callout)
                                    .foregroundStyle(Theme.substituted)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                } header: {
                    Text("Read differently")
                } footer: {
                    if passage.substitutions.isEmpty {
                        Text("The model found nothing in this passage that changes when read aloud.")
                    }
                }

                if passage.rejectedCount > 0 {
                    Section {
                        Text("\(passage.rejectedCount) proposal\(passage.rejectedCount == 1 ? "" : "s") discarded")
                            .font(.subheadline)
                            .foregroundStyle(Theme.textDim)
                    } footer: {
                        Text("""
                        The model proposed spans that do not occur in this passage \
                        character for character, so they could not be located and were \
                        dropped. A few is normal. A lot means the passage is being split \
                        somewhere awkward.
                        """)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("The working")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}
