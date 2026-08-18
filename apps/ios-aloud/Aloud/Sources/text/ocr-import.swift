import Foundation
import UIKit
import Vision

/// Photograph → text, via Vision's text recogniser.
///
/// The ordering is the part worth getting right: `VNRecognizedTextObservation`s
/// come back in no particular order, and reading them as they arrive shuffles a
/// page into nonsense. Sorting by line and then by column is what makes the
/// audio follow the page.
enum OCRImporter {
    static func text(from image: UIImage) async throws -> String {
        guard let cgImage = image.cgImage else { throw ImportError.noText }

        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        request.recognitionLanguages = Locale.preferredLanguages.map {
            Locale(identifier: $0).language.languageCode?.identifier ?? "en"
        }

        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: image.cgOrientation, options: [:])
        try handler.perform([request])

        let observations = request.results ?? []
        guard !observations.isEmpty else { throw ImportError.noText }

        // Vision's origin is bottom-left, so a larger y is higher on the page.
        let lines = observations
            .sorted { lhs, rhs in
                if abs(lhs.boundingBox.midY - rhs.boundingBox.midY) > 0.012 {
                    return lhs.boundingBox.midY > rhs.boundingBox.midY
                }
                return lhs.boundingBox.minX < rhs.boundingBox.minX
            }
            .compactMap { $0.topCandidates(1).first?.string }

        let text = joinWrappedLines(lines)
        guard !text.isEmpty else { throw ImportError.noText }
        return text
    }

    /// OCR gives one observation per printed line. A line that doesn't end a
    /// sentence is a wrap, not a paragraph — joining those keeps the sentence
    /// tokenizer from cutting a sentence into fragments.
    static func joinWrappedLines(_ lines: [String]) -> String {
        var out = ""
        for line in lines {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            guard !trimmed.isEmpty else { continue }
            if out.isEmpty {
                out = trimmed
            } else if out.hasSuffix("-") {
                out.removeLast()
                out += trimmed
            } else if out.last.map({ ".!?:\"”".contains($0) }) == true {
                out += "\n\n" + trimmed
            } else {
                out += " " + trimmed
            }
        }
        return out.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

extension UIImage {
    var cgOrientation: CGImagePropertyOrientation {
        switch imageOrientation {
        case .up: .up
        case .down: .down
        case .left: .left
        case .right: .right
        case .upMirrored: .upMirrored
        case .downMirrored: .downMirrored
        case .leftMirrored: .leftMirrored
        case .rightMirrored: .rightMirrored
        @unknown default: .up
        }
    }
}
