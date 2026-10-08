import SwiftUI

struct LogsView: View {
    @EnvironmentObject private var log: ConnectionLog

    var body: some View {
        ZStack {
            BackdropView()
            if log.entries.isEmpty {
                VStack(spacing: 12) {
                    Image(systemName: "waveform.path.ecg")
                        .font(.system(size: 40))
                        .foregroundStyle(Palette.textFaint)
                    Text("No connections yet").font(.headline).foregroundStyle(Palette.text)
                    Text("Start the engine and send traffic through 127.0.0.1 — every flow shows the rule that decided it.")
                        .font(.footnote)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(Palette.textSecondary)
                }
                .padding(32)
            } else {
                List {
                    ForEach(log.entries) { entry in
                        row(entry).listRowBackground(Palette.surface)
                    }
                }
                .plainListStyling()
            }
        }
        .navigationTitle("Log")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Clear") { log.clear() }.disabled(log.entries.isEmpty)
            }
        }
    }

    private func row(_ entry: ConnectionEntry) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Circle().fill(color(entry.status)).frame(width: 7, height: 7)
                Text(entry.target)
                    .font(.system(.footnote, design: .monospaced))
                    .foregroundStyle(Palette.text)
                    .lineLimit(1)
                Spacer()
                Text(entry.policy)
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(Palette.accent)
            }
            HStack(spacing: 8) {
                Text(entry.reason).font(.caption2).foregroundStyle(Palette.textSecondary)
                Spacer()
                Text("↑ \(byteLabel(entry.uploaded))  ↓ \(byteLabel(entry.downloaded))")
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(Palette.textFaint)
            }
            if let detail = entry.detail {
                Text(detail).font(.caption2).foregroundStyle(Palette.danger)
            }
        }
        .padding(.vertical, 2)
    }

    private func color(_ status: ConnectionEntry.Status) -> Color {
        switch status {
        case .active: return Palette.accent
        case .closed: return Palette.textFaint
        case .rejected: return Palette.warning
        case .failed: return Palette.danger
        }
    }
}
