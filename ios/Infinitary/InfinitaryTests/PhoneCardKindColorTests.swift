import SwiftUI
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// The captain's plan for one level on every card: on the phone, as on the computer, a card reads Decision or Note
/// whoever wrote it, and the chevrons beside it say how urgent: a Disaster's
/// in the danger ink, Urgent's in the warning one and High's in the grey one.
@MainActor final class PhoneCardKindColorTests: XCTestCase {
    func testTheChevronsNotTheLabelSayHowUrgentACardIs() throws {
        XCTAssertEqual(try inks(head(author: "firstmate", level: "urgent")), ["danger", "accent"])
        XCTAssertEqual(try inks(head(author: "host", level: "high")), ["warning", "accent"])
        XCTAssertEqual(try inks(head(author: "host", level: "front")), ["accent", "secondary"])
        XCTAssertEqual(try inks(head(author: "host")), ["accent"])
        XCTAssertTrue(try pixels(head(author: "host")) == pixels(head(author: "crewmate")),
                      "the app's request does not read as a crewmate's decision does")
    }

    /// The same plan on a conversation tile. A computer on an older build still names its saved rounds "attention".
    func testAConversationTileDrawsAWaitingCardsLevelAndAnOlderAttentionAsADecision() throws {
        func tile(_ presentation: String, _ level: PhoneTaskList.Priority? = nil) -> some View {
            PhoneConversationTile(id: "card-sign-in", title: "", presentation: presentation, level: level, taskKey: nil) { _ in }
        }
        XCTAssertEqual(try inks(tile("decision", .disaster)), ["danger", "accent"])
        XCTAssertEqual(try inks(tile("decision", .urgent)), ["warning", "accent"])
        XCTAssertEqual(try inks(tile("decision", .high)), ["accent", "secondary"])
        XCTAssertTrue(try pixels(tile("attention")) == pixels(tile("decision")), "an older computer's Attention is not a decision")
    }

    /// The captain, on his iPhone, about the app's card that a change merged on its own: "This shouldnt be attention."
    /// A card with nothing to choose is a note whoever wrote it, as on the computer (`cardPresentation`).
    func testAnAppCardWithNothingToChooseReadsAsANote() throws {
        let app = try head(author: "host", asks: false)
        XCTAssertEqual(try inks(app), ["secondary"])
        XCTAssertTrue(try pixels(app) == pixels(head(author: "firstmate", asks: false)),
                      "the app's note does not read as the first mate's does")
    }

    /// The captain's ask (INF-1051), kept by the same plan: an app request that leaves work going reads Decision, as the
    /// computer marks it (`workGoesOn`), and so does one from a computer whose card carries no such mark.
    func testAnAppRequestReadsAsADecisionWhileWorkGoesOn() throws {
        let request = try head(author: "host", workGoesOn: true)
        XCTAssertEqual(try inks(request), ["accent"])
        XCTAssertTrue(try pixels(request) == pixels(head(author: "crewmate")),
                      "the app's request does not read as a crewmate's decision does")
        XCTAssertTrue(try pixels(request) == pixels(head(author: "host")), "the mark changes how an app's request reads")
    }

    /// The same plan at the largest text the head draws, on the narrowest iPhone: the kind and its chevrons stay whole.
    func testTheLargestTextLeavesTheKindAndItsChevronsWhole() throws {
        let texts = KindTexts()
        let bar = try pane(author: "firstmate", level: "urgent").bar.environment(PhoneMessageContext())
            .environment(\.dynamicTypeSize, .accessibility5).frame(width: Self.narrowest).textRenderer(texts)
        XCTAssertEqual(try inks(bar, width: Self.narrowest), ["danger", "accent"])
        XCTAssertEqual(texts.cut, [false], "the kind is cut")
    }

    private static let narrowest: CGFloat = 375

    /// The kind chip a card's head draws.
    private func head(author: String, level: String? = nil, asks: Bool = true, workGoesOn: Bool = false) throws -> some View {
        try pane(author: author, level: level, asks: asks, workGoesOn: workGoesOn).kind
    }

    private func pane(author: String, level: String? = nil, asks: Bool = true, workGoesOn: Bool = false) throws -> PhoneCardPane {
        var fields: [String: PhoneJSON] = [
            "id": .string("card-kind-\(author)"), "title": .string("The price service is down"), "author": .string(author),
            "body": .string("<p>It stopped at noon.</p>"),
            "actions": .array(asks ? [.object(["id": .string("restart"), "label": .string("Restart it")])] : []),
        ]
        if let level { fields["level"] = .string(level) }
        if workGoesOn { fields["workGoesOn"] = .bool(true) }
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: "kind", deviceID: "kind", name: "Mac"),
                                      phone: try PhoneIdentity.loadOrCreate())
        let card = try PhoneCard(.object(fields))
        return PhoneCardPane(card: card, session: session, bodies: nil, desk: PhoneCardDesk(id: card.id, session: session),
                             onSeen: {}, onRead: {}, onHide: {}, onSent: {},
                             placed: .init(shown: false, visible: false), inDeck: false, replyLeaves: false,
                             row: PhoneCardRow(), onTask: { _ in }, onCrewmate: { _, _ in }, onDraft: { _ in })
    }

    /// Which of the kinds' inks a view draws in Dark, where `warningWords` is the warning color itself.
    private func inks(_ view: some View, width: CGFloat = 240) throws -> [String] {
        let bytes = try pixels(view, width: width)
        let palette = PhonePalette.dark
        return [("danger", palette.danger), ("warning", palette.warning), ("accent", palette.accent), ("secondary", palette.secondary)].filter { _, ink in
            var red = CGFloat(0), green = red, blue = red
            ink.getRed(&red, green: &green, blue: &blue, alpha: nil)
            let wanted = [red, green, blue].map { Int(($0 * 255).rounded()) }
            // A letter's own strokes at three times its size hold hundreds of whole pixels; antialiasing makes the rest.
            return stride(from: 0, to: bytes.count, by: 4).filter { at in (0..<3).allSatisfy { abs(Int(bytes[at + $0]) - wanted[$0]) <= 8 } }.count > 20
        }.map(\.0)
    }

    private func pixels(_ view: some View, width: CGFloat = 240) throws -> [UInt8] {
        let renderer = ImageRenderer(content: view.frame(width: width, height: 60).background(Color.black).environment(\.colorScheme, .dark))
        renderer.scale = 3
        let image = try XCTUnwrap(renderer.cgImage)
        let width = image.width, height = image.height
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let context = try XCTUnwrap(CGContext(data: &bytes, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                              space: try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return bytes
    }
}

/// Draws each text unchanged and keeps whether SwiftUI had no room for the last drawing of it. Unchecked, since
/// `ImageRenderer` draws on the main actor, where the test reads it.
private final class KindTexts: TextRenderer, @unchecked Sendable {
    private var drawn: [Bool] = []
    var cut: [Bool] { Array(Set(drawn)) }

    func draw(layout: Text.Layout, in context: inout GraphicsContext) {
        drawn.append(layout.isTruncated)
        for line in layout { context.draw(line) }
    }
}
