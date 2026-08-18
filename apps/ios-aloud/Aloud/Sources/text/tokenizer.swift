import Foundation
import NaturalLanguage

/// Splits a document into the sentences and words that speech marks are hung on.
///
/// This runs *before* any audio exists: it produces the character ranges, and an
/// engine fills in the times. Keeping the split here means both engines — and a
/// hypothetical remote one — agree on what "word 41" refers to.
enum Tokenizer {
    /// Sentence ranges over the UTF-16 view of `text`, each carrying its words.
    static func chunks(of text: String) -> [SpeechChunk] {
        guard !text.isEmpty else { return [] }
        var result: [SpeechChunk] = []

        let sentenceTokenizer = NLTokenizer(unit: .sentence)
        sentenceTokenizer.string = text
        sentenceTokenizer.enumerateTokens(in: text.startIndex ..< text.endIndex) { range, _ in
            let sentence = String(text[range])
            guard !sentence.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return true }
            let start = utf16Offset(of: range.lowerBound, in: text)
            let end = utf16Offset(of: range.upperBound, in: text)
            result.append(
                SpeechChunk(
                    start: start,
                    end: end,
                    startTime: 0,
                    endTime: 0,
                    value: sentence,
                    chunks: words(in: sentence, offsetBy: start)
                )
            )
            return true
        }
        return result
    }

    private static func words(in sentence: String, offsetBy base: Int) -> [SpeechMark] {
        var marks: [SpeechMark] = []
        let tokenizer = NLTokenizer(unit: .word)
        tokenizer.string = sentence
        tokenizer.enumerateTokens(in: sentence.startIndex ..< sentence.endIndex) { range, _ in
            let value = String(sentence[range])
            guard !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return true }
            marks.append(
                SpeechMark(
                    start: base + utf16Offset(of: range.lowerBound, in: sentence),
                    end: base + utf16Offset(of: range.upperBound, in: sentence),
                    startTime: 0,
                    endTime: 0,
                    value: value
                )
            )
            return true
        }
        return marks
    }

    /// `AVSpeechSynthesizer` reports ranges as `NSRange`, so every offset in the
    /// pipeline is a UTF-16 offset. Converting once, here, is what keeps emoji
    /// and accented text from sliding the highlight off by a character.
    static func utf16Offset(of index: String.Index, in text: String) -> Int {
        text.utf16.distance(from: text.utf16.startIndex, to: index.samePosition(in: text.utf16) ?? text.utf16.startIndex)
    }

    /// The document's language, as a bare code like "en" or "zh".
    ///
    /// This is what stops an English article being read by whichever voice the
    /// device's own language happens to select. Detection is on the text, not
    /// the locale, because the two are routinely different — the whole point of
    /// a reading app is foreign material.
    static func detectLanguage(of text: String) -> String? {
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(String(text.prefix(2000)))
        guard let language = recognizer.dominantLanguage else { return nil }
        let hypotheses = recognizer.languageHypotheses(withMaximum: 1)
        // Below about even odds the guess is worth less than the default voice.
        guard (hypotheses[language] ?? 0) > 0.5 else { return nil }
        return language.rawValue
    }

    static func wordCount(of text: String) -> Int {
        let tokenizer = NLTokenizer(unit: .word)
        tokenizer.string = text
        var count = 0
        tokenizer.enumerateTokens(in: text.startIndex ..< text.endIndex) { _, _ in
            count += 1
            return true
        }
        return count
    }
}
