import SwiftUI
import UIKit

/// The reading surface.
///
/// SwiftUI's `Text` cannot answer "which word is under this finger", and
/// rebuilding an `AttributedString` for a whole document on every word would be
/// hopeless at 4×. A `UITextView` gives both: hit-testing through its layout
/// manager, and a text storage whose attributes can be edited in place, so
/// moving the highlight touches two short ranges instead of re-laying out the
/// document.
struct ReaderTextView: UIViewRepresentable {
    let text: String
    let wordRange: NSRange?
    let sentenceRange: NSRange?
    let fontSize: Double
    let autoScroll: Bool
    let onTapCharacter: (Int) -> Void

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.isEditable = false
        view.isSelectable = false
        view.backgroundColor = .clear
        view.textContainerInset = UIEdgeInsets(top: 8, left: 20, bottom: 240, right: 20)
        view.textContainer.lineFragmentPadding = 0
        view.showsVerticalScrollIndicator = true
        view.alwaysBounceVertical = true
        // VoiceOver should read this as the document it is, not as a control.
        view.accessibilityTraits = .staticText

        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.handleTap(_:)))
        view.addGestureRecognizer(tap)
        context.coordinator.textView = view
        context.coordinator.apply(text: text, fontSize: fontSize)
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.onTapCharacter = onTapCharacter
        context.coordinator.apply(text: text, fontSize: fontSize)
        context.coordinator.highlight(word: wordRange, sentence: sentenceRange, scroll: autoScroll)
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(onTapCharacter: onTapCharacter)
    }

    @MainActor
    final class Coordinator: NSObject {
        var onTapCharacter: (Int) -> Void
        weak var textView: UITextView?

        private var renderedText: String?
        private var renderedFontSize: Double = 0
        private var currentWord: NSRange?
        private var currentSentence: NSRange?

        init(onTapCharacter: @escaping (Int) -> Void) {
            self.onTapCharacter = onTapCharacter
        }

        func apply(text: String, fontSize: Double) {
            guard let textView else { return }
            guard renderedText != text || renderedFontSize != fontSize else { return }
            renderedText = text
            renderedFontSize = fontSize
            currentWord = nil
            currentSentence = nil

            let paragraph = NSMutableParagraphStyle()
            paragraph.lineSpacing = fontSize * 0.42
            paragraph.paragraphSpacing = fontSize * 0.15
            // Serif at a generous measure: this is a reading view, and the eye
            // has to be able to follow the highlight without losing the line.
            let font = UIFont(descriptor:
                UIFont.systemFont(ofSize: fontSize).fontDescriptor.withDesign(.serif)
                    ?? UIFont.systemFont(ofSize: fontSize).fontDescriptor,
                size: fontSize)

            textView.attributedText = NSAttributedString(
                string: text,
                attributes: [
                    .font: font,
                    .foregroundColor: UIColor(Theme.text),
                    .paragraphStyle: paragraph,
                ]
            )
        }

        /// Repaint only what changed. Clearing the old ranges and painting the
        /// new ones keeps this O(one sentence) however long the document is.
        func highlight(word: NSRange?, sentence: NSRange?, scroll: Bool) {
            guard let textView else { return }
            let storage = textView.textStorage
            let full = NSRange(location: 0, length: storage.length)
            guard word != currentWord || sentence != currentSentence else { return }

            storage.beginEditing()
            for range in [currentSentence, currentWord].compactMap({ $0 }) {
                guard let clipped = range.clipped(to: full) else { continue }
                storage.removeAttribute(.backgroundColor, range: clipped)
                storage.addAttribute(.foregroundColor, value: UIColor(Theme.text), range: clipped)
            }
            if let sentence, let clipped = sentence.clipped(to: full) {
                storage.addAttribute(.backgroundColor, value: UIColor(Theme.sentenceHighlight), range: clipped)
            }
            if let word, let clipped = word.clipped(to: full) {
                storage.addAttribute(.backgroundColor, value: UIColor(Theme.wordHighlight), range: clipped)
                storage.addAttribute(.foregroundColor, value: UIColor(Theme.wordHighlightText), range: clipped)
            }
            storage.endEditing()

            currentWord = word
            currentSentence = sentence
            if scroll, let sentence { keepVisible(sentence, in: textView) }
        }

        /// Follow the sentence, not the word — scrolling on every word makes the
        /// page twitch. The target keeps the line about a third of the way down,
        /// where the next lines are already visible.
        private func keepVisible(_ range: NSRange, in textView: UITextView) {
            guard let start = textView.position(from: textView.beginningOfDocument, offset: range.location),
                  let end = textView.position(from: start, offset: min(range.length, textView.textStorage.length - range.location)),
                  let textRange = textView.textRange(from: start, to: end)
            else { return }

            let rect = textView.firstRect(for: textRange)
            guard rect.origin.y.isFinite, rect.height.isFinite else { return }

            let target = rect.midY - textView.bounds.height / 3
            let maxOffset = max(0, textView.contentSize.height - textView.bounds.height)
            let offset = min(max(0, target), maxOffset)
            guard abs(offset - textView.contentOffset.y) > 12 else { return }
            UIView.animate(withDuration: 0.35, delay: 0, options: [.curveEaseInOut, .beginFromCurrentState]) {
                textView.contentOffset.y = offset
            }
        }

        @objc func handleTap(_ gesture: UITapGestureRecognizer) {
            guard let textView else { return }
            let point = gesture.location(in: textView)
            guard let position = textView.closestPosition(to: point) else { return }
            let offset = textView.offset(from: textView.beginningOfDocument, to: position)
            onTapCharacter(offset)
        }
    }
}

extension NSRange {
    func clipped(to bounds: NSRange) -> NSRange? {
        let start = max(location, bounds.location)
        let end = min(location + length, bounds.location + bounds.length)
        guard end > start else { return nil }
        return NSRange(location: start, length: end - start)
    }
}
