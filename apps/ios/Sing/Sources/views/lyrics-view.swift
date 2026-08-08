import SwiftUI

/// The scrolling lyric sheet: the line being sung sits centred and bright, its
/// words filling in as the playhead passes them.
struct LyricsView: View {
    let song: Song
    let time: Double
    let isRunning: Bool

    private var focusIndex: Int { song.focusIndex(at: time) }
    private var activeIndex: Int? { song.activeIndex(at: time) }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.vertical, showsIndicators: false) {
                VStack(spacing: 30) {
                    countInView
                        .id("countIn")
                    ForEach(Array(song.lines.enumerated()), id: \.offset) { index, line in
                        LyricLineView(line: line,
                                      time: time,
                                      isActive: index == activeIndex,
                                      isFocused: index == focusIndex,
                                      isPast: time > line.end && index != activeIndex)
                            .id(index)
                    }
                    Color.clear.frame(height: 40)
                }
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 26)
                .padding(.vertical, 120)
            }
            .mask(
                LinearGradient(stops: [.init(color: .clear, location: 0),
                                       .init(color: .black, location: 0.16),
                                       .init(color: .black, location: 0.84),
                                       .init(color: .clear, location: 1)],
                               startPoint: .top, endPoint: .bottom)
            )
            .onChange(of: focusIndex) { _, index in
                withAnimation(.easeInOut(duration: 0.45)) {
                    proxy.scrollTo(index, anchor: .center)
                }
            }
            .onChange(of: isRunning) { _, running in
                if !running {
                    withAnimation(.easeInOut(duration: 0.3)) {
                        proxy.scrollTo("countIn", anchor: .center)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var countInView: some View {
        let first = song.lines.first?.start ?? 0
        let remaining = max(first - time, 0)
        if isRunning, remaining > 0.4 {
            VStack(spacing: 10) {
                Text("Get ready")
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                    .foregroundStyle(Palette.textSecondary)
                Text("\(Int(remaining.rounded(.up)))")
                    .font(.system(size: 46, weight: .bold, design: .rounded))
                    .foregroundStyle(Palette.accent)
                    .contentTransition(.numericText())
                    .animation(.easeOut(duration: 0.2), value: Int(remaining.rounded(.up)))
            }
            .frame(maxWidth: .infinity)
            .padding(.bottom, 4)
        } else if !isRunning {
            VStack(spacing: 8) {
                Text(song.title)
                    .font(.system(size: 22, weight: .bold, design: .rounded))
                    .foregroundStyle(Palette.text)
                Text("Tap the button below to start singing")
                    .font(.system(size: 14, weight: .medium, design: .rounded))
                    .foregroundStyle(Palette.textSecondary)
            }
            .frame(maxWidth: .infinity)
        }
    }
}

private struct LyricLineView: View {
    let line: LyricLine
    let time: Double
    let isActive: Bool
    let isFocused: Bool
    let isPast: Bool

    var body: some View {
        FlowLayout(spacing: 9, lineSpacing: 6) {
            ForEach(Array(line.words.enumerated()), id: \.offset) { _, word in
                Text(word.text)
                    .font(.system(size: isFocused ? 27 : 21,
                                  weight: isFocused ? .bold : .semibold,
                                  design: .rounded))
                    .foregroundStyle(color(for: word))
            }
        }
        .multilineTextAlignment(.center)
        .opacity(isFocused ? 1 : (isPast ? 0.32 : 0.5))
        .scaleEffect(isFocused ? 1 : 0.96)
        .animation(.easeInOut(duration: 0.35), value: isFocused)
    }

    private func color(for word: LyricWord) -> Color {
        guard isActive else { return isFocused ? Palette.text : Palette.textSecondary }
        if time >= word.end { return Palette.accent }
        if time >= word.start { return Palette.accent.opacity(0.85) }
        return Palette.text
    }
}

/// Wraps words onto as many lines as they need — `HStack` would clip a long
/// lyric line, and `Text` concatenation can't colour words independently.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8
    var lineSpacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        let rows = layout(subviews: subviews, maxWidth: maxWidth)
        let height = rows.reduce(0) { $0 + $1.height } + lineSpacing * CGFloat(max(rows.count - 1, 0))
        let width = rows.map(\.width).max() ?? 0
        return CGSize(width: min(width, maxWidth), height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let rows = layout(subviews: subviews, maxWidth: bounds.width)
        var y = bounds.minY
        for row in rows {
            var x = bounds.minX + (bounds.width - row.width) / 2
            for item in row.items {
                let size = subviews[item].sizeThatFits(.unspecified)
                subviews[item].place(at: CGPoint(x: x, y: y + (row.height - size.height) / 2),
                                     proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + lineSpacing
        }
    }

    private struct Row {
        var items: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func layout(subviews: Subviews, maxWidth: CGFloat) -> [Row] {
        var rows: [Row] = []
        var row = Row()
        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(.unspecified)
            let added = row.items.isEmpty ? size.width : row.width + spacing + size.width
            if !row.items.isEmpty, added > maxWidth {
                rows.append(row)
                row = Row()
                row.items = [index]
                row.width = size.width
                row.height = size.height
            } else {
                row.items.append(index)
                row.width = added
                row.height = max(row.height, size.height)
            }
        }
        if !row.items.isEmpty { rows.append(row) }
        return rows
    }
}
