import CoreText
import Foundation

/// Words cut after a whole word, the Mac's rule (src/renderer/src/design/core/wholeWords.ts): a line too long for its
/// row ends on the last whole word that fits beside the ellipsis, never part way through one. On one line the text
/// keeps all its words and its own tail cut; the row only offers it the width of the words it shows, the ellipsis and
/// half the next character, so its own ellipsis falls right after the last whole word. A first word too wide for the
/// row keeps the text's own cut, part way through it.
public enum WholeWords {
    /// Where a line of `words` may be cut: before a space that ends a word, and between two words of a script written
    /// without spaces, where one word starts as the last ends.
    public static func ends(_ words: String) -> [String.Index] {
        var ends = Set<String.Index>()
        var previous: Character?
        for index in words.indices {
            let character = words[index]
            if let previous, breaks(character), !previous.isWhitespace { ends.insert(index) }
            previous = character
        }
        var last: Range<String.Index>?
        words.enumerateSubstrings(in: words.startIndex..., options: [.byWords, .substringNotRequired]) { _, range, _, _ in
            if let last, last.upperBound == range.lowerBound { ends.insert(range.lowerBound) }
            last = range
        }
        return ends.sorted()
    }

    /// `words` as up to `lines` lines of `room` points, broken where they are drawn: the last one, when more words
    /// remain, ends after its last whole word that fits beside the ellipsis. The text's own tail cut reaches only one
    /// line, so the lines are broken here and set with their breaks. Blank lines take no line.
    public static func shown(_ words: String, font: CTFont, room: CGFloat, lines: Int) -> String {
        let text = words.split(whereSeparator: \.isNewline)
            .filter { !$0.allSatisfy(\.isWhitespace) }.joined(separator: "\n")
        let typesetter = CTTypesetterCreateWithAttributedString(attributed(text, font))
        var shown: [String] = []
        var start = 0
        while shown.count < lines - 1, start < text.utf16.count {
            let count = CTTypesetterSuggestLineBreak(typesetter, start, Double(room))
            let line = (text as NSString).substring(with: NSRange(location: start, length: count))
            shown.append(line.trimmingCharacters(in: .whitespacesAndNewlines))
            start += count
        }
        let rest = text[String.Index(utf16Offset: start, in: text)...]
        guard !rest.isEmpty else { return shown.joined(separator: "\n") }
        let last = String(rest.prefix { !$0.isNewline })
        let more = last.count < rest.count
        if !more, measure(last, font) <= room { return (shown + [last]).joined(separator: "\n") }
        let ellipsis = measure("…", font)
        var cuts = ends(last).map { last[..<$0] }
        cuts.append(last[...])
        // A first word too wide for the line is cut part way, as one line's is.
        let cut = cuts.last { measure($0, font) + ellipsis <= room }
            ?? last.indices.map { last[...$0] }.last { measure($0, font) + ellipsis <= room } ?? ""
        return (shown + [cut + "…"]).joined(separator: "\n")
    }

    private static func attributed(_ text: some StringProtocol, _ font: CTFont) -> NSAttributedString {
        NSAttributedString(string: String(text), attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font])
    }

    private static func measure(_ text: some StringProtocol, _ font: CTFont) -> CGFloat {
        CGFloat(CTLineGetTypographicBounds(CTLineCreateWithAttributedString(attributed(text, font)), nil, nil, nil))
    }

    /// The width to offer one line of `words` set in `font` within `room` points, so the text's own tail cut falls
    /// after the last whole word that fits beside the ellipsis; nil when every word fits, or the first alone does not.
    public static func width(for words: String, font: CTFont, room: CGFloat) -> CGFloat? {
        guard measure(words, font) > room else { return nil }
        let ends = ends(words)
        let ellipsis = measure("…", font)
        // How many cuts fit: the widths only grow along the line.
        var low = 0
        var high = ends.count
        while low < high {
            let middle = (low + high) / 2
            if measure(words[..<ends[middle]], font) + ellipsis <= room { low = middle + 1 } else { high = middle }
        }
        guard low > 0 else { return nil }
        let end = ends[low - 1]
        let shown = measure(words[..<end], font)
        let next = measure(words[...end], font) - shown
        return min(room, shown + ellipsis + next / 2)
    }

    /// A space a line may break at: no-break spaces join their words.
    private static func breaks(_ character: Character) -> Bool {
        character.isWhitespace && !["\u{00A0}", "\u{2007}", "\u{202F}"].contains(character)
    }
}
