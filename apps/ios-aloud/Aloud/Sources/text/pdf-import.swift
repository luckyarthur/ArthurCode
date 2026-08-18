import Foundation
import PDFKit

/// PDF → plain text.
///
/// `PDFDocument.string` is fine for a born-digital PDF and returns nothing for a
/// scan, which is the split that matters: if a page has no text layer it is an
/// image, and the answer is OCR, not a better parser. The caller is told which
/// case it hit so it can offer the scan path instead of an empty document.
enum PDFImporter {
    static func text(from url: URL) throws -> (title: String, text: String, pages: Int) {
        let needsRelease = url.startAccessingSecurityScopedResource()
        defer { if needsRelease { url.stopAccessingSecurityScopedResource() } }

        guard let pdf = PDFDocument(url: url) else { throw ImportError.notAPDF }

        var pieces: [String] = []
        for index in 0 ..< pdf.pageCount {
            guard let page = pdf.page(at: index), let text = page.string else { continue }
            pieces.append(clean(text))
        }
        let text = pieces.filter { !$0.isEmpty }.joined(separator: "\n\n")
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw ImportError.noText }

        let title = (pdf.documentAttributes?[PDFDocumentAttribute.titleAttribute] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return (
            title?.isEmpty == false ? title! : url.deletingPathExtension().lastPathComponent,
            text,
            pdf.pageCount
        )
    }

    /// PDF text extraction hard-wraps at the column width and hyphenates across
    /// lines. Left alone, the sentence tokenizer sees "sen-\ntence" as two
    /// words, and every mark after it is off — so rejoin before tokenizing.
    static func clean(_ raw: String) -> String {
        var text = raw.replacingOccurrences(of: "\r\n", with: "\n")
        text = text.replacingOccurrences(of: "-\n(\\p{Ll})", with: "$1", options: .regularExpression)
        text = text.replacingOccurrences(of: "(\\S)\n(\\p{Ll})", with: "$1 $2", options: .regularExpression)
        return ArticleExtractor.normalise(text)
    }
}
